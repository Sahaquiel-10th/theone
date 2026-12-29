import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import test, { type TestContext } from "node:test";
import express from "express";
import { WebSocket } from "ws";
import { identityAccess } from "./enterprisePolicy.js";
import { auth, requireOneKeySession, requireRole } from "./middleware.js";
import { installKeyPresenceWatch } from "./keyPresenceWatch.js";
import { OneKeyPresence } from "./oneKeyPresence.js";
import { OneKeyService } from "./oneKeyService.js";
import { changeKeyAdminAccess, keySessionRole } from "./oneKeyAccess.js";
import { computerHash } from "./oneKeyMedia.js";
import { signToken } from "./security.js";
import type { Database, OneKeyDevice } from "./types.js";

async function fixture(t: TestContext) {
  const secret = crypto.randomUUID(), installationId = crypto.randomUUID();
  const owner = { userId: "owner", workspaceId: "home" };
  const pair = (id: string, accessScope?: "personal") => {
    const keys = crypto.generateKeyPairSync("ed25519");
    const device: OneKeyDevice = {
      ...owner, id, serialNumber: id, status: "active", createdAt: new Date().toISOString(),
      publicKey: keys.publicKey.export({ format: "pem", type: "spki" }).toString(),
      ...(accessScope ? { accessScope } : {})
    };
    const sign = (nonce: string) => crypto.sign(null, Buffer.from(nonce, "base64url"), keys.privateKey).toString("base64url");
    return { device, sign };
  };
  const legacy = pair("original"), personal = pair("via-wechat", "personal");
  const db = {
    users: ["owner", "other"].map(id => ({ id, enabled: true, role: "admin", defaultWorkspaceId: "home" })),
    // Older admin workspaces predate the optional kind field.
    workspaces: ["home", "second"].map(id => ({ id, status: "active" })),
    workspaceMembers: [owner, { ...owner, workspaceId: "second" }, { ...owner, userId: "other" }]
      .map(scope => ({ ...scope, role: "owner" })),
    oneKeyDevices: [legacy.device, personal.device], deviceChallenges: [], oneTimeLoginCodes: []
  } as unknown as Database;
  const store = { read: async () => db, mutate: async <T>(fn: (state: Database) => T) => fn(db) };
  const keys = new OneKeyService(store), oneKeyPresence = new OneKeyPresence(store);
  const app = express(), session = auth(secret, { store, oneKeyPresence });
  installKeyPresenceWatch(app, [session, requireOneKeySession], oneKeyPresence);
  app.get("/api/me", session, (req, res) => {
    const scope = { userId: req.user!.id, workspaceId: req.workspaceId! };
    const access = identityAccess(db, scope, req.oneKeyDeviceId);
    res.json({ ...scope, role: req.user!.role, access: access.role, personalKeySession: access.personalKeySession });
  });
  app.get("/api/admin/users", session, requireOneKeySession, requireRole("admin"), (_req, res) => res.sendStatus(204));
  app.post("/api/me/password", session, requireRole("admin"), (_req, res) => res.sendStatus(204));
  const server = app.listen(0, "127.0.0.1");
  const sockets: WebSocket[] = [];
  oneKeyPresence.attach(server);
  t.after(async () => {
    for (const socket of sockets) socket.terminate();
    await oneKeyPresence.close();
    server.closeAllConnections();
    server.close();
  });
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const host = "127.0.0.1:" + address.port;
  async function connect({ device, sign }: typeof legacy) {
    const socket = new WebSocket(`ws://${host}/api/one-key/launcher?deviceId=${device.id}&installationId=${installationId}`);
    sockets.push(socket);
    const [raw] = await once(socket, "message");
    const challenge = JSON.parse(raw.toString());
    socket.send(JSON.stringify({ type: "auth_response", challengeId: challenge.challengeId, signature: sign(challenge.nonce), volumeUUID: device.volumeUUID }));
    const [reply] = await once(socket, "message");
    assert.equal(JSON.parse(reply.toString()).type, "ready");
    socket.on("message", raw => {
      const msg = JSON.parse(raw.toString());
      if (msg.type === "request_challenge") socket.send(JSON.stringify({
        type: "proof_response", challengeId: msg.challengeId, signature: sign(msg.nonce)
      }));
    });
    return socket;
  }
  async function redeem({ device, sign }: typeof legacy) {
    const challenge = await keys.challenge(device.id, installationId, device.volumeUUID);
    const { loginCode } = await keys.verify(challenge.challengeId, sign(challenge.nonce));
    return keys.redeem(loginCode);
  }
  // Even an existing, correctly signed session claiming admin must respect the device in storage.
  function sessionFor(key: typeof legacy, overrides = {}) {
    const token = signToken({ sub: owner.userId, role: "admin", workspaceId: owner.workspaceId,
      deviceId: key.device.id, installationId, ...overrides }, secret);
    return (path = "/api/me") => fetch("http://" + host + path, {
      method: path === "/api/me/password" ? "POST" : "GET",
      headers: { cookie: "one_session=" + token, "x-workspace-id": "second" }
    });
  }
  return { db, keys, owner, personal, legacy, connect, redeem, sessionFor, oneKeyPresence, installationId };
}

