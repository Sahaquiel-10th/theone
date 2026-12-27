import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import test, { type TestContext } from "node:test";
import express from "express";
import { auth, requireOneKeySession } from "./middleware.js";
import { OneKeyService } from "./oneKeyService.js";
import { installPersonalKeyRoutes } from "./personalKeyRoutes.js";
import { identityAccess } from "./enterprisePolicy.js";
import { signToken } from "./security.js";
import type { Database } from "./types.js";

async function fixture(t: TestContext) {
  const db = {
    users: ["alice", "bob"].map(id => ({ id, defaultWorkspaceId: id + "-home", enabled: true, role: "user" })),
    workspaces: ["alice-home", "bob-home", "second", "team"].map(id => ({
      id, status: "active", kind: id === "team" ? "company" : "personal"
    })),
    workspaceMembers: [["alice", "alice-home"], ["bob", "bob-home"], ["alice", "second"], ["alice", "team"], ["bob", "alice-home"]]
      .map(([userId, workspaceId]) => ({ userId, workspaceId, role: userId === "bob" && workspaceId === "alice-home" ? "member" : "owner" })),
    oneKeyDevices: [], deviceChallenges: [], oneTimeLoginCodes: []
  } as unknown as Database;
  const store = { read: async () => db, mutate: async <T>(fn: (d: Database) => T) => fn(db) };
  const keys = new OneKeyService(store);
  for (const [userId, workspaceId, serialNumber] of [
    ["alice", "alice-home", "A"], ["alice", "alice-home", "B"], ["bob", "bob-home", "C"],
    ["alice", "second", "D"], ["alice", "team", "E"], ["bob", "alice-home", "F"]
  ]) {
    await keys.provision({ userId, workspaceId, serialNumber });
  }
  const [a, b, c, d, e, f] = db.oneKeyDevices;
  const app = express();
  const secret = randomUUID();
  const session = auth(secret, { store, oneKeyPresence: {
    // The route must recheck scope after the asynchronous presence operation.
    requireProof: async () => {},
    runtimeStatus: async () => { throw Error("unexpected status check"); }
  } });
  installPersonalKeyRoutes(app, [session, requireOneKeySession], store);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => { server.closeAllConnections(); server.close(); });
  await once(server, "listening");
  const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port + "/api/me/one-keys";
  const get = (deviceId: string | null, sub = "alice", workspaceId = "alice-home", extra = {}) =>
    fetch(url + "?workspaceId=bob-home&userId=bob", {headers: {
      authorization: "Bearer " + signToken({sub, workspaceId, deviceId, role: "user"},secret),
      "x-workspace-id":"bob-home", ...extra
    }});
  return { db, keys, a, b, c, d, e, f, get };
}

test("personal Keys list is scoped by both account and space and returns metadata only", async t => {
  const { a, b, c, d, e, f, get } = await fixture(t);
  const response = await get(b.id);
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control")!, /no-store/);
  assert.deepEqual(await response.json(), { devices: [
    {id:b.id, serialNumber:"B", status:"active", createdAt:b.createdAt, current:true},
    {id:a.id, serialNumber:"A", status:"active", createdAt:a.createdAt, current:false}
  ]});
  assert.equal((await get(c.id, "bob", "bob-home")).status, 200);
  assert.equal((await get(c.id)).status, 428);
  assert.equal((await get(d.id)).status, 428);
  assert.equal((await get(a.id, "alice", "bob-home")).status, 403);
  assert.equal((await get(e.id, "alice", "team")).status, 403);
  assert.equal((await get(f.id, "bob")).status, 403);
  assert.equal((await get(null)).status, 428);
  assert.equal((await get(a.id, "alice", "alice-home", {"x-one-user":"bob"})).status, 409);
});

test("revoking one Key hides no other device and invalidates only its own pending login", async t => {
  const { db, keys, a, b, get } = await fixture(t);
  const installationId = "computer-a-" + "1".repeat(32);
  await keys.challenge(a.id, installationId);
  await keys.challenge(b.id, installationId);
  await keys.revoke(a.id);
  assert.equal((await get(a.id)).status, 428);
  assert.ok(db.deviceChallenges[0].usedAt);
  assert.equal(db.deviceChallenges[1].usedAt, undefined);
  const response = await get(b.id);
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).devices.map((d: {serialNumber:string; status:string}) => [d.serialNumber,d.status]),
    [["B","active"],["A","revoked"]]);
  db.workspaceMembers[0].status = "disabled";
  assert.equal((await get(b.id)).status, 403);
  await assert.rejects(() => keys.provision({userId:"alice",workspaceId:"bob-home",serialNumber:"X"}),/不属于/);
});

test("a returned personal Key disappears only after release and stays revoked", async t => {
  const { db, keys, a, b, c, get } = await fixture(t);
  a.accessScope = "personal";
  await keys.revoke(a.id);
  const list = async () => (await (await get(b.id)).json()).devices.map((d: {id: string}) => d.id);
  assert.deepEqual(await list(), [b.id, a.id]);
  a.returnedToStockAt = new Date().toISOString();
  assert.deepEqual(await list(), [b.id]);
  assert.equal((await get(a.id)).status, 428);
  assert.equal(db.oneKeyDevices.find(d => d.id === a.id)?.status, "revoked");
  const other = await get(c.id, "bob", "bob-home");
  assert.deepEqual((await other.json()).devices.map((d: {id: string}) => d.id), [c.id]);
});

test("device controls only appear for active personal owner Key sessions", async t => {
  const {db,a,c,d,e,f,keys} = await fixture(t);
  const scope = {userId:"alice", workspaceId:"alice-home"};
  assert.equal(identityAccess(db,scope,a.id).personalKeySession, true);
  for (const id of [undefined, c.id, d.id]) assert.equal(identityAccess(db,scope,id).personalKeySession, false);
  assert.equal(identityAccess(db,{...scope,workspaceId:"team"},e.id).personalKeySession, false);
  assert.equal(identityAccess(db,{...scope,userId:"bob"},f.id).personalKeySession, false);
  await keys.revoke(a.id);
  assert.equal(identityAccess(db,scope,a.id).personalKeySession, false);
});
