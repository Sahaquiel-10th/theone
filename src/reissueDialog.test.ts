import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deviceRows, reissueTarget } from "./AdminKeys";
import { FactoryRecord, type MadeKey } from "./FactoryAdmin";
import { ApiError } from "./oneApi";
import { keyInventory, type AdminKey } from "./oneNumber";
import { ReissueDialog, reissueFeedback, validReissue } from "./ReissueDialog";

const admin = { id: "owner", username: "one_owner", enabled: true, defaultWorkspaceId: "personal", oneNumber: "123456789" };
const serial = "ONE-USB-F261227-0001", createdAt = "2026-12-27T08:00:00Z";
const device: AdminKey = { id: "k1", serialNumber: serial, createdAt, status: "active", isCurrent: false,
  userId: admin.id, username: admin.username, workspaceId: admin.defaultWorkspaceId, source: "factory" };
const entry: MadeKey = { serial, createdAt, status: "active", readyAt: createdAt, hardwareRecorded: true, canReissue: true };
function check(made: Partial<MadeKey> = {}, key: Partial<AdminKey> = {}) {
  const rows = deviceRows(keyInventory([admin], [{ ...device, ...key }]), [{ ...entry, ...made }]);
  return rows.map(reissueTarget).filter(Boolean);
}

test("reissue eligibility needs one server-authorized, verified, noncurrent factory binding in the exact owner workspace", () => {
  assert.deepEqual(check(), [{ serial, owner: "登录名 one_owner · ONE 123 456 789", stage: undefined, expectedRevision: 0 }]);
  const ineligible: Partial<MadeKey>[] = [
    { serial: "ANOTHER" }, { status: "ready" }, { status: "reserved" }, { status: "revoked" },
    { canReissue: undefined }, { canReissue: false }, { hardwareRecorded: false }, { readyAt: undefined },
    { reissueStatus: "pending" }, { reissueStatus: "replaced" }, { replacedBy: "ANOTHER" }, { replaces: "OLD" }
  ];
  for (const fields of ineligible) assert.deepEqual(check(fields), []);
  const other: Partial<AdminKey>[] = [
    { isCurrent: true }, { isCurrent: undefined }, { workspaceId: "other" }, { userId: "another" },
    { source: "legacy" }, { source: "scan" }, { status: "revoked" }
  ];
  for (const key of other) assert.deepEqual(check({}, key), []);
});

test("only a pending or reserved original may regenerate against its latest revision, never an ordinary revoked or replaced Key", () => {
  const revoked = { status: "revoked" as const };
  for (const stage of ["pending", "reserved"] as const) {
    const made = { ...revoked, reissueStatus: stage, reissueRevision: 3, replacedBy: stage === "reserved" ? "NEW" : undefined };
    assert.equal(check(made, revoked)[0]?.expectedRevision, 3);
    assert.equal(check(made, revoked)[0]?.stage, stage);
    assert.deepEqual(check({ ...made, canReissue: false }, revoked), []);
    assert.deepEqual(check(made, { ...revoked, workspaceId: "another" }), []);
  }
  assert.deepEqual(check(revoked, revoked), []);
  assert.deepEqual(check({ ...revoked, reissueStatus: "pending", replacedBy: "NEW" }, revoked), []);
  assert.deepEqual(check({ ...revoked, reissueStatus: "reserved" }, revoked), []);
  assert.deepEqual(check({ ...revoked, reissueStatus: "replaced", replacedBy: "NEW" }, revoked), []);
});

test("a reissue confirmation is explicit, starts disabled, and carries no credentials", () => {
  const request = async () => { throw new Error("no automatic write"); };
  const target = check()[0]!;
  const confirm = (stage?: "pending" | "reserved") => renderToStaticMarkup(createElement(ReissueDialog, {
    target: { ...target, stage }, request, close: () => {}
  }));
  const html = confirm();
  for (const text of [serial, "ONE 123 456 789", "立即挂失", "已发会员", "未售测试盘", "只显示一次", "永久失效"]) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /disabled=""[^>]*>确认挂失并生成/);
  assert.doesNotMatch(html, /factory-secret|复制返工码/);
  assert.match(confirm("pending"), /原返工码将立即失效/);
  assert.match(confirm("reserved"), /继续复检/);
  const record = renderToStaticMarkup(createElement(FactoryRecord, { row: { ...entry, formatted: true, replaces: "ORIGINAL", replacedBy: "NEW" } }));
  for (const text of ["已换新卷标识", "返工前编号 ORIGINAL", "返工后编号 NEW"]) {
    assert.ok(record.includes(text));
  }
});

test("only a matching and unexpired receipt can reveal a single reissue code, never an API error body", () => {
  const code = "ONE-R" + "-123A".repeat(8);
  const receipt = { serial, code, expiresAt: createdAt }, now = Date.parse(createdAt) - 10;
  assert.equal(validReissue(receipt, serial, now), true);
  for (const value of [undefined, { ...receipt, serial: "other" }, { ...receipt, expiresAt: "invalid" },
    { ...receipt, code: code.replace("-R", "") }, { ...receipt, code: "arbitrary" }]) {
    assert.equal(validReissue(value, serial, now), false);
  }
  assert.equal(validReissue(receipt, serial, now + 10), false);
  for (const status of [401, 403, 409, 429, 500]) {
    assert.ok(!reissueFeedback(new ApiError(code, undefined, status)).includes(code));
  }
});
