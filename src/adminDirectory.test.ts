import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { adminRead } from "./adminRead";
import { AdminDirectory, AdminShortcuts, adminSections } from "./AdminDirectory";

const pages = (query: string) => adminSections(query).flatMap(group => group.pages.map(page => page.id));

test("management directory has a single route for each tool, with billing subsections directly accessible", () => {
  const ids = pages("");
  assert.equal(new Set(ids).size, ids.length);
  assert.deepEqual(ids.sort(), [
    "accounts", "ai-tasks", "billing", "companies", "contexts", "keys", "logs", "membership",
    "models", "official-features", "overview", "sales", "usage", "users"
  ]);
  assert.deepEqual(pages("电力与收费"), ["membership", "accounts", "billing", "sales"]);
});

test("directory filters by Chinese business terms, aliases, group and normalized Latin words", () => {
  assert.deepEqual(pages("供应商 制盘码"), ["keys"]);
  assert.deepEqual(pages("ＯＮＥ　ＫＥＹ"), ["keys"]);
  assert.deepEqual(pages("  挂失 "), ["keys"]);
  assert.deepEqual(pages("账号 昵称"), ["users"]);
  assert.deepEqual(pages("模型 价格"), ["billing"]);
  assert.deepEqual(pages("会员"), ["membership"]);
  assert.deepEqual(pages("汇率"), ["accounts"]);
  assert.deepEqual(pages("审计"), ["logs"]);
  assert.deepEqual(pages("创建手动激活"), []);
});

test("directory exposes current location and collapsible categories without embedding account or device data", () => {
  const markup = renderToStaticMarkup(createElement(AdminDirectory, { current: "keys", onSelect() {} }));
  assert.match(markup, /aria-label="管理栏目"/);
  assert.equal(markup.match(/aria-current="page"/g)?.length, 1);
  assert.equal(markup.match(/aria-expanded="true"/g)?.length, 4);
  assert.match(markup, /ONE Key/);
  assert.doesNotMatch(markup, /初始化 ONE Key|手动激活|开通账号/);
});

test("quick actions distinguish an unavailable count from a zero count", () => {
  const markup = renderToStaticMarkup(createElement(AdminShortcuts, { onSelect() {}, pending: 0 }));
  assert.match(markup, /待入账充值 <strong>0<\/strong>/);
  assert.match(markup, /待核对用量 <strong>—<\/strong>/);
  assert.match(markup, /设备与制盘/);
});

test("an unresponsive endpoint times out without invalidating successful sibling reads", async () => {
  let aborted = false;
  const [stalled, available] = await Promise.allSettled([
    adminRead(signal => {
      signal.addEventListener("abort", () => { aborted = true; });
      return new Promise(() => {});
    }, 10),
    adminRead(async () => "inventory")
  ]);
  assert.equal(stalled.status, "rejected");
  assert.equal(aborted, true);
  assert.deepEqual(available, { status: "fulfilled", value: "inventory" });
});