test("an explicit grant requires fresh Key login, cannot transfer and can be revoked mid-session", async t => {
  const { db, owner, personal, legacy, installationId, redeem, connect, sessionFor } = await fixture(t);
  db.auditLogs = [];
  const u = db.users[0], d = personal.device;
  u.wechatBinding = { workspaceId: owner.workspaceId, subjectHash: "test", linkedAt: d.createdAt };
  d.serialNumber = "ONE-USB-F260812-0025";
  d.volumeUUID = crypto.randomUUID();
  d.trustedInstallations = [computerHash(installationId)];
  await connect(personal);
  const prior = sessionFor(personal, {role:(await redeem(personal)).role});
  const admin = "/api/admin/users";
  assert.equal((await prior(admin)).status, 403);
  const change = (enable: boolean, revision: number) => changeKeyAdminAccess(db, {
    issuer: { kind:"primary", id:legacy.device.id }, requestId:"test", serialNumber:d.serialNumber,
    targetId:d.id, enable, revision
  });
  assert.equal(change(true, 0).status, 200);
  assert.equal((await prior(admin)).status, 401);
  assert.equal((await sessionFor(personal)(admin)).status, 401);
  const next = await redeem(personal);
  assert.equal(next.role, "admin");
  const elevated = sessionFor(personal, {role:next.role,adminRevision:next.adminRevision});
  assert.equal((await elevated(admin)).status, 204);
  assert.equal((await (await elevated()).json()).access, "platform_admin");
  assert.equal(keySessionRole(db, u, {...d, id:"other"}), "user");
  assert.equal(keySessionRole(db, u, {...d, workspaceId:"second"}), "user");
  assert.equal(keySessionRole(db, {...u, role:"user"}, d), "user");
  assert.equal(keySessionRole(db, {...u, wechatBinding:undefined}, d), "user");
  assert.equal(change(false, 1).status, 200);
  assert.equal((await elevated(admin)).status, 403);
  assert.equal((await (await elevated()).json()).access, "personal");
  assert.equal((await redeem(personal)).role, "user");
  assert.equal(change(true, 2).status, 200);
  assert.equal((await elevated(admin)).status, 401);
});

test("a personal Key shares the admin's workspace but never the original Key's administrative authority", async t => {
  const { db, owner, legacy, personal, redeem, connect, sessionFor } = await fixture(t);
  await Promise.all([connect(legacy), connect(personal)]);
  const oldKey = sessionFor(legacy), newKey = sessionFor(personal);
  assert.equal((await redeem(legacy)).role, "admin");
  assert.equal((await redeem(personal)).role, "user");
  const [original, activated] = await Promise.all([oldKey(), newKey()]);
  assert.deepEqual(await original.json(), { ...owner, role: "admin", access: "platform_admin", personalKeySession: true });
  assert.deepEqual(await activated.json(), { ...owner, role: "user", access: "personal", personalKeySession: true });
  for (const path of ["/api/admin/users", "/api/me/password"]) {
    assert.equal((await newKey(path)).status, 403, path);
    assert.equal((await oldKey(path)).status, 204, path);
  }
  assert.equal(db.users[0].role, "admin");
});

