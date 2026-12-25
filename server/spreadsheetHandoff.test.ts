import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { link, mkdtemp, rename, rm, symlink, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { ConnectorService } from "./connectorService.js";
import { executionConnectors } from "./connectors/execution.js";
import { ConnectorRegistry } from "./connectors/registry.js";
import type { Store } from "./db.js";
import { prepareSpreadsheetHandoff } from "./spreadsheetHandoff.js";
import { createTaskInputSource } from "./taskInputSource.js";
import type { Database } from "./types.js";

const owner = { workspaceId: "ws", userId: "user" };
const scope = { ...owner, deviceId: "key", installationId: "a".repeat(32), conversationId: "task", sourceMessageId: "focus" };
const question = "请交给 Codex 优化通讯录，并筛选与金融机构（银行等）有关的人员信息";
const csv = Buffer.from("姓名,单位\n" + "PRIVATE_CELL,银行\n".repeat(18_000));

async function setup(t: TestContext, content = question, shared = true) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "one-sheet-handoff-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const storagePath = path.join(dir, "att_origin.csv");
  await writeFile(storagePath, csv);
  const file = { ...owner, id: "att_origin", originalName: "通讯录.csv", size: csv.length, storagePath,
    kind: "spreadsheet", status: "ready", extractedText: "UNTRUSTED_PREVIEW".repeat(2500),
    conversationId: shared ? "main" : "task", messageId: shared ? "original" : "focus", sharedConversationIds: shared ? ["task"] : [] };
  const messages = [["task", "focus"], ...(shared ? [["main", "original"]] : [])].map(([conversationId, id]) => ({
    ...owner, id, conversationId, content, role: "user", attachmentIds: [file.id]
  }));
  const db = {
    users: [{ id: owner.userId, defaultWorkspaceId: owner.workspaceId, enabled: true }],
    workspaces: [{ id: owner.workspaceId, status: "active" }],
    workspaceMembers: [{ ...owner, role: "owner" }],
    oneKeyDevices: [{ ...owner, id: scope.deviceId, status: "active" }],
    executionTasks: [], messages, attachments: [file], chatOperations: [],
    conversations: messages.map(m => ({ ...owner, id: m.conversationId,
      messages: [{ id: m.id, role: m.role, content, attachments: [{ id: file.id }] }] }))
  } as unknown as Database;
  if (shared) {
    const { reference } = createTaskInputSource(db, owner, { taskId: "task", inputMessageId: "focus",
      originConversationId: "main", originMessageId: "original" });
    db.chatOperations = [{ ...owner, conversationId: "task", workRun: { inputMessageId: "focus", executionMode: "local",
      localExecution: { deviceId: scope.deviceId, installationId: scope.installationId, admissionRevision: 1 },
      inputSource: reference, instruction: "仅处理通讯录" } }] as unknown as Database["chatOperations"];
  }
  let codex = true;
  const calls: string[] = [];
  const registry = new ConnectorRegistry(executionConnectors({
    isConnected: (device, installation) => device === scope.deviceId && installation === scope.installationId,
    supportsLocalAgent: () => true, supportsCodex: () => codex,
    async startExecution(device, task, instruction, installation) {
      assert.equal(device, scope.deviceId);
      assert.equal(installation, scope.installationId);
      assert.equal(task, "run");
      calls.push(instruction);
    },
    async continueExecution() {}, async cancelExecution() {}
  }, { start() { calls.push("local_agent"); }, async cancel() {} }));
  const service = new ConnectorService({ async read() { return db; } } as Store, registry);
  const prepare = () => prepareSpreadsheetHandoff(db, scope, dir, "local_agent", registry);
  return { db, dir, storagePath, prepare, service, calls, disableCodex() { codex = false; } };
}

test("large forwarded spreadsheet dispatches the original request and hash to Codex without preview or private rows", async t => {
  const { db, dir, prepare, service, calls } = await setup(t);
  assert.equal(await service.selectExecution(scope), "local_agent");
  const handoff = await prepare();
  assert.ok(handoff);
  assert.equal(handoff.provider, "codex");
  handoff.assertCurrent(structuredClone(db));
  db.executionTasks.push({ ...scope, id: "run", provider: handoff.provider, instruction: handoff.instruction,
    createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), status: "queued" });
  await service.dispatch(scope, "run", "start");
  assert.deepEqual(calls, [handoff.instruction]);
  assert.ok(calls[0].includes(question));
  assert.ok(calls[0].includes(createHash("sha256").update(csv).digest("hex")));
  assert.ok(calls[0].includes(String(csv.length)));
  assert.ok(!calls[0].includes(dir));
  assert.doesNotMatch(calls[0], /PRIVATE_CELL|UNTRUSTED_PREVIEW|att_origin/);
  for (const detail of ["通讯录.csv", "仅处理通讯录", "符号链接", "不读其他文件", "立即停止", "已授权的工作文件夹", "绝不覆盖", "回读"]) {
    assert.ok(calls[0].includes(detail));
  }
});

