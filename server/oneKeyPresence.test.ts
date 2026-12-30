import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { WebSocket } from "ws";
import { OneKeyPresence } from "./oneKeyPresence.js";
const installationId = "a".repeat(32);

test("two different Keys on one computer retain independent presence through reconnect", async () => {
  const pairs = [crypto.generateKeyPairSync("ed25519"), crypto.generateKeyPairSync("ed25519")];
  const devices = pairs.map((pair, index) => ({ id: `dual-${index}`, serialNumber: `DUAL-${index}`, workspaceId: `workspace-${index}`, userId: `user-${index}`, status: "active", publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(), createdAt: new Date().toISOString() }));
  const presence = new OneKeyPresence({ read: async () => ({ oneKeyDevices: devices }) } as any);
  const server = createServer(); presence.attach(server); server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address(); if (!address || typeof address === "string") throw new Error("测试服务未启动");
  const sockets: WebSocket[] = [];
  async function connect(index: number) {
    const socket = new WebSocket(`ws://127.0.0.1:${(address as any).port}/api/one-key/launcher?deviceId=${devices[index].id}&installationId=${installationId}`);
    sockets.push(socket);
    const [raw] = await once(socket, "message"); const auth = JSON.parse(raw.toString());
    socket.send(JSON.stringify({ type: "auth_response", challengeId: auth.challengeId, signature: sign(pairs[index].privateKey, auth.nonce) }));
    const [ready] = await once(socket, "message"); assert.equal(JSON.parse(ready.toString()).type, "ready");
    socket.on("message", raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === "request_challenge") socket.send(JSON.stringify({ type: "proof_response", challengeId: message.challengeId, signature: sign(pairs[index].privateKey, message.nonce) }));
    });
    return socket;
  }
  const binding = (index: number) => ({ deviceId: devices[index].id, installationId, userId: devices[index].userId, workspaceId: devices[index].workspaceId, method: "POST", path: "/api/chat" });
  try {
    const first = await connect(0); await connect(1);
    await Promise.all([presence.requireProof(binding(0)), presence.requireProof(binding(1))]);
    const closed = once(first, "close"); first.close(); await closed;
    assert.equal(presence.isConnected(devices[1].id, installationId), true);
    await presence.requireProof(binding(1));
    await connect(0);
    await Promise.all([presence.requireProof(binding(0)), presence.requireProof(binding(1))]);
    await assert.rejects(() => presence.requireProof({ ...binding(0), workspaceId: devices[1].workspaceId }), /不属于当前账号/);
  } finally {
    for (const socket of sockets) socket.terminate();
    await presence.close();
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});

function sign(privateKey: crypto.KeyObject, nonce: string) {
  return crypto.sign(null, Buffer.from(nonce, "base64url"), privateKey).toString("base64url");
}