test("personal sessions stay pinned to the exact live Key, account, workspace and installation", async t => {
  const { db, keys, legacy, personal, connect, sessionFor } = await fixture(t);
  const oldKey = sessionFor(legacy), newKey = sessionFor(personal);
  const original = await connect(legacy);
  await connect(personal);
  for (const mismatched of [{ workspaceId: "second" }, { sub: "other" }, { installationId: crypto.randomUUID() }]) {
    assert.equal((await sessionFor(personal, mismatched)()).status, 428);
  }
  await keys.revoke(personal.device.id);
  assert.equal((await newKey()).status, 428);
  assert.equal((await oldKey("/api/admin/users")).status, 204);
  const closed = once(original, "close");
  original.close();
  await closed;
  assert.equal((await oldKey("/api/admin/users")).status, 428);
  assert.equal(db.users[0].role, "admin");
});

test("promoting an account cannot upgrade a self-activated Key, even on a fresh login", async t => {
  const { db, personal, redeem, connect, sessionFor } = await fixture(t);
  db.users[0].role = "user";
  await connect(personal);
  const initial = await redeem(personal);
  const existing = sessionFor(personal, { role: initial.role });
  assert.equal((await existing()).status, 200);
  db.users[0].role = "admin";
  const renewed = await redeem(personal);
  assert.equal(renewed.role, "user");
  for (const session of [existing, sessionFor(personal, { role: renewed.role })]) {
    const me = await (await session()).json();
    assert.equal(me.role, "user");
    assert.equal(me.access, "personal");
    assert.equal((await session("/api/admin/users")).status, 403);
    assert.equal((await session("/api/me/password")).status, 403);
  }
  assert.equal(db.users[0].role, "admin");
});

test("only an authenticated tab on the bound Key may watch, and unplug wakes idle tabs", {timeout: 8000}, async t => {
  const {db, owner, personal, legacy, connect, sessionFor, oneKeyPresence, installationId} = await fixture(t);
  const socket = await connect(personal);
  const path = "/api/me/key-presence";
  assert.equal(identityAccess(db, owner, personal.device.id).keySessionId, personal.device.id);
  assert.equal(identityAccess(db, owner).keySessionId, undefined);
  assert.equal(identityAccess(db, {...owner, workspaceId:"second"}, personal.device.id).keySessionId, undefined);
  for (const overrides of [{workspaceId:"second"}, {sub:"other"}, {installationId:crypto.randomUUID()}, {deviceId:undefined}, {deviceId:legacy.device.id}]) {
    assert.equal((await sessionFor(personal, overrides)(path)).status, 428);
  }
  // Synchronize on the live registration, not a timer or just a sent challenge.
  const wait = oneKeyPresence.waitForDisconnect.bind(oneKeyPresence);
  let notify!: () => void;
  const listening = new Promise<void>(resolve => { notify = resolve; });
  let count = 0;
  oneKeyPresence.waitForDisconnect = (params, signal) => {
    const pending = wait(params, signal);
    if (++count === 2) notify();
    return pending;
  };
  const exact = {...owner, deviceId:personal.device.id, installationId};
  assert.equal(await wait({...exact, workspaceId:"second"}, new AbortController().signal), "disconnected");
  const stop = new AbortController();
  const abandoned = wait(exact, stop.signal);
  stop.abort();
  assert.equal(await abandoned,"disconnected");
  const requests = [sessionFor(personal)(path),sessionFor(personal)(path)];
  await listening;
  socket.close();
  for (const response of await Promise.all(requests)) {
    assert.equal(response.status, 200);
    assert.match(response.headers.get("cache-control")!, /no-store/);
    assert.deepEqual(await response.json(), {state:"disconnected"});
  }
  assert.equal((await sessionFor(personal)(path)).status, 428);
  await connect(personal);
  assert.equal((await sessionFor(personal)()).status, 200);
});