test("explicit Codex never falls back when unavailable or lost during admission", async t => {
  const { db, prepare, disableCodex } = await setup(t);
  const handoff = await prepare();
  assert.ok(handoff);
  disableCodex();
  assert.throws(() => handoff.assertCurrent(db), /local_executor_unready/);
  await assert.rejects(prepare(), /local_executor_unready/);
});

test("an explicitly selected computer can use its selected local executor with the same original-file checks", async t => {
  const { prepare, disableCodex } = await setup(t, "在本机处理这张表格", false);
  disableCodex();
  const handoff = await prepare();
  assert.equal(handoff?.provider, "local_agent");
  assert.ok(handoff.instruction.includes(createHash("sha256").update(csv).digest("hex")));
});

test("no handoff for a discussion or an assistant message", async t => {
  assert.equal(await (await setup(t, "怎么让 Codex 处理这张表格？")).prepare(), undefined);
  const { db, prepare } = await setup(t);
  db.messages[0].role = "assistant";
  assert.equal(await prepare(), undefined);
});

test("recheck membership, owner, source, share, attachment identity and work scope at insertion", async t => {
  const { db, prepare } = await setup(t);
  const handoff = await prepare();
  assert.ok(handoff);
  for (const change of [
    (d: Database) => d.workspaceMembers.splice(0),
    (d: Database) => d.oneKeyDevices.splice(0),
    (d: Database) => d.users[0].enabled = false,
    (d: Database) => d.messages[1].role = "assistant",
    (d: Database) => d.conversations[1].messages[0].content = "changed",
    (d: Database) => d.attachments[0].workspaceId = "other",
    (d: Database) => d.attachments[0].userId = "other",
    (d: Database) => d.attachments[0].messageId = "other",
    (d: Database) => d.attachments[0].originalName = "other.csv",
    (d: Database) => d.attachments[0].sharedConversationIds = [],
    (d: Database) => d.chatOperations![0].workRun!.instruction = "changed",
    (d: Database) => d.chatOperations![0].workRun!.localExecution!.deviceId = "other"
  ]) {
    const fresh = structuredClone(db);
    change(fresh);
    assert.throws(() => handoff.assertCurrent(fresh));
  }
  db.attachments[0].workspaceId = "other";
  await assert.rejects(prepare(), /local_attachments_unsupported/);
});

test("reject multiple attachments, unsafe names and unauthorized storage paths", async t => {
  const { db, prepare, storagePath } = await setup(t, question, false);
  const file = db.attachments[0];
  file.storagePath = storagePath + ".other";
  await assert.rejects(prepare(), /local_attachments_unsupported/);
  file.storagePath = storagePath;
  file.originalName = "../通讯录.csv";
  await assert.rejects(prepare(), /local_attachments_unsupported/);
  file.originalName = "通讯录.csv";
  db.attachments.push({ ...file, id: "second" });
  db.messages[0].attachmentIds!.push("second");
  const embedded = db.conversations[0].messages[0].attachments!;
  embedded.push({ ...embedded[0], id: "second" });
  await assert.rejects(prepare(), /local_attachments_unsupported/);
});

test("reject missing, linked, and replaced server originals even with identical bytes", async t => {
  const { db, prepare, storagePath } = await setup(t);
  const handoff = await prepare();
  assert.ok(handoff);
  const backup = storagePath + ".backup";
  await rename(storagePath, backup);
  await assert.rejects(prepare(), /local_attachments_unsupported/);
  await symlink(backup, storagePath);
  await assert.rejects(prepare(), /local_attachments_unsupported/);
  await rm(storagePath);
  await link(backup, storagePath);
  await assert.rejects(prepare(), /local_attachments_unsupported/);
  await rm(storagePath);
  await writeFile(storagePath, csv);
  assert.throws(() => handoff.assertCurrent(db), /local_attachments_unsupported/);
});