test("requires a fresh ONE Key signature while tolerating a delayed signing round trip", async () => {
  const pair = crypto.generateKeyPairSync("ed25519");
  const device = {
    id: "device-a", serialNumber: "ONE-A", workspaceId: "workspace-a", userId: "user-a", status: "active",
    publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(), createdAt: new Date().toISOString()
  };
  const store = { read: async () => ({ oneKeyDevices: [device] }) } as any;
  const presence = new OneKeyPresence(store);
  const server = createServer();
  presence.attach(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");

  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/one-key/launcher?deviceId=device-a&installationId=${installationId}`);
  const [authRaw] = await once(socket, "message");
  const auth = JSON.parse(authRaw.toString());
  socket.send(JSON.stringify({ type: "auth_response", challengeId: auth.challengeId, signature: sign(pair.privateKey, auth.nonce) }));
  const [readyRaw] = await once(socket, "message");
  assert.equal(JSON.parse(readyRaw.toString()).type, "ready");

  const proof = presence.requireProof({ deviceId: device.id, installationId, userId: device.userId, workspaceId: device.workspaceId, method: "POST", path: "/api/chat" });
  const [proofRaw] = await once(socket, "message");
  const challenge = JSON.parse(proofRaw.toString());
  let authorized=false;
  void proof.then(()=>{authorized=true;},()=>{});
  await new Promise(resolve=>setTimeout(resolve,2500));
  assert.equal(authorized,false,'waiting longer must never authorize without a signature');
  assert.equal(presence.isConnected(device.id,installationId),true,'a valid delayed signer should not be disconnected at two seconds');
  socket.send(JSON.stringify({ type: "proof_response", challengeId: challenge.challengeId, signature: sign(pair.privateKey, challenge.nonce) }));
  await proof;
  assert.equal(authorized,true);

  await assert.rejects(
    () => presence.requireProof({ deviceId: device.id, installationId, userId: device.userId, workspaceId: "workspace-b", method: "POST", path: "/api/chat" }),
    /不属于当前账号/
  );

  socket.close();
  await once(socket, "close");
  await presence.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("accepts execution events only for the authenticated device workspace", async () => {
  const pair = crypto.generateKeyPairSync("ed25519");
  const timestamp = new Date().toISOString();
  const device = {
    id: "device-a", serialNumber: "ONE-A", workspaceId: "workspace-a", userId: "user-a", status: "active",
    publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(), createdAt: timestamp
  };
  const database = {
    oneKeyDevices: [device], auditLogs: [], executionEvents: [],
    executionTasks: [
      { id: "task-a", workspaceId: "workspace-a", userId: "user-a", conversationId: "conversation-a", sourceMessageId: "message-a", provider: "codex", status: "queued", instruction: "safe", deviceId: "device-a", installationId, createdAt: timestamp, updatedAt: timestamp },
      { id: "task-b", workspaceId: "workspace-b", userId: "user-b", conversationId: "conversation-b", sourceMessageId: "message-b", provider: "codex", status: "queued", instruction: "foreign", deviceId: "device-a", installationId, createdAt: timestamp, updatedAt: timestamp }
    ]
  } as any;
  let resolveMutation: (() => void) | undefined;
  const nextMutation = () => new Promise<void>((resolve) => { resolveMutation = resolve; });
  const store = {
    read: async () => database,
    mutate: async (change: (value: typeof database) => unknown) => {
      const result = change(database);
      resolveMutation?.(); resolveMutation = undefined;
      return result;
    }
  } as any;
  const presence = new OneKeyPresence(store);
  const server = createServer();
  presence.attach(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");

  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/one-key/launcher?deviceId=device-a&installationId=${installationId}`);
  const [authRaw] = await once(socket, "message");
  const auth = JSON.parse(authRaw.toString());
  socket.send(JSON.stringify({ type: "auth_response", challengeId: auth.challengeId, signature: sign(pair.privateKey, auth.nonce) }));
  await once(socket, "message");

  const startMessage = once(socket, "message");
  await presence.startExecution("device-a", "task-a", "safe", installationId);
  assert.deepEqual(JSON.parse((await startMessage)[0].toString()), { type: "execution_start", taskId: "task-a", instruction: "safe", round: 0 });

  let mutated = nextMutation();
  socket.send(JSON.stringify({ type: "execution_event", taskId: "task-a", kind: "message", text: "done", status: "completed", providerThreadId: "thread-a" }));
  await mutated;
  assert.equal(database.executionTasks[0].status, "completed");
  assert.equal(database.executionTasks[0].providerThreadId, "thread-a");
  assert.equal(database.executionEvents.length, 1);

  mutated = nextMutation();
  socket.send(JSON.stringify({ type: "execution_event", taskId: "task-b", kind: "message", text: "leak", status: "completed" }));
  await mutated;
  assert.equal(database.executionTasks[1].status, "queued");
  assert.equal(database.executionEvents.length, 1);

  socket.close();
  await once(socket, "close");
  await presence.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("negotiates local tools and isolates request responses to the authenticated task", async () => {
  const pair = crypto.generateKeyPairSync("ed25519");
  const timestamp = new Date().toISOString();
  const device = { id: "device-a", serialNumber: "ONE-A", workspaceId: "workspace-a", userId: "user-a", status: "active", publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(), createdAt: timestamp };
  const store = { read: async () => ({ oneKeyDevices: [device], executionTasks: [{ id: "task-a", deviceId: "device-a", installationId, workspaceId: "workspace-a", userId: "user-a" }] }) } as any;
  const presence = new OneKeyPresence(store);
  const server = createServer();
  presence.attach(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");
  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/one-key/launcher?deviceId=device-a&installationId=${installationId}`);
  const [authRaw] = await once(socket, "message");
  const auth = JSON.parse(authRaw.toString());
  socket.send(JSON.stringify({ type: "auth_response", challengeId: auth.challengeId, signature: sign(pair.privateKey, auth.nonce), capabilities: ["local_tools_v1"] }));
  await once(socket, "message");
  assert.equal(presence.supportsLocalAgent("device-a", installationId), true);

  const preparing = presence.prepareLocalExecution("device-a", "task-a", installationId);
  const [prepareRaw] = await once(socket, "message");
  const prepare = JSON.parse(prepareRaw.toString());
  assert.equal(prepare.type, "local_prepare");
  const originalFolder='/synthetic/'+('folder-segment/'.repeat(80))+'original';
  socket.send(JSON.stringify({ type: "local_ready", taskId: "task-a", requestId: prepare.requestId, targetName: originalFolder }));
  assert.deepEqual(await preparing, { targetName: originalFolder, output: "" },'directory bindings must remain exact, never display-truncated');
  const malformed=presence.prepareLocalExecution('device-a','task-a',installationId);
  const rejected=assert.rejects(malformed,/完整目录绑定/);
  const [malformedRaw]=await once(socket,'message');
  socket.send(JSON.stringify({type:'local_ready',taskId:'task-a',requestId:JSON.parse(malformedRaw.toString()).requestId,targetName:'/bad\npath'}));
  await rejected;

  const running = presence.executeLocalTool("device-a", "task-a", "read_file", { path: "README.md" }, installationId);
  const [toolRaw] = await once(socket, "message");
  const tool = JSON.parse(toolRaw.toString());
  assert.equal(tool.tool, "read_file");
  socket.send(JSON.stringify({ type: "tool_result", taskId: "task-a", requestId: tool.requestId, ok: true, output: "hello" }));
  assert.deepEqual(await running, { targetName: undefined, output: "hello" });

  socket.close();
  await once(socket, "close");
  await presence.close();
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test("binds runtime update status and dispatch to the authenticated workspace and computer", async t => {
  const pair = crypto.generateKeyPairSync("ed25519");
  const timestamp = new Date().toISOString();
  const device = { id: "device-a", serialNumber: "ONE-A", workspaceId: "workspace-a", userId: "user-a", status: "active", publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(), createdAt: timestamp };
  const database = { oneKeyDevices: [device], auditLogs: [] } as any;
  const store = { read: async () => database, mutate: async (change: (value: typeof database) => unknown) => change(database) } as any;
  const presence = new OneKeyPresence(store);
  const server = createServer();
  const sockets:WebSocket[]=[];
  t.after(async()=>{
    // Assertions must not leave a listening fixture (and its heartbeat) alive.
    for(const socket of sockets){socket.on('error',()=>{});socket.terminate();}
    try{await presence.close();}
    finally{if(server.listening)await new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve()));}
  });
  presence.attach(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");

  const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/one-key/launcher?deviceId=device-a&installationId=${installationId}`);
  sockets.push(socket);
  const [authRaw] = await once(socket, "message");
  const auth = JSON.parse(authRaw.toString());
  socket.send(JSON.stringify({
    type: "auth_response", challengeId: auth.challengeId, signature: sign(pair.privateKey, auth.nonce),
    capabilities: ["runtime_update_v1"], platform: "windows", architecture: "amd64", launcherVersion: "0.2.4", updateProtocol: 1
  }));
  await once(socket, "message");

  const status = await presence.runtimeStatus({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a" });
  assert.deepEqual(status.runtime, { platform: "windows", architecture: "amd64", version: "0.2.4", updateProtocol: 1 });
  await assert.rejects(() => presence.runtimeStatus({ deviceId: "device-a", installationId, userId: "user-b", workspaceId: "workspace-b" }), /不属于当前账号/);
  await assert.rejects(() => presence.runtimeStatus({ deviceId: "device-a", installationId: "b".repeat(32), userId: "user-a", workspaceId: "workspace-a" }), /当前这台电脑/);

  const updateMessage = once(socket, "message");
  const progress = await presence.requestRuntimeUpdate({
    deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a", version: "0.3.0",
    envelope: { payload: "payload", signature: "signature" }
  });
  const command = JSON.parse((await updateMessage)[0].toString());
  assert.equal(command.type, "update_install");
  assert.equal(command.requestId, progress.requestId);
  assert.deepEqual(command.envelope, { payload: "payload", signature: "signature" });

  // Legacy Mac/Windows installers stop consuming challenges until installation
  // finishes. A protected action must fail, without killing their update socket.
  let duplicateCommands = 0;
  socket.on("message", raw => { if (JSON.parse(raw.toString()).type === "update_install") duplicateCommands++; });
  const repeated = await presence.requestRuntimeUpdate({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a", version: "0.3.0", envelope: command.envelope });
  assert.equal(repeated.requestId, progress.requestId);
  await assert.rejects(() => presence.requireProof({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a", method: "POST", path: "/api/chat" }), /未响应/);
  assert.equal(presence.isConnected("device-a", installationId), true);
  assert.equal(duplicateCommands, 0);

  socket.send(JSON.stringify({ type: "update_event", requestId: progress.requestId, status: "verifying" }));
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await presence.runtimeStatus({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a" })).update?.status, "verifying");

  socket.send(JSON.stringify({ type: "update_event", requestId: progress.requestId, status: "completed" }));
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await presence.runtimeStatus({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a" })).update?.status, "completed");
  socket.send(JSON.stringify({ type: 'update_event', requestId: progress.requestId, status: 'failed' }));
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal((await presence.runtimeStatus({ deviceId: 'device-a', installationId, userId: 'user-a', workspaceId: 'workspace-a' })).update?.status, 'completed');
  assert.equal((await presence.requestRuntimeUpdate({ deviceId: 'device-a', installationId, userId: 'user-a', workspaceId: 'workspace-a', version: '0.3.0', envelope: command.envelope })).requestId, progress.requestId);
  assert.equal(database.auditLogs.filter((row: any) => row.action === 'one_runtime.update.checkpoint').length, 3);
  await assert.rejects(() => presence.requireProof({ deviceId: 'device-a', installationId, userId: 'user-a', workspaceId: 'workspace-a', method: 'POST', path: '/api/chat' }), /未响应/);
  assert.equal(presence.isConnected('device-a', installationId), true, 'completed hand-off grace must not authorize chat or destroy hand-off');
  // A new socket has no in-memory progress. Recover from the durable journal
  // instead of sending the same installer to the old resident again.
  socket.close();
  await once(socket, 'close');
  await new Promise(resolve => setTimeout(resolve, 20));
  const disconnectedOwner = { deviceId: 'device-a', installationId, userId: 'user-a', workspaceId: 'workspace-a' };
  assert.equal((await presence.runtimeStatus(disconnectedOwner)).connectionState, 'reconnecting');
  assert.equal(presence.isConnected('device-a', installationId), false);
  await assert.rejects(() => presence.requireProof({ ...disconnectedOwner, method: 'POST', path: '/api/chat' }), /插入/);
  await assert.rejects(() => presence.requestRuntimeUpdate({ ...disconnectedOwner, version: '0.3.0', envelope: command.envelope }), /当前这台电脑/);
  await assert.rejects(() => presence.runtimeStatus({ ...disconnectedOwner, userId: 'foreign' }), /不属于/);
  await assert.rejects(() => presence.runtimeStatus({ ...disconnectedOwner, installationId: 'b'.repeat(32) }), /当前这台电脑/);
  const reconnected = new WebSocket(`ws://127.0.0.1:${address.port}/api/one-key/launcher?deviceId=device-a&installationId=${installationId}`);
  sockets.push(reconnected);
  const [reAuthRaw] = await once(reconnected, 'message');
  const reAuth = JSON.parse(reAuthRaw.toString());
  reconnected.send(JSON.stringify({ type: 'auth_response', challengeId: reAuth.challengeId, signature: sign(pair.privateKey, reAuth.nonce),
    capabilities: ['runtime_update_v1'], platform: 'windows', architecture: 'amd64', launcherVersion: '0.2.4', updateProtocol: 1 }));
  await once(reconnected, 'message');
  let redispatched = false;
  reconnected.on('message', raw => { if (JSON.parse(raw.toString()).type === 'update_install') redispatched = true; });
  const restored = await presence.runtimeStatus({ deviceId: 'device-a', installationId, userId: 'user-a', workspaceId: 'workspace-a' });
  assert.equal(restored.update?.recoveryRequired, true);
  assert.equal(restored.runtime?.version, '0.2.4');
  assert.equal((await presence.requestRuntimeUpdate({ deviceId: 'device-a', installationId, userId: 'user-a', workspaceId: 'workspace-a', version: '0.3.0', envelope: command.envelope })).requestId, progress.requestId);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(redispatched, false);
  const nextCommand = once(reconnected, 'message');
  const repair = await presence.requestRuntimeUpdate({ deviceId: 'device-a', installationId, userId: 'user-a', workspaceId: 'workspace-a', version: '0.3.13', envelope: command.envelope });
  assert.notEqual(repair.requestId, progress.requestId);
  assert.equal(JSON.parse((await nextCommand)[0].toString()).type, 'update_install');
  device.status = "revoked";
  await assert.rejects(() => presence.runtimeStatus({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a" }), /挂失/);

  reconnected.close();
  await once(reconnected, "close");
});

test('authenticated interrupted-install recovery is checkpointed before acknowledgement and rejects stale receipts', async () => {
  const pair=crypto.generateKeyPairSync('ed25519');
  const device={id:'device-a',serialNumber:'ONE-A',workspaceId:'workspace-a',userId:'user-a',status:'active',publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString(),createdAt:new Date().toISOString()};
  const db:any={oneKeyDevices:[device],auditLogs:[{id:'checkpoint',action:'one_runtime.update.checkpoint',workspaceId:device.workspaceId,actorUserId:device.userId,targetType:'one_key_device',targetId:device.id,requestId:'interrupted',createdAt:new Date().toISOString(),details:{installationId,platform:'macos',architecture:'arm64',fromVersion:'0.4.1',version:'0.4.2',status:'installing',startedAt:Date.now()}}]};
  const presence=new OneKeyPresence({read:async()=>db,mutate:async(fn:any)=>fn(db)} as any);
  const server=createServer();presence.attach(server);server.listen(0,'127.0.0.1');await once(server,'listening');
  const address=server.address();if(!address||typeof address==='string')throw new Error('missing server');
  const socket=new WebSocket(`ws://127.0.0.1:${address.port}/api/one-key/launcher?deviceId=${device.id}&installationId=${installationId}`);
  const [raw]=await once(socket,'message');const auth=JSON.parse(raw.toString());const ready=once(socket,'message');
  socket.send(JSON.stringify({type:'auth_response',challengeId:auth.challengeId,signature:sign(pair.privateKey,auth.nonce),platform:'macos',architecture:'arm64',launcherVersion:'0.4.1',updateProtocol:1}));await ready;
  socket.send(JSON.stringify({type:'runtime_recovery_event',requestId:'foreign',version:'0.4.2',status:'failed'}));
  await new Promise(resolve=>setTimeout(resolve,30));assert.equal(db.auditLogs.length,1);
  const ack=once(socket,'message');socket.send(JSON.stringify({type:'runtime_recovery_event',requestId:'interrupted',version:'0.4.2',status:'failed'}));
  const [ackRaw]=await ack;assert.equal(JSON.parse(ackRaw.toString()).type,'runtime_recovery_ack');
  assert.equal(db.auditLogs.at(-1).details.status,'failed');
  assert.equal((await presence.runtimeStatus({deviceId:device.id,installationId,userId:device.userId,workspaceId:device.workspaceId})).update?.status,'failed');
  socket.close();await once(socket,'close');await presence.close();await new Promise<void>(resolve=>server.close(()=>resolve()));
});

test("keeps one resident per Key and computer while allowing a newer runtime to take over", async () => {
  const pair = crypto.generateKeyPairSync("ed25519");
  const device = {
    id: "device-a", serialNumber: "ONE-A", workspaceId: "workspace-a", userId: "user-a", status: "active",
    publicKey: pair.publicKey.export({ type: "spki", format: "pem" }).toString(), createdAt: new Date().toISOString()
  };
  const store = { read: async () => ({ oneKeyDevices: [device] }), mutate: async () => undefined } as any;
  const presence = new OneKeyPresence(store);
  const server = createServer();
  presence.attach(server);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("测试服务未启动");

  const authenticate = async (version: string, expectReady: boolean) => {
    const socket = new WebSocket(`ws://127.0.0.1:${address.port}/api/one-key/launcher?deviceId=device-a&installationId=${installationId}`);
    const [authRaw] = await once(socket, "message");
    const auth = JSON.parse(authRaw.toString());
    const outcome = expectReady ? once(socket, "message") : once(socket, "close");
    socket.send(JSON.stringify({
      type: "auth_response", challengeId: auth.challengeId, signature: sign(pair.privateKey, auth.nonce),
      capabilities: ["runtime_update_v1"], platform: "macos", architecture: "arm64", launcherVersion: version, updateProtocol: 1
    }));
    const result = await outcome;
    if (expectReady) assert.equal(JSON.parse(result[0].toString()).type, "ready");
    else assert.equal(result[0], 4009);
    return socket;
  };

  const original = await authenticate("0.3.1", true);
  const respond = (raw: Buffer) => {
    const challenge = JSON.parse(raw.toString());
    if (challenge.type === "request_challenge") original.send(JSON.stringify({ type: "proof_response", challengeId: challenge.challengeId, signature: sign(pair.privateKey, challenge.nonce) }));
  };
  original.on("message", respond);
  const duplicate = await authenticate("0.3.1", false);
  assert.equal(duplicate.readyState, WebSocket.CLOSED);
  assert.equal((await presence.runtimeStatus({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a" })).runtime?.version, "0.3.1");

  const originalClosed = once(original, "close");
  const upgraded = await authenticate("0.3.2", true);
  assert.equal((await originalClosed)[0], 4009);
  assert.equal((await presence.runtimeStatus({ deviceId: "device-a", installationId, userId: "user-a", workspaceId: "workspace-a" })).runtime?.version, "0.3.2");

  // A sleep-broken connection still appears OPEN but cannot sign. A same
  // version replacement must recover without waiting for the heartbeat.
  const staleClosed = once(upgraded, "close");
  const recovered = await authenticate("0.3.2", true);
  await staleClosed;
  assert.equal(presence.isConnected("device-a", installationId), true);
  recovered.close();
  await once(recovered, "close");
  await presence.close();
  await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
});

test("factory WS verifies media and trusted installation even with a valid device signature",async()=>{
  const {computerHash}=await import("./oneKeyMedia.js");
  const pair=crypto.generateKeyPairSync("ed25519"),volumeUUID=crypto.randomUUID().toUpperCase();
  const device={id:"test-factory",workspaceId:"w",userId:"u",status:"active",serialNumber:"ONE-USB-F261227-0001",
    volumeUUID,trustedInstallations:[computerHash(installationId)],publicKey:pair.publicKey.export({type:"spki",format:"pem"}).toString()};
  const presence=new OneKeyPresence({read:async()=>({oneKeyDevices:[device]})} as any);
  const server=createServer();presence.attach(server);server.listen(0,"127.0.0.1");await once(server,"listening");
  const address=server.address();assert.ok(address && typeof address!=="string");
  try{
    for(const [installation,volume,ok] of [[installationId,undefined,false],[installationId,"copied",false],
      ["b".repeat(32),volumeUUID,false],[installationId,volumeUUID,true]] as const) {
      const socket:WebSocket=new WebSocket("ws://127.0.0.1:"+address.port+"/api/one-key/launcher?deviceId=test-factory&installationId="+installation);
      const [raw]=await once(socket,"message"),auth=JSON.parse(raw.toString());
      const result:Promise<unknown[]>=once(socket,ok?"message":"close");
      socket.send(JSON.stringify({type:"auth_response",challengeId:auth.challengeId,volumeUUID:volume,signature:sign(pair.privateKey,auth.nonce)}));
      const [message]=await result;
      if(ok)assert.equal(JSON.parse(String(message)).type,"ready");
      else assert.equal(message,4003);
      socket.terminate();
    }
  }finally{server.close();}
});

test('reconnect can finish inside the Windows/Mac handshake deadline without stealing another workspace or reconnecting after revocation',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const settle=()=>new Promise<void>(resolve=>setImmediate(resolve));
  const pair=crypto.generateKeyPairSync('ed25519');
  for(const scenario of ['normal','revoked','workspace','dropped'] as const){
    const owner={deviceId:'dev',userId:'me',workspaceId:'mine',installationId};
    const device={id:owner.deviceId,...owner,status:'active',publicKey:pair.publicKey.export({type:'spki',format:'pem'}).toString()};
    const db={oneKeyDevices:[device],auditLogs:[]};
    let release!:()=>void;
    const delayed=new Promise<void>(done=>{release=done;});
    const presence=new OneKeyPresence({read:async()=>db,mutate:async(fn:any)=>{await delayed;return fn(db);}} as any);
    const frames:any[]=[];
    const peer=()=>({readyState:Number(WebSocket.OPEN),send:(raw:string)=>frames.push(JSON.parse(raw)),
      close(){this.readyState=WebSocket.CLOSED;},terminate(){this.close();}});
    const previous=peer(),next=peer(),internal=presence as any;
    const common={deviceId:owner.deviceId,installationId,capabilities:new Set(),runtimeOwner:owner};
    internal.sockets.set(owner.deviceId,previous);
    internal.states.set(previous,{...common,authenticated:true});
    const nonce=crypto.randomBytes(32).toString('base64url');
    internal.states.set(next,{...common,authenticated:false,authChallengeId:'auth',authNonce:nonce});
    const frame=JSON.stringify({type:'auth_response',challengeId:'auth',signature:sign(pair.privateKey,nonce)});
    const replacing=internal.message(next,frame);
    await internal.message(next,frame);
    await settle();
    assert.deepEqual(frames.map(f=>f.type),['request_challenge']);
    t.mock.timers.tick(3999);await settle();
    assert.equal(internal.sockets.get('dev'),previous);
    if(scenario==='revoked')device.status='revoked';
    if(scenario==='workspace')device.workspaceId='other';
    if(scenario==='dropped')next.close();
    t.mock.timers.tick(1);await settle();
    const readyBeforeAudit=frames.some(f=>f.type==='ready');
    release();
    await replacing;
    assert.equal(readyBeforeAudit,scenario==='normal');
    assert.equal(internal.sockets.get('dev'),scenario==='normal'?next:previous);
    assert.equal(previous.readyState,scenario==='normal'?WebSocket.CLOSED:WebSocket.OPEN);
    if(scenario==='normal'){
      const proof=presence.requireProof({...owner,path:'/api/me',method:'GET'});
      await settle();
      const challenge=frames.at(-1);
      assert.equal(challenge.type,'request_challenge');
      assert.notEqual(challenge.challengeId,frames[0].challengeId);
      await internal.message(next,JSON.stringify({type:'proof_response',challengeId:challenge.challengeId,signature:sign(pair.privateKey,challenge.nonce)}));
      await proof;
    }
    await presence.close();
  }
});
