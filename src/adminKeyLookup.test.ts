import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { OneKeysTab } from "./AdminKeys";
import { accountScope, adminOwnerLabel, keyInventory, type AdminKey } from "./oneNumber";

const first = { id: "first", username: "one_abc", defaultWorkspaceId: "a", enabled: true,
  oneNumber: "123456789", profile: { displayName: "小林" } };
const second = { ...first, id: "second", username: "one_xyz", defaultWorkspaceId: "b", oneNumber: "987654321" };
const serial = "ONE-USB-261227-0002";
const device: AdminKey = { id: "d1", username: "stale", userId: first.id, workspaceId: "a",
  serialNumber: serial, status: "active", createdAt: "2026-12-27T09:00:00Z" };
const devices: AdminKey[] = [device,
  { ...device, id: "d2", serialNumber: "ANOTHER" },
  { ...device, id: "d3", serialNumber: "ARCHIVED", status: "revoked" },
  { ...device, id: "d4", serialNumber: "PREVIOUS", workspaceId: "prior" },
  { ...device, id: "d5", serialNumber: first.oneNumber, userId: second.id, workspaceId: "b" }
];
const users = [first, second];
const inventory = keyInventory(users, devices);

test("support can disambiguate duplicate nicknames by login, ONE number and exact Key", () => {
  assert.deepEqual(users.filter(inventory.search("小林").matchesUser), users);
  assert.deepEqual(users.filter(inventory.search("ONE_XYZ").matchesUser), [second]);
  assert.deepEqual(users.filter(inventory.search("261227-00").matchesUser), [first]);
  for (const value of ["ONE 123 456 789", "123456789", "ＯＮＥ　１２３４５６７８９"]) {
    const lookup = inventory.search(value);
    assert.equal(lookup.exact, undefined);
    assert.deepEqual(users.filter(lookup.matchesUser), [first]);
    assert.deepEqual(inventory.rows.filter(lookup.matchesKey).map(row => row.device.id), ["d1", "d2", "d3"]);
  }
  const label = adminOwnerLabel(first);
  for (const text of ["昵称 小林", "登录名 one_abc", "ONE 123 456 789"]) assert.ok(label.includes(text));
});

test("a serial outranks a copied nickname and never resolves a previous workspace to its current account", () => {
  const names = [first, { ...second, profile: { displayName: serial } }];
  const keys = keyInventory(names, devices);
  const lookup = keys.search("  one-usb-261227-0002 ");
  assert.deepEqual(names.filter(lookup.matchesUser), [first]);
  assert.deepEqual(keys.rows.filter(lookup.matchesKey).map(row => row.device.id), ["d1"]);
  assert.equal(lookup.exact?.device.id, "d1");
  assert.deepEqual(names.filter(keys.search("PREVIOUS").matchesUser), []);
  assert.deepEqual(names.filter(keys.search("PREV").matchesUser), []);
});

test("opening a device from accounts isolates that Key and never auto-assigns a provisioning target", () => {
  const request = async () => { throw new Error("render must be read-only"); };
  const render = (initialDeviceId: string) => renderToStaticMarkup(createElement(OneKeysTab, {
    inventory, initialScope: accountScope(first), initialDeviceId, request, reload: request
  }));
  const html = render("d1");
  for (const text of [serial, adminOwnerLabel(first), "该账号全部 Key", "绑定于"]) assert.ok(html.includes(text));
  assert.equal(html.match(/>挂失<\/button>/g)?.length, 1);
  assert.doesNotMatch(html, /初始化|生成并下载凭证|绑定用户/);
  assert.doesNotMatch(html, /ANOTHER|ARCHIVED|PREVIOUS|stale|one_xyz/);
  assert.match(render("d3"), /ARCHIVED/);
  for (const id of ["d3", "d4", "d5", "unknown"]) {
    assert.doesNotMatch(render(id), /ANOTHER|PREVIOUS|>挂失<\/button>/);
  }
});

test("stable management number and legacy serial resolve the same device, never an alias from another account", () => {
  const managementNumber = "ONE-USB-L1122334455667788";
  const users = [first, { ...second, profile: { displayName: managementNumber } }];
  const keys = keyInventory(users, [{ ...device, managementNumber, source: "legacy", isCurrent: true }, devices[4]]);
  for (const query of [managementNumber.toLowerCase(), serial, "L1122334455667788"]) {
    const lookup = keys.search(query);
    assert.equal(lookup.matchesKey(keys.rows[0]), true);
    if (query.startsWith("L")) continue;
    assert.deepEqual(users.filter(lookup.matchesUser), [first]);
    assert.equal(lookup.exact?.device.id, device.id);
  }
  const request = async () => { throw new Error("render must be read-only"); };
  const html = renderToStaticMarkup(createElement(OneKeysTab, {
    inventory: keys, initialScope: accountScope(first), request, reload: request
  }));
  for (const text of [managementNumber, "原号 " + serial, "历史设备", "换另一把管理员 Key"]) assert.ok(html.includes(text));
  assert.doesNotMatch(html, />挂失<\/button>/);
});
