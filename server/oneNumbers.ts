import { randomInt } from "node:crypto";
import type { Database, User } from "./types.js";

type Identity = Pick<User, "id" | "oneNumber">;
type NumberScope = Pick<Database, "users" | "workspaces" | "oneKeyDevices">;

export function isOneNumber(value: unknown): value is string {
  return typeof value === "string" && /^[1-9][0-9]{8}$/.test(value);
}

// Only the store issues numbers. A disabled account still owns its number.
// Migration has no previous snapshot and accepts numbers already on disk.
function assertOneNumbersUnchanged(before: readonly Identity[], after: readonly Identity[]) {
  const existing = new Map(before.map(user => [user.id, user.oneNumber]));
  for (const user of after) {
    if (existing.get(user.id) !== user.oneNumber) throw new Error("ONE 号由系统分配，不可修改");
    existing.delete(user.id);
  }
  for (const number of existing.values()) {
    if (number !== undefined) throw new Error("已分配 ONE 号的账号只能停用");
  }
}

export function prepareOneNumberChanges(before: NumberScope, after: NumberScope) {
  // Most mutations have nothing to do with account creation or Key issuance.
  if (before.users.length === after.users.length &&
      before.oneKeyDevices.length === after.oneKeyDevices.length &&
      before.workspaces.length === after.workspaces.length &&
      after.users.every((user, i) => {
        const old = before.users[i];
        return old.id === user.id && old.oneNumber === user.oneNumber &&
          old.defaultWorkspaceId === user.defaultWorkspaceId && old.role === user.role &&
          old.registrationOrigin === user.registrationOrigin;
      })) return;
  assertOneNumbersUnchanged(before.users, after.users);
  return prepareOneNumbers(after);
}

// An identifier conveys no access. Never infer a membership or a credential
// from it. Reserve all persisted numbers before assigning any missing ones.
export function prepareOneNumbers(db: NumberScope) {
  const users = new Map(db.users.map(user => [user.id, user]));
  if (users.size !== db.users.length) throw new Error("账号 ID 重复，请核对数据");
  const reserved = new Map<string, string>();
  function reserve(id: string, number: string) {
    if (!isOneNumber(number) || (reserved.has(number) && reserved.get(number) !== id)) {
      throw new Error("已保存的 ONE 号无效或重复，请核对数据");
    }
    reserved.set(number, id);
  }
  for (const user of db.users) {
    if (user.oneNumber !== undefined) reserve(user.id, user.oneNumber);
  }
  const personal = new Set(db.workspaces.filter(w => w.kind !== "company").map(w => w.id));
  const keyOwners = new Set(db.oneKeyDevices
    .filter(key => users.get(key.userId)?.defaultWorkspaceId === key.workspaceId)
    .map(key => key.userId));
  const pending = db.users.filter(user => user.oneNumber === undefined &&
    personal.has(user.defaultWorkspaceId) &&
    (user.role === "admin" || user.registrationOrigin !== "visitor" || keyOwners.has(user.id)));
  if (!pending.length) return;

  // MySQL supplies committed reservations while holding a transaction lock.
  // Other instances may have assigned numbers since this process started.
  return function assign(locked: readonly Identity[] = [], draw = () => String(randomInt(100_000_000, 1_000_000_000))) {
    for (const row of locked) {
      if (row.oneNumber === undefined) continue;
      const cached = users.get(row.id);
      if (cached && cached.oneNumber !== row.oneNumber) throw new Error("账号编号已更新，请重新加载账号数据");
      reserve(row.id, row.oneNumber);
    }
    for (const user of pending) {
      for (let attempt = 0; attempt < 64; attempt++) {
        const candidate = draw();
        if (!isOneNumber(candidate) || reserved.has(candidate)) continue;
        reserved.set(candidate, user.id);
        user.oneNumber = candidate;
        break;
      }
      if (user.oneNumber === undefined) throw new Error("未能分配唯一 ONE 号，请重试");
    }
  };
}
