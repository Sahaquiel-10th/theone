import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test, { type TestContext } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { WebSocket } from 'ws';
import { OneKeyPresence } from './oneKeyPresence.js';
import type { Database, ExecutionTask } from './types.js';
import type { Store } from './db.js';

const owner = { deviceId: 'device', userId: 'user', workspaceId: 'workspace', installationId: 'a'.repeat(32) };
const command = { ...owner, version: '0.4.31', envelope: { payload: 'payload', signature: 'signature' } };
const task = { ...owner, id: 'local-task', status: 'running' } as ExecutionTask;

async function fixture(t: TestContext) {
  const pair = crypto.generateKeyPairSync('ed25519');
  const db = { oneKeyDevices: [{ ...owner, id: owner.deviceId, status: 'active', publicKey: pair.publicKey.export({ type: 'spki', format: 'pem' }).toString() }],
    auditLogs: [], executionTasks: [] } as unknown as Database;
  const store: Store = { read: async () => db, mutate: async change => change(db) };
  const presence = new OneKeyPresence(store), server = createServer();
  const sockets: WebSocket[] = [], sent: string[] = [];
  t.after(async () => {
    for (const s of sockets) s.terminate();
    await presence.close();
    if (server.listening) await new Promise<void>(resolve => server.close(() => resolve()));
  });
  presence.attach(server);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const address = server.address(); if (!address || typeof address === 'string') throw new Error('missing test server');
  const { port } = address;
  async function connect(version = '0.4.30') {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/api/one-key/launcher?deviceId=${owner.deviceId}&installationId=${owner.installationId}`);
    sockets.push(socket);
    const [raw] = await once(socket, 'message'), auth = JSON.parse(raw.toString());
    const signature = crypto.sign(null, Buffer.from(auth.nonce, 'base64url'), pair.privateKey).toString('base64url');
    const ready = once(socket, 'message');
    socket.send(JSON.stringify({ type: 'auth_response', signature, challengeId: auth.challengeId, launcherVersion: version,
      updateProtocol: 1, platform: 'macos', architecture: 'arm64', capabilities: ['runtime_update_v1', 'local_tools_v1'] }));
    assert.equal(JSON.parse((await ready)[0].toString()).type, 'ready');
    socket.on('message', data => { sent.push(JSON.parse(data.toString()).type); });
    return socket;
  }
  return { db, store, presence, connect, sent };
}

test('an authenticated new launcher can report recovery and briefly disconnect without losing the hand-off', async t => {
  const { presence, connect, sent } = await fixture(t);
  const first = await connect();
  const requested = once(first, 'message'), { requestId } = await presence.requestRuntimeUpdate(command);
  await requested;
  first.close(); await once(first, 'close');
  const next = await connect(command.version);
  const ack = once(next, 'message');
  next.send(JSON.stringify({ type: 'runtime_recovery_event', requestId, version: command.version, status: 'completed' }));
  assert.equal(JSON.parse((await ack)[0].toString()).type, 'runtime_recovery_ack');
  assert.equal((await presence.runtimeStatus(owner)).confirmation?.requestId, requestId);
  assert.equal(presence.readinessBusy(owner.deviceId, owner.installationId), false, 'a newly connected launcher can work immediately');
  next.close(); await once(next, 'close');
  const reconnecting = await presence.runtimeStatus(owner);
  assert.equal(reconnecting.connectionState, 'reconnecting');
  assert.equal(reconnecting.runtime?.version, '0.4.30');
  assert.equal(reconnecting.confirmation, undefined);
  assert.equal(reconnecting.update?.status, 'completed');
  assert.match(reconnecting.update?.message ?? '', /双击/);
  for (const key of ['workspaceId', 'userId', 'deviceId', 'installationId'] as const) {
    await assert.rejects(presence.runtimeStatus({ ...owner, [key]: 'b'.repeat(32) }));
  }
  await connect(command.version);
  assert.equal((await presence.runtimeStatus(owner)).confirmation?.requestId, requestId);
  await assert.rejects(presence.requestRuntimeUpdate(command), { code: 'ONE_RUNTIME_ALREADY_CURRENT' });
  assert.equal(sent.filter(type => type === 'update_install').length, 1);
});

test('late progress cannot downgrade an install, and an old resident never confirms success', async t => {
  const { db, presence, connect } = await fixture(t);
  const socket = await connect();
  const sent = once(socket, 'message'), { requestId } = await presence.requestRuntimeUpdate(command);
  await sent;
  for (const status of ['installing', 'downloading', 'verifying', 'installing', 'completed']) {
    socket.send(JSON.stringify({ type: 'update_event', requestId, status }));
  }
  for (let i = 0; i < 100 && !db.auditLogs.some(x => x.action === 'one_runtime.update.completed'); i++) await sleep(10);
  const history = db.auditLogs.filter(x => x.action === 'one_runtime.update.checkpoint').map(x => x.details?.status);
  assert.deepEqual(history, ['requested', 'installing', 'completed']);
  const result = await presence.runtimeStatus(owner);
  assert.equal(result.confirmation, undefined);
  assert.equal(presence.readinessBusy(owner.deviceId, owner.installationId), true, 'old resident is handing off');
  assert.match(result.update?.message ?? '', /双击/);
});

test('an update is blocked by this computer’s own active execution only and a rejected preflight never lingers', async t => {
  const { db, presence, connect } = await fixture(t);
  const socket = await connect();
  db.executionTasks.push({ ...task });
  await assert.rejects(presence.requestRuntimeUpdate(command), { code: 'ONE_RUNTIME_EXECUTION_BUSY' });
  assert.equal(db.auditLogs.length, 0);
  assert.equal((await presence.runtimeStatus(owner)).update, undefined);
  db.executionTasks[0].status = 'completed';
  for (const key of ['workspaceId', 'userId', 'deviceId', 'installationId'] as const) {
    db.executionTasks.push({ ...task, id: key, [key]: 'b'.repeat(32) });
  }
  const sent = once(socket, 'message');
  const request = await presence.requestRuntimeUpdate(command);
  assert.equal(request.status, 'requested');
  assert.equal(JSON.parse((await sent)[0].toString()).type, 'update_install');
  db.executionTasks.push({ ...task, id: 'late-work' });
  await assert.rejects(presence.startExecution(owner.deviceId, 'late-work', 'test', owner.installationId), /更新/);
});

test('a reassigned Key cannot expose the previous owner’s live update through the old connection', async t => {
  const { db, presence, connect } = await fixture(t);
  const socket = await connect(), sent = once(socket, 'message');
  await presence.requestRuntimeUpdate(command); await sent;
  db.oneKeyDevices[0].userId = 'other';
  await assert.rejects(presence.runtimeStatus(owner));
  await assert.rejects(presence.runtimeStatus({ ...owner, userId: 'other' }));
  await assert.rejects(presence.requestRuntimeUpdate({ ...command, userId: 'other' }));
});

test('a replacement socket cannot receive the previous resident’s installation command', async t => {
  const { presence, connect, sent } = await fixture(t);
  const original = await connect();
  const before = await presence.runtimeStatus(owner);
  original.close(); await once(original, 'close');
  await connect();
  await assert.rejects(presence.requestRuntimeUpdate({ ...command, expectedRuntime: before.runtime }), { code: 'ONE_RUNTIME_UPDATE_CHANGED' });
  assert.equal((await presence.runtimeStatus(owner)).update, undefined);
  assert.deepEqual(sent, []);
});

test('starting work between request and checkpoint leaves the update explicitly unstarted and retryable', async t => {
  const { db, store, presence, connect, sent } = await fixture(t);
  const socket = await connect();
  const mutate = store.mutate;
  store.mutate = async change => {
    db.executionTasks.push({ ...task }); store.mutate = mutate;
    return mutate(change);
  };
  await assert.rejects(presence.requestRuntimeUpdate(command), { code: 'ONE_RUNTIME_EXECUTION_BUSY' });
  assert.equal((await presence.runtimeStatus(owner)).update, undefined);
  assert.equal(db.auditLogs.length, 0);
  assert.deepEqual(sent, []);
  db.executionTasks[0].status = 'completed';
  const installed = once(socket, 'message');
  await presence.requestRuntimeUpdate(command);
  assert.equal(JSON.parse((await installed)[0].toString()).type, 'update_install');
});
