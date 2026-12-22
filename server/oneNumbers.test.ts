import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { isOneNumber, prepareOneNumberChanges, prepareOneNumbers } from "./oneNumbers.js";
import { publicUser } from "./serializers.js";
import type { OneKeyDevice, User, Workspace } from "./types.js";

const createdAt = "2026-12-22T00:00:00Z";
function account(id: string, values: Partial<User> = {}): User {
  return { id, username: id, defaultWorkspaceId: "space-" + id, enabled: true, role: "user", passwordHash: "test-only", createdAt, ...values };
}
function key(user: User, workspaceId = user.defaultWorkspaceId): OneKeyDevice {
  return { id: "key-" + user.id, userId: user.id, workspaceId, serialNumber: "test-" + user.id, publicKey: "test", status: "revoked", createdAt };
}
function fixture(...users: User[]) {
  const workspaces: Workspace[] = users.map(u => ({
    id: u.defaultWorkspaceId, slug: u.id, name: u.id, status: "active", createdAt, updatedAt: createdAt
  }));
  return { users, workspaces, oneKeyDevices: [] as OneKeyDevice[] };
}

test("only personal accounts, admins and historical personal Key owners get ONE numbers", () => {
  const admin = account("admin", { role: "admin" }), normal = account("normal"), disabled = account("inactive", { enabled: false });
  const visitor = account("visitor", { registrationOrigin: "visitor" });
  const holder = account("holder", { registrationOrigin: "visitor" }), employee = account("employee");
  const db = fixture(admin, normal, disabled, visitor, holder, employee);
  db.workspaces.at(-1)!.kind = "company";
  db.oneKeyDevices.push(key(visitor, normal.defaultWorkspaceId), key(holder), key(employee));
  const keys = structuredClone(db.oneKeyDevices);
  prepareOneNumbers(db)!();
  assert.ok([admin, normal, disabled, holder].every(u => isOneNumber(u.oneNumber)));
  assert.equal(visitor.oneNumber, undefined);
  assert.equal(employee.oneNumber, undefined);
  assert.deepEqual(db.oneKeyDevices, keys);
  assert.equal(prepareOneNumbers(db), undefined);
  const before = structuredClone(db);
  db.oneKeyDevices.push({ ...key(visitor), id: "first-personal", status: "active" });
  prepareOneNumberChanges(before, db)!();
  assert.ok(isOneNumber(visitor.oneNumber));
  assert.equal(holder.oneNumber, before.users.find(u => u.id === holder.id)!.oneNumber);
});

test("issuance reserves disabled, concurrent and same-batch numbers, including records later in the list", () => {
  const first = account("first"), second = account("second");
  const db = fixture(first, second, account("old", { enabled: false, oneNumber: "111111111" }));
  const candidates = ["111111111", "222222222", "100000000", "100000000", "999999999"];
  prepareOneNumbers(db)!([{ id: "concurrent", oneNumber: "222222222" }], () => candidates.shift()!);
  assert.deepEqual(db.users.map(u => u.oneNumber), ["100000000", "999999999", "111111111"]);
  const exhausted = fixture(account("new"), db.users[2]);
  assert.throws(() => prepareOneNumbers(exhausted)!([], () => "111111111"), /未能分配/);
  assert.equal(exhausted.users[0].oneNumber, undefined);
});

test("invalid, duplicate or stale persisted numbers fail closed without silent reassignment", () => {
  for (const value of ["", "012345678", "1234567890", "12345678", "１２３４５６７８９", 123456789, null]) {
    assert.equal(isOneNumber(value), false);
    assert.throws(() => prepareOneNumbers(fixture(account("a", { oneNumber: value as string }))), /无效/);
  }
  const first = account("first", { oneNumber: "111111111" });
  assert.throws(() => prepareOneNumbers(fixture(first, account("other", { oneNumber: first.oneNumber }))), /重复/);
  assert.throws(() => prepareOneNumbers(fixture(first, account("first"))), /重复/);
  assert.throws(() => prepareOneNumbers(fixture(first, account("new")))!([{ id: "first", oneNumber: "222222222" }]), /已更新/);
});

test("changes cannot choose, reassign, erase or recycle a number", () => {
  const stored = fixture(account("a", { oneNumber: "111111111" }));
  for (const oneNumber of ["222222222", undefined]) {
    assert.throws(() => prepareOneNumberChanges(stored, fixture(account("a", { oneNumber }))), /不可修改/);
  }
  assert.throws(() => prepareOneNumberChanges(stored, fixture()), /只能停用/);
  assert.throws(() => prepareOneNumberChanges(stored, fixture(account("b", { oneNumber: "111111111" }))), /不可修改/);
  assert.throws(() => prepareOneNumberChanges(fixture(), stored), /不可修改/);
});

test("authenticated account projection only includes approved fields and valid ONE numbers", () => {
  const user = { ...account("a", { oneNumber: "123456789" }), privateIdentity: "sensitive", visitorAuthVersion: 5 };
  assert.deepEqual(publicUser(user), {
    id: "a", username: "a", defaultWorkspaceId: "space-a", enabled: true, role: "user", createdAt, oneNumber: "123456789"
  });
  assert.equal("oneNumber" in publicUser(account("b", { oneNumber: "bad" })), false);
  assert.equal("oneNumber" in publicUser(account("guest", { registrationOrigin: "visitor" })), false);
});

test("JSON store migrates existing accounts, issues on creation and preserves identities on restart and rollback", async t => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "one-number-test-"));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  const run = async (script: string) => JSON.parse((await promisify(execFile)(process.execPath, [
    "--import", "tsx", "--input-type=module", "-e",
    `import assert from "node:assert/strict"; const { store } = await import("./server/db.ts"); ${script}
    console.log(JSON.stringify((await store.read()).users.map(({id, oneNumber}) => [id, oneNumber])));`
  ], { env: { PATH: process.env.PATH, DB_PROVIDER: "json", ONE_DATA_DIR: directory, NODE_ENV: "test" }, timeout: 60_000 })).stdout);
  const db = fixture(account("admin", { role: "admin" }), account("holder"), account("old", { oneNumber: "234567890" }));
  db.oneKeyDevices.push(key(db.users[1]));
  await fs.writeFile(path.join(directory, "db.json"), JSON.stringify(db));
  const issued = await run(`
    const created = await store.mutate(db => {
      const user = ${JSON.stringify(account("created"))};
      db.users.push(user);
      db.workspaces.push(${JSON.stringify(fixture(account("created")).workspaces[0])});
      return user;
    });
    assert.match(created.oneNumber, /^[1-9][0-9]{8}$/);
    await assert.rejects(store.mutate(db => { delete db.users[0].oneNumber; }), /不可修改/);
    await assert.rejects(store.mutate(db => db.users.pop()), /只能停用/);
  `);
  assert.equal(issued.length, 4);
  assert.ok(issued.every(([, number]: string[]) => isOneNumber(number)));
  assert.equal(issued[2][1], "234567890");
  assert.deepEqual(await run(`
    await store.mutate(db => { db.users[1].enabled = false; db.users[1].username = "renamed"; });
    assert.equal((await store.read()).oneKeyDevices[0].userId, "holder");
  `), issued);
  assert.deepEqual(await run(""), issued);
});
