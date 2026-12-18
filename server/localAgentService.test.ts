import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { LocalAgentService } from "./localAgentService.js";
import type { Database, ModelConfig } from "./types.js";
import {ExecutionRoundChangedError,requestExecutionCancellation} from './executionService.js';
const installationId = "a".repeat(32);

for (const scenario of ["normal", "unplug", "excluded", "native-command", "windows-name", "windows-picker"]) test(`Local Agent policy: ${scenario}`, async () => {
  const unplugAfterFirstTool = scenario === "unplug";
  let modelCalls = 0;
  const modelServer = createServer((request, response) => {
    request.resume();
    request.on("end", () => {
      modelCalls++;
      response.setHeader("Content-Type", "application/json");
      response.end(JSON.stringify(modelCalls === 1 ? {
        choices: [{ message: { content: null, tool_calls: [{ id: "call-list", type: "function", function: { name: scenario === "native-command" ? "run_command" : "list_files", arguments: scenario === "native-command" ? '{"command":"echo hello"}' : "{\"path\":\".\",\"maxDepth\":2}" } }] } }],
        usage: { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 }
      } : {
        choices: [{ message: { content: "已检查授权文件夹。" } }],
        usage: { prompt_tokens: 120, completion_tokens: 10, total_tokens: 130 }
      }));
    });
  });
  modelServer.listen(0, "127.0.0.1");
  await once(modelServer, "listening");
  const address = modelServer.address();
  if (!address || typeof address === "string") throw new Error("测试模型未启动");
  const timestamp = new Date().toISOString();
  const model: ModelConfig = {
    id: "model-a", name: "Test", provider: "test", kind: "chat", protocol: "openai",
    baseUrl: `http://127.0.0.1:${address.port}`, apiKey: "secret", model: "test-model", systemPrompt: "",
    enabled: true, isDefault: true, inputPowerPerMillion: 1, outputPowerPerMillion: 1,
    costInputPowerPerMillion: 0.5, costOutputPowerPerMillion: 0.5, createdAt: timestamp
  };
  const database = {
    settings: { safetyRules: "", rechargeCnyPerPower: 7 },
    users: [{ id: "user-a", enabled: true }], workspaces: [{ id: "workspace-a", status: "active" }], workspaceMembers: [{ userId: "user-a", workspaceId: "workspace-a" }], auditLogs: [],
    models: [model], conversations: [{ id: "conversation-a", workspaceId: "workspace-a", userId: "user-a", modelId: model.id }],
    executionTasks: [{ id: "task-a", workspaceId: "workspace-a", userId: "user-a", conversationId: "conversation-a", sourceMessageId: "message-a", provider: "local_agent", status: "queued", instruction: "查看文件", deviceId: "device-a", installationId, createdAt: timestamp, updatedAt: timestamp }],
    executionEvents: [], powerAccounts: [{ id: "power-a", workspaceId: "workspace-a", userId: "user-a", balanceMicros: 10_000_000, createdAt: timestamp, updatedAt: timestamp }],
    powerLedger: [], modelUsageRecords: []
  } as unknown as Database;
  if (scenario === "excluded") database.settings.aiTasks = { local_agent: { revision: 1, draft: { modelId: "", prompt: "", tools: [], maxSteps: 24 }, history: [], published: { modelId: "", prompt: "", tools: [], maxSteps: 24, version: 1, publishedAt: timestamp, publishedBy: "admin" } } };
  const store = { read: async () => database, mutate: async (change: (db: Database) => unknown) => change(database) } as any;
  const toolRequests: unknown[] = [];
  let present = true;
  let proofCount = 0;
  const windowsFolder='C:\\QA\\project-a';
  const windows=scenario.startsWith('windows');
  if (scenario==='windows-name') database.executionTasks[0].targetName=windowsFolder;
  let folderReads=0;
  const presence = {
    readinessMetadata(){return {platform:windows?'windows':'unknown'};},
    async localConfiguration(scope:unknown,change:boolean) {
      folderReads++;
      assert.deepEqual(scope,{workspaceId:'workspace-a',userId:'user-a',deviceId:'device-a',installationId});
      assert.equal(change,false);
      return {targetName:windowsFolder};
    },
    requireProof: async (scope: { userId: string; workspaceId: string; installationId: string }) => { proofCount++; assert.equal(scope.userId, "user-a"); assert.equal(scope.workspaceId, "workspace-a"); assert.equal(scope.installationId, installationId); if (!present) throw new Error("请插入 ONE Key"); },
    prepareLocalExecution: async (_deviceId: string, _taskId: string, computer: string) => { assert.equal(computer, installationId); return { targetName: "project-a", output: scenario === "native-command" ? "files_only" : undefined }; },
    executeLocalTool: async (_deviceId: string, _taskId: string, tool: string, args: unknown, computer: string) => { assert.equal(computer, installationId); toolRequests.push({ tool, args }); if (unplugAfterFirstTool) present = false; return { output: "README.md" }; },
    cancelExecution: async () => undefined
  } as any;
  const service = new LocalAgentService(store, presence);
  try {
    await service.start("task-a");
    for (let attempt = 0; attempt < 200 && !["completed", "failed"].includes(database.executionTasks[0].status); attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    assert.equal(database.executionTasks[0].status, unplugAfterFirstTool || scenario === "excluded" || scenario === "native-command" ? "failed" : "completed");
    assert.equal(database.executionTasks[0].targetName, windows?windowsFolder:"project-a");
    assert.equal(folderReads,windows?1:0);
    assert.deepEqual(toolRequests, scenario === "excluded" || scenario === "native-command" ? [] : [{ tool: "list_files", args: { path: ".", maxDepth: 2 } }]);
    assert.equal(database.modelUsageRecords.length, unplugAfterFirstTool ? 1 : 2);
    for(const row of database.modelUsageRecords) assert.deepEqual(row.localExecution,{taskId:'task-a',round:0});
    assert.equal(modelCalls, unplugAfterFirstTool ? 1 : 2);
    assert.equal(proofCount, 2);
    assert.equal(database.powerAccounts[0].reservedMicros, 0);
    assert.match(database.executionEvents.at(-1)?.text ?? "", unplugAfterFirstTool ? /请插入 ONE Key/ : /已检查授权文件夹/);
  } finally {
    await new Promise<void>((resolve, reject) => modelServer.close((error) => error ? reject(error) : resolve()));
  }
});

test('Local Agent rejects a stale dispatch before reserving a worker or clearing the newer cancellation marker', async () => {
  const task={id:'local-task',reportRound:3,status:'queued',targetName:'/QA/original'};
  const db={executionTasks:[task]};
  const service=new LocalAgentService({read:async()=>db} as any,{} as any);
  (service as any).cancelled.set(task.id,3);
  await assert.rejects(async()=>service.start(task.id,'old instruction',2),ExecutionRoundChangedError);
  assert.equal(service.isRunning(task.id),false);
  assert.equal((service as any).isCancelled(task),true);
  assert.equal(task.status,'queued');
});

test('Local Agent keeps the bound working folder if the computer changed or lost it during preparation', async () => {
  for(const reportRound of [0,2])for(const changed of ['/QA/unrelated','original',undefined]){
    const owner={workspaceId:'w',userId:'u'};
    const targetName=changed==='original'?'C:\\QA\\original':'/QA/original';
    const task={...owner,id:'local-task',deviceId:'d',installationId,conversationId:'c',provider:'local_agent',
      status:'queued',reportRound,targetName} as Database['executionTasks'][number];
    const db={executionTasks:[task],conversations:[{...owner,id:'c',modelId:'stub',messages:[]}],
      models:[{id:'stub',kind:'chat',enabled:true}],settings:{},executionEvents:[],auditLogs:[],messages:[],modelUsageRecords:[]} as unknown as Database;
    const store={read:async()=>db,mutate:async<T>(fn:(data:Database)=>T)=>fn(db)};
    let preparations=0,proofs=0,folderReads=0;
    const service=new LocalAgentService(store,{
      async prepareLocalExecution(){preparations++;return {targetName:changed};},
      async localConfiguration(){folderReads++;return {targetName:'D:\\unrelated\\original'};},
      async requireProof(){proofs++;throw new Error('unexpected model preparation');}
    } as any);
    await service.start(task.id,reportRound?'follow-up':undefined,reportRound);
    for(let i=0;i<40&&service.isRunning(task.id);i++)await new Promise<void>(resolve=>setImmediate(resolve));
    assert.equal(preparations,1);assert.equal(proofs,0);
    assert.equal(task.status,'failed');assert.match(task.lastError!,/原工作文件夹/);
    assert.equal(task.targetName,targetName);
    assert.equal(folderReads,changed==='original'?1:0);
    assert.equal(task.startedAt,undefined);
    assert.equal(db.modelUsageRecords.length,0);
    assert.equal(db.messages.length,1);
    assert.doesNotMatch(db.messages[0].content,/unrelated/);
  }
});

test('Local Agent rejects an old stop before touching its current worker cancellation state', async () => {
  const task = {id:'local-task',workspaceId:'w',userId:'u',deviceId:'d',installationId,status:'running',reportRound:2} as Database['executionTasks'][number];
  const database = {executionTasks:[task],conversations:[]} as unknown as Database;
  const store = {read:async()=>database, mutate:async(change:(db:Database)=>unknown)=>change(database)} as any;
  const presence = {cancelExecution:async(_device:string,_task:string,_installation:string,expectedRound?:number)=>{
    await store.mutate((db:Database)=>requestExecutionCancellation(db, task, 'stop', expectedRound));
  }} as any;
  const service = new LocalAgentService(store, presence), before = JSON.stringify(database);
  await assert.rejects(() => service.cancel(task.id, 1), /已进入新一轮/);
  assert.equal(JSON.stringify(database), before);
  assert.equal((service as any).cancelled.size, 0);
  await service.cancel(task.id, 2);
  assert.equal(task.status, 'cancelled'); assert.equal((service as any).cancelled.get(task.id), 2);
});

test('a late Local Agent stop marker remains round-specific if a new round was admitted during delivery', async () => {
  const task = {id:'local-task',workspaceId:'w',userId:'u',deviceId:'d',installationId,status:'running',reportRound:2} as Database['executionTasks'][number];
  const database = {executionTasks:[task],conversations:[]} as unknown as Database;
  const store = {read:async()=>database, mutate:async(change:(db:Database)=>unknown)=>change(database)} as any;
  const presence = {cancelExecution:async(_device:string,_task:string,_installation:string,expectedRound?:number)=>{
    await store.mutate((db:Database)=>requestExecutionCancellation(db, task, 'stop', expectedRound));
    Object.assign(task, {status:'queued',reportRound:3});
  }} as any;
  const service = new LocalAgentService(store, presence);
  await service.cancel(task.id, 2);
  assert.equal(task.status, 'queued'); assert.equal(task.reportRound, 3);
  assert.equal((service as any).isCancelled(task), false);
});
