import assert from "node:assert/strict";
import test from "node:test";
import type { NextFunction, Request, Response } from "express";
import type { Database } from "./types.js";
import { signToken } from "./security.js";

process.env.ADMIN_INITIAL_PASSWORD ||= "one-key-middleware-test-password";
const { auth, requireOneKeySession, requireRole } = await import("./middleware.js");

function responseRecorder() {
  const recorded: { status?: number; payload?: unknown } = {};
  const response = {
    locals: { requestId: "req-test" },
    status(code: number) { recorded.status = code; return this; },
    json(payload: unknown) { recorded.payload = payload; return this; }
  } as unknown as Response;
  return { recorded, response };
}

test("password sessions cannot call ONE Key protected routes", () => {
  const { recorded, response } = responseRecorder();
  let continued = false;
  requireOneKeySession({} as Request, response, (() => { continued = true; }) as NextFunction);
  assert.equal(continued, false);
  assert.equal(recorded.status, 428);
  assert.deepEqual(recorded.payload, {
    error: "请插入 ONE Key，并双击 ONE 图标重新打开",
    code: "ONE_KEY_LOGIN_REQUIRED",
    requestId: "req-test"
  });
});

test("a previously verified ONE Key session can continue to the protected route", () => {
  const { recorded, response } = responseRecorder();
  let continued = false;
  requireOneKeySession({ oneKeyDeviceId: "device-a" } as Request, response, (() => { continued = true; }) as NextFunction);
  assert.equal(continued, true);
  assert.equal(recorded.status, undefined);
});

function authFixture() {
  const db = {
    users: [
      { id: "admin", role: "admin", enabled: true, defaultWorkspaceId: "admin-workspace" },
      { id: "user", role: "user", enabled: true, defaultWorkspaceId: "user-workspace" }
    ],
    workspaceMembers: [{ userId: "admin", workspaceId: "admin-workspace" }, { userId: "user", workspaceId: "user-workspace" }],
    oneKeyDevices: [{ id: "admin-key", userId: "admin", workspaceId: "admin-workspace", status: "active" }],
    workspaces: [{ id: "admin-workspace", status: "active" }, { id: "user-workspace", status: "active" }]
  } as unknown as Database;
  const proofs: Array<{ deviceId: string; userId: string; workspaceId: string }> = [];
  const dependencies = {
    store: { read: async () => db },
    oneKeyPresence: { runtimeStatus: async () => ({ runtime: undefined, update: undefined, connectionState: 'connected' as const }), requireProof: async (params: { deviceId: string; userId: string; workspaceId: string }) => {
      proofs.push(params);
      if (params.deviceId !== `${params.userId}-key`) throw new Error("ONE Key 已挂失或不属于当前账号");
    } }
  };
  return { db, proofs, dependencies };
}

test('only an exactly owned stop may proceed offline; ordinary reads and executions still need live proof', async () => {
  for (const [method,path,expected] of [['POST','/api/executions/task-own/cancel',undefined],
    ['GET','/api/executions/task-own/cancel',428],['POST','/api/executions/task-own/messages',428],
    ['GET','/api/executions/task-own',428],['POST','/api/chat',428],['POST','/api/executions/task-foreign/cancel',403]] as const) {
    const {db,dependencies,proofs}=authFixture();
    const installationId='a'.repeat(32);
    db.oneKeyDevices=[{id:'user-key',workspaceId:'user-workspace',userId:'user',status:'active'}] as Database['oneKeyDevices'];
    db.executionTasks=[{id:'task-own',workspaceId:'user-workspace',userId:'user',deviceId:'user-key',installationId},
      {id:'task-foreign',workspaceId:'admin-workspace',userId:'admin',deviceId:'user-key',installationId}] as Database['executionTasks'];
    dependencies.oneKeyPresence.requireProof=async p=>{proofs.push(p);throw new Error('本机断线');};
    const token=signToken({sub:'user',deviceId:'user-key',workspaceId:'user-workspace',installationId},'test-secret');
    const {recorded,response}=responseRecorder();let continued=false;
    await auth('test-secret',dependencies,{executionStopOnly:true})({headers:{authorization:`Bearer ${token}`},method,path,originalUrl:path} as Request,response,()=>{continued=true;});
    assert.equal(recorded.status,expected,`${method} ${path}`);assert.equal(continued,expected===undefined);
    assert.equal(proofs.length,expected===428?1:0);
  }
});

