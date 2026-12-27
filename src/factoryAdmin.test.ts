import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { batchGroup, batchState, FactoryAdmin, FactoryRecord, batchTitle, factoryFeedback } from "./FactoryAdmin";
import { batchEmptyMessage, deviceRows, matchDevices } from "./AdminKeys";
import { keyInventory } from "./oneNumber";
import { ApiError } from "./oneApi";

const started = "2026-12-27T08:00:00Z";
const expiry = "2027-01-26T08:00:00Z";
const sample = { serial: "ONE-USB-F261227-0001", createdAt: started, status: "reserved" as const };
const branded = { ...sample, profile: "the-one-v1" as const, batchId: "b1", batchLabel: "样品 A", gift: "standard-monthly" as const };

test("supplier controls are visible without fetching or displaying any code on mount", () => {
  const request = async () => { throw new Error("no inventory query before opening"); };
  const html = renderToStaticMarkup(createElement(FactoryAdmin, { request, devices: () => "Wrong panel" }));
  assert.match(html, /供应商制盘码/);
  assert.match(html, /生成制盘码/);
  assert.doesNotMatch(html, /Wrong panel|设备管理/);
  assert.doesNotMatch(html, /factory-secret|确认生成|已复制/);
});

test("a spent code can finish verification until explicitly disabled or expired", () => {
  const item = { id: "b1", label: "甲", used: 2, remaining: 1, limit: 3, ready: 1, activated: 0, createdAt: started, expiresAt: expiry };
  const now = Date.parse(started);
  assert.equal(batchState(item, now), "可使用");
  const spent = { ...item, remaining: 0, used: 3 };
  assert.equal(batchState(spent, now), "已用完");
  assert.equal(batchState(spent, Date.parse(expiry)), "已过期");
  assert.equal(batchState({ ...spent, revokedAt: started }, now), "已停用");
});

test("batch drilldown excludes all other batches, unassigned and legacy devices even if labels match", () => {
  const owner = { id: "original", username: "owner", defaultWorkspaceId: "mine", enabled: true, oneNumber: "123456789" };
  const original = { id: "d1", username: owner.username, userId: owner.id, workspaceId: "mine", source: "factory" as const,
    serialNumber: branded.serial, status: "active" as const, createdAt: started };
  const inventory = keyInventory([owner], [original, { ...original, id: "other", source: "legacy", serialNumber: "legacy" }]);
  const records = [{ ...branded, status: "active" as const }, { ...branded, batchId: "b2", serial: "otherBatch" },
    { ...sample, serial: "myOwn" }];
  const visible = deviceRows(inventory, records, "b1");
  assert.equal(visible.length, 1);
  assert.equal(visible[0].bound?.owner, owner);
  assert.deepEqual(matchDevices(visible, inventory, "样品 ａ"), visible);
  assert.deepEqual(matchDevices(visible, inventory, "ONE 123 456 789"), visible);
  assert.deepEqual(matchDevices(visible, inventory, "legacy"), []);
  assert.deepEqual(deviceRows(inventory, records, "empty"), []);
  assert.deepEqual(deviceRows(inventory, [], "b1"), []);
  const directory = deviceRows(inventory, records);
  assert.equal(directory.length, 4);
  assert.equal(matchDevices(directory, inventory, "自行制盘").length, 1);
  assert.equal(matchDevices(directory, inventory, "样品 A").length, 2);
  assert.equal(matchDevices(directory, inventory, "otherBatch").length, 1);

  for (const source of ["scan", "legacy"] as const) {
    const different = keyInventory([owner], [{ ...original, source }]);
    assert.equal(deviceRows(different, records, "b1")[0].bound, undefined);
  }
  const stale = keyInventory([owner], [{ ...original, workspaceId: "wrong" }]);
  assert.equal(deviceRows(stale, records, "b1")[0].bound?.owner, undefined);
  assert.equal(deviceRows(inventory, [branded], "b1")[0].bound, undefined);
});

test("code sections keep unfinished verification visible and preserve identifier and lifecycle", () => {
  const row = { id: "batch-A1B2C3D4", label: "样品 A", used: 0, remaining: 1, limit: 1, ready: 0, activated: 0, createdAt: started, expiresAt: expiry };
  const now = Date.parse(started);
  assert.equal(batchTitle(row), "样品 A · #A1B2C3D4");
  assert.equal(batchGroup(row, now), "current");
  assert.match(batchEmptyMessage(row, now), /供应商/);
  assert.match(batchEmptyMessage({ ...row, revokedAt: started }, now), /已停用/);
  assert.match(batchEmptyMessage(row, Date.parse(expiry)), /已过期/);
  assert.match(batchEmptyMessage({ ...row, used: 1 }, now), /刷新核对/);
  assert.equal(batchGroup({ ...row, used: 1, remaining: 0 }, now), "current");
  assert.equal(batchGroup({ ...row, used: 1, ready: 1, remaining: 0 }, now), "ended");
  assert.equal(batchGroup(row, Date.parse(expiry)), "ended");
  assert.equal(batchGroup({ ...row, revokedAt: started }, now), "ended");
  assert.equal(batchGroup({ ...row, archivedAt: started }, now), "archived");
  assert.equal(batchGroup({ ...row, revokedAt: started, deletedAt: started }, now), "deleted");
  for (const code of ["QUOTA", "BUSY", "INVALID", "CONFLICT"]) {
    assert.ok(factoryFeedback(new ApiError("secret", undefined, 409, code)));
    assert.doesNotMatch(factoryFeedback(new ApiError("secret", undefined, 409, code))!, /secret/);
  }
});

test("records separate planned branding and gift from confirmed verification and grant, including legacy Keys", () => {
  const legacy = renderToStaticMarkup(createElement(FactoryRecord, { row: sample }));
  assert.doesNotMatch(legacy, /图标|已发放|首次激活时发放|普通会员/);
  const pending = renderToStaticMarkup(createElement(FactoryRecord, { row: branded }));
  assert.match(pending, /The One · ONE 图标 · 待复检/);
  assert.match(pending, /首次激活时发放/);
  assert.doesNotMatch(pending, /复检通过|已发放/);
  const row = { ...branded, readyAt: started, status: "active" as const, hardwareRecorded: true,
    rawSecret: "never expose", giftEndsAt: "stale time", userId: "hidden owner" };
  const missing = renderToStaticMarkup(createElement(FactoryRecord, { row }));
  assert.match(missing, /发放状态待核对/);
  const active = renderToStaticMarkup(createElement(FactoryRecord, { row: { ...row, giftGrantedAt: started } }));
  assert.match(active, /复检通过/);
  assert.match(active, /普通会员 1 个月 · 99 元档/);
  assert.match(active, /已发放/);
  assert.doesNotMatch(active, /never expose|stale time|hidden owner/);
});
