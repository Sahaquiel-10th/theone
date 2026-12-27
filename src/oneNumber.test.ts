import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { AccountKeys, PersonalKeyList, WechatBinding } from "./AccountKeys";
import { OneKeysTab } from "./AdminKeys";
import { accountScope, formatOneNumber, keyInventory, matchesAccount, matchesIssuedKey, type AdminKey } from "./oneNumber";

const alice = { id: "alice", defaultWorkspaceId: "personal", enabled: true, username: "alice", profile: { displayName: "小林" }, oneNumber: "123456789" };
const bob = { ...alice, id: "bob", username: "bob", oneNumber: "987654321" };
const key: AdminKey = { id: "dev1", userId: alice.id, workspaceId: "personal", username: alice.username, serialNumber: "ONE-0001", status: "active", createdAt: "2026-02-02T00:00:00Z" };
const inventory = keyInventory([alice, bob], [
  key, { ...key, id: "dev2", serialNumber: "ONE-0002" },
  { ...key, id: "dev3", serialNumber: "OLD", status: "revoked" },
  { ...key, id: "dev4", serialNumber: "OTHER", workspaceId: "company" },
  { ...key, id: "dev5", serialNumber: "ANOTHER", userId: bob.id },
]);
const request = async () => { throw new Error("Rendering must not issue an API request"); };
const renderKeys = (scope = "") => renderToStaticMarkup(createElement(OneKeysTab, { initialScope: scope, inventory, request, reload: request }));

test("ONE number round-trips through the account, device and target searches", () => {
  assert.equal(formatOneNumber(alice.oneNumber), "ONE 123 456 789");
  for (const query of [formatOneNumber(alice.oneNumber), "  one123456789 ", "ＯＮＥ　１２３４５６７８９", "123 456\n789", "ONE 123", "123456789"]) {
    assert.equal(matchesAccount(alice, query), true);
    assert.equal(matchesAccount(bob, query), false);
  }
  assert.equal(matchesAccount({ ...bob, username: alice.oneNumber }, alice.oneNumber, alice.oneNumber), false);
  assert.equal(matchesAccount(undefined, alice.oneNumber, alice.oneNumber), false);
  assert.equal(matchesAccount(alice, "小林"), true);
  assert.equal(matchesAccount(alice, "ALI"), true);
  assert.equal(matchesAccount(alice, "one-0001", "ONE-0001"), true);
  for (const invalid of ["123", "1111111123", "012345678", "abc", undefined]) assert.equal(formatOneNumber(invalid), "");
});

test("inventory counts and filters join by user and workspace, never name or display number", () => {
  assert.equal(inventory.counts.get(accountScope(alice)), 3);
  assert.equal(inventory.counts.get(accountScope(bob)), 1);
  assert.equal(inventory.rows[3].owner, undefined);
  assert.equal(inventory.rows[4].owner, bob);
  assert.deepEqual(inventory.rows.filter(({ owner, device }) => matchesAccount(owner, "ONE 123 456 789", device.serialNumber)).map(row => row.device.id), ["dev1", "dev2", "dev3"]);
  assert.notEqual(accountScope(alice), accountScope(alice, "company"));
});

test("download requires the confirmed account, space, serial and exactly the issued credential", () => {
  assert.equal(matchesIssuedKey(alice, key.serialNumber, key, key.id), true);
  assert.equal(matchesIssuedKey(bob, key.serialNumber, key, key.id), false);
  assert.equal(matchesIssuedKey(alice, key.serialNumber, { ...key, workspaceId: "company" }, key.id), false);
  assert.equal(matchesIssuedKey(alice, "different", key, key.id), false);
  assert.equal(matchesIssuedKey(alice, key.serialNumber, key, "another"), false);
  assert.equal(matchesIssuedKey(alice, key.serialNumber, { ...key, status: "revoked" }, key.id), false);
});

test("no default provisioning target, no revoke on unknown owner, no fallback if scope changes", () => {
  const all = renderKeys();
  assert.match(all, /绑定用户：请选择/);
  assert.match(all, /disabled="">生成并下载凭证/);
  assert.match(all, /账号与空间待核对/);
  assert.equal((all.match(/>挂失<\/button>/g) ?? []).length, 3);
  const scoped = renderKeys(accountScope(alice));
  for (const expected of ["ONE-0001", "ONE-0002", "OLD", "已挂失", "ONE 123 456 789"]) assert.ok(scoped.includes(expected));
  assert.doesNotMatch(scoped, /OTHER|ANOTHER|ONE 987/);
  assert.equal((scoped.match(/>挂失<\/button>/g) ?? []).length, 2);
  const stale = renderKeys(accountScope(alice, "stale"));
  assert.match(stale, /账号或空间已变更/);
  assert.doesNotMatch(stale, /ONE-0001|>挂失<\/button>/);
  assert.match(stale, /disabled="">生成并下载凭证/);
});