test('offline stop rejects revoked Key, changed installation and changed workspace without mutation', async()=>{
  for(const mode of ['revoked','installation','workspace'] as const){
    const {db,dependencies}=authFixture();const installationId='a'.repeat(32);
    db.oneKeyDevices=[{id:'user-key',workspaceId:'user-workspace',userId:'user',status:mode==='revoked'?'revoked':'active'}] as Database['oneKeyDevices'];
    db.executionTasks=[{id:'task-own',workspaceId:mode==='workspace'?'admin-workspace':'user-workspace',userId:'user',deviceId:'user-key',installationId:mode==='installation'?'b'.repeat(32):installationId}] as Database['executionTasks'];
    const token=signToken({sub:'user',deviceId:'user-key',workspaceId:'user-workspace',installationId},'test-secret');
    const {recorded,response}=responseRecorder();
    await auth('test-secret',dependencies,{executionStopOnly:true})({headers:{authorization:`Bearer ${token}`},method:'POST',path:'/api/executions/task-own/cancel'} as Request,response,()=>assert.fail('must reject'));
    assert.equal(recorded.status,403);
  }
});

test("admin routes require both the admin's own live Key and current database role", async () => {
  for (const scenario of [
    { sub: "admin", deviceId: undefined, expectedStatus: 428 },
    { sub: "admin", deviceId: "user-key", expectedStatus: 428 },
    { sub: "user", deviceId: "user-key", expectedStatus: 403 },
    { sub: "admin", deviceId: "admin-key", expectedStatus: undefined }
  ]) {
    const { dependencies } = authFixture();
    const { recorded, response } = responseRecorder();
    const token = signToken({ sub: scenario.sub, role: "admin", deviceId: scenario.deviceId }, "test-secret");
    const request = { headers: { authorization: `Bearer ${token}` }, method: "GET", originalUrl: "/api/admin/operations" } as Request;
    let continued = false;
    await auth("test-secret", dependencies)(request, response, (() => {
      requireOneKeySession(request, response, (() => {
        requireRole("admin")(request, response, (() => { continued = true; }) as NextFunction);
      }) as NextFunction);
    }) as NextFunction);
    assert.equal(recorded.status, scenario.expectedStatus, JSON.stringify(scenario));
    assert.equal(continued, scenario.expectedStatus === undefined);
  }
});

test("only the dedicated GET update-status route can inspect metadata without a fresh proof", async () => {
  for (const [method, path, metadataOnly] of [
    ["GET", "/api/runtime/update", true],
    ["POST", "/api/runtime/update", false],
    ["POST", "/api/chat", false],
    ["GET", "/api/conversations", false],
    ["GET", "/api/knowledge/connections/getnote", false],
    ["GET", "/api/runtime/update/other", false]
  ] as const) {
    const { dependencies, proofs } = authFixture();
    let checkedOwner = false;
    dependencies.oneKeyPresence.runtimeStatus = async () => { checkedOwner = true; return { runtime: undefined, update: undefined, connectionState: 'connected' as const }; };
    const { recorded, response } = responseRecorder();
    const token = signToken({ sub: "user", deviceId: "user-key", installationId: "a".repeat(32) }, "test-secret");
    const request = { headers: { authorization: `Bearer ${token}` }, method, path, originalUrl: path } as Request;
    await auth("test-secret", dependencies, { runtimeStatusOnly: true })(request, response, (() => undefined) as NextFunction);
    assert.equal(recorded.status, undefined);
    assert.equal(checkedOwner, metadataOnly);
    assert.equal(request.oneRuntimeStatus?.connectionState, metadataOnly ? 'connected' : undefined);
    assert.equal(proofs.length, metadataOnly ? 0 : 1);
  }
});

