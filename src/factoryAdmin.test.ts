import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { batchState, FactoryAdmin, FactoryRecord, madeKeyMatches } from "./FactoryAdmin";

const started = "2026-12-27T08:00:00Z";
const expiry = "2027-01-26T08:00:00Z";
const sample = { serial: "ONE-USB-F261227-0001", createdAt: started, status: "reserved" as const };
const branded = { ...sample, profile: "the-one-v1" as const, batchId: "b1", batchLabel: "样品 A", gift: "standard-monthly" as const };

test("supplier controls are visible without fetching or displaying any code on mount", () => {
  const request = async () => { throw new Error("no inventory query before opening"); };
  const html = renderToStaticMarkup(createElement(FactoryAdmin, { request }));
  assert.match(html, /供应商制盘码/);
  assert.match(html, /我的制盘记录/);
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

test("batch drilldown uses the batch id even if labels match and combines status and serial filters", () => {
  assert.ok(madeKeyMatches(branded, "样品 ａ", "", "b1"));
  assert.ok(madeKeyMatches(branded, "one-usb-f", "reserved"));
  assert.ok(!madeKeyMatches(branded, "样品 A", "", "b2"));
  assert.ok(!madeKeyMatches(branded, "", "active", "b1"));
  assert.ok(!madeKeyMatches(sample, "", "", "b1"));
  assert.ok(madeKeyMatches(sample, "自行制作", ""));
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