test("personal settings load only on demand and require confirmed personal Key access for devices", () => {
  const access = { kind: "personal", workspaceId: "personal", personalKeySession: true };
  const render = (user: Parameters<typeof AccountKeys>[0]["user"]) => renderToStaticMarkup(createElement(AccountKeys, { user, request }));
  const html = render({ ...alice, access });
  assert.match(html, /ONE 123 456 789/);
  assert.match(html, /复制 ONE 号/);
  assert.match(html, /我的 ONE 号 · 唯一且不变/);
  assert.match(html, /我的 ONE Key/);
  assert.doesNotMatch(html, /<dialog|正在查询/);
  assert.doesNotMatch(render(alice), /我的 ONE Key/);
  assert.doesNotMatch(render({ ...alice, access: { ...access, personalKeySession: false } }), /我的 ONE Key/);
  assert.equal(render({ ...alice, access: { ...access, kind: "company" } }), "");
  assert.equal(render({ ...alice, oneNumber: undefined, access }), "");
  assert.equal(render({ ...alice, access: { ...access, workspaceId: "another" } }), "");
  assert.doesNotMatch(render({ ...alice, access, enabled: false }), /我的 ONE Key/);
});

test("personal device list folds serials behind read-only disclosure, including archived devices", () => {
  const sample = { ...key, current: true, privateKeyRaw: "NEVER_RENDER", installationId: "NEVER_RENDER" };
  const html = renderToStaticMarkup(createElement(PersonalKeyList, { devices: [sample, { ...sample, id: "dev2", current: false, status: "revoked", serialNumber: "OLD" }] }));
  assert.match(html, /当前设备/);
  assert.match(html, /ONE-0001/);
  assert.match(html, /OLD/);
  assert.match(html, /已挂失/);
  assert.doesNotMatch(html, /NEVER_RENDER|dev1|alice|<details[^>]* open/);
  assert.equal((html.match(/<summary>查看设备编号<\/summary>/g) ?? []).length, 2);
  assert.equal((html.match(/<button/g) ?? []).length, 2);
  assert.equal((html.match(/aria-label="复制设备编号"/g) ?? []).length, 2);
  assert.doesNotMatch(html.replace(/<details\b.*?<\/details>/g, ""), /ONE-0001|OLD|<button/);
});

test("WeChat linking accepts the original admin or user Key only in the owner's personal workspace", () => {
  const access = { kind: "personal", workspaceId: alice.defaultWorkspaceId, personalKeySession: true };
  const render = (user: Parameters<typeof WechatBinding>[0]["user"]) =>
    renderToStaticMarkup(createElement(WechatBinding, { user, request }));
  for (const role of ["admin", "user"]) {
    const user = { ...alice, role, access };
    const html = render(user);
    assert.match(html, /绑定微信<\/button>/);
    assert.match(html, /当前 ONE 号/);
    assert.equal(html.includes("原管理员 Key"), role === "admin");
    const linked = render({ ...user, access: { ...access, wechatLinked: true } });
    assert.match(linked, /微信已绑定/);
    assert.doesNotMatch(linked, /<button/);
    assert.equal(linked.includes("原管理员 Key"), role === "admin");
    assert.equal(render({ ...user, access: undefined }), "");
    assert.equal(render({ ...user, enabled: false }), "");
    assert.equal(render({ ...user, access: { ...access, personalKeySession: false } }), "");
    assert.equal(render({ ...user, access: { ...access, kind: "company" } }), "");
    assert.equal(render({ ...user, access: { ...access, workspaceId: "other" } }), "");
  }
  assert.equal(render({ ...alice, access }), "");
});

test("only the admin view distinguishes personal-only Keys, without inferring scope from serial numbers", () => {
  const original = { ...key, current: true };
  const devices = [original, { ...original, id: "dev2", serialNumber: "SECOND", current: false, accessScope: "personal" as const }];
  const render = (showScope: boolean) => renderToStaticMarkup(createElement(PersonalKeyList, { devices, showScope }));
  assert.doesNotMatch(render(false), /仅限个人空间/);
  const html = render(true);
  assert.equal(html.match(/仅限个人空间/g)?.length, 1);
  assert.ok(html.indexOf("仅限个人空间") > html.indexOf("SECOND"));
});