test("runtime metadata rejects invalid Key ownership and revoked or disconnected Keys", async () => {
  const { dependencies } = authFixture();
  dependencies.oneKeyPresence.runtimeStatus = async () => { throw new Error("ONE Key 已挂失或不属于当前账号"); };
  const { recorded, response } = responseRecorder();
  const token = signToken({ sub: "user", deviceId: "admin-key", installationId: "a".repeat(32) }, "test-secret");
  await auth("test-secret", dependencies, { runtimeStatusOnly: true })({ headers: { authorization: `Bearer ${token}` }, method: "GET", path: "/api/runtime/update" } as Request, response, (() => { throw new Error("must not continue"); }) as NextFunction);
  assert.equal(recorded.status, 428);
});

test("Key sessions cannot override their exact workspace binding with a browser header", async () => {
  const { dependencies, proofs } = authFixture();
  const { recorded, response } = responseRecorder();
  const token = signToken({ sub: "user", deviceId: "user-key", workspaceId: "user-workspace" }, "test-secret");
  const request = { headers: { authorization: `Bearer ${token}`, "x-workspace-id": "admin-workspace" }, method: "GET", originalUrl: "/api/conversations" } as unknown as Request;
  let continued = false;
  await auth("test-secret", dependencies)(request, response, (() => { continued = true; }) as NextFunction);
  assert.equal(recorded.status, undefined);
  assert.equal(continued, true);
  assert.equal(proofs[0].workspaceId, "user-workspace");
  assert.equal(request.workspaceId, "user-workspace");
});

test("unplugged Keys and disabled users cannot reach private routes", async () => {
  const { db, dependencies } = authFixture();
  dependencies.oneKeyPresence.requireProof = async () => { throw new Error("请插入 ONE Key"); };
  const token = signToken({ sub: "user", deviceId: "user-key" }, "test-secret");
  for (const enabled of [true, false]) {
    db.users.find((user) => user.id === "user")!.enabled = enabled;
    const { recorded, response } = responseRecorder();
    let continued = false;
    await auth("test-secret", dependencies)({ headers: { authorization: `Bearer ${token}` }, method: "POST", originalUrl: "/api/attachments" } as Request, response, (() => { continued = true; }) as NextFunction);
    assert.equal(continued, false);
    assert.equal(recorded.status, enabled ? 428 : 401);
  }
});

test("malformed login credentials return 401 without throwing or checking USB presence", async () => {
  const { dependencies, proofs } = authFixture();
  for (const headers of [{ cookie: "one_session=%E0%A4%A" }, { authorization: "Bearer body.invalid-length" }]) {
    const { recorded, response } = responseRecorder();
    await auth("test-secret", dependencies)({ headers } as Request, response, (() => { throw new Error("must not continue"); }) as NextFunction);
    assert.equal(recorded.status, 401);
  }
  assert.equal(proofs.length, 0);
});

test("old tabs cannot use a changed login cookie as another user", async () => {
  const { dependencies, proofs } = authFixture();
  const { recorded, response } = responseRecorder();
  const token = signToken({ sub: "user", deviceId: "user-key", installationId: "a".repeat(32) }, "test-secret");
  await auth("test-secret", dependencies)({ headers: { authorization: `Bearer ${token}`, "x-one-user": "admin" }, method: "POST", originalUrl: "/api/chat" } as unknown as Request, response, (() => { throw new Error("must not reach chat or billing"); }) as NextFunction);
  assert.equal(recorded.status, 409);
  assert.equal((recorded.payload as any).code, "SESSION_CHANGED");
  assert.equal(proofs.length, 0);
});
