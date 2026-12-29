import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { adminChangeTarget, applyAdminChange, deviceRows, OneKeysTab } from "./AdminKeys";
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

const issuer: AdminKey = { ...device, id: "primary", serialNumber: "ORIGINAL", isCurrent: true, adminAccess: "primary" };
const eligible: AdminKey = { ...device, isCurrent: false, source: "factory", adminChange: { issuerId: issuer.id, revision: 2 } };
const targetFor = (fields: Partial<AdminKey> = {}, current: AdminKey = issuer) =>
  adminChangeTarget(deviceRows(keyInventory(users, [{ ...eligible, ...fields }]), [])[0], current);

test("admin actions need an explicit permission for the same primary Key, account, workspace and active scan", () => {
  assert.equal(targetFor()?.label, "设为超管 Key");
  assert.equal(targetFor({ source: "scan", adminAccess: "granted" })?.label, "撤销超管权限");
  for (const fields of [
    { adminChange: undefined }, { adminChange: { issuerId: "other", revision: 2 } },
    { adminChange: { issuerId: issuer.id, revision: -1 } }, { adminChange: { issuerId: issuer.id, revision: 1.2 } },
    { id: issuer.id }, { source: "legacy" }, { source: undefined }, { status: "revoked" }, { adminAccess: "primary" },
    { isCurrent: true }, { isCurrent: undefined }, { userId: second.id, workspaceId: second.defaultWorkspaceId },
    { userId: second.id }, { workspaceId: "other" }
  ] satisfies Partial<AdminKey>[]) assert.equal(targetFor(fields), undefined);
  for (const fields of [
    { adminAccess: "granted" }, { adminAccess: undefined }, { isCurrent: false }, { status: "revoked" },
    { userId: second.id }, { workspaceId: second.defaultWorkspaceId }
  ] satisfies Partial<AdminKey>[]) assert.equal(targetFor({}, { ...issuer, ...fields }), undefined);
});

test("grant and withdrawal confirm and submit only the exact binding, and require matching receipts", async () => {
  for (const enable of [true, false]) {
    const target = targetFor({ adminAccess: enable ? undefined : "granted", managementNumber: "ALIAS" })!;
    assert.ok(target.confirmation.message.includes(serial));
    assert.ok(target.confirmation.details.includes(adminOwnerLabel(first)));
    assert.match(target.confirmation.details.join(""), enable ? /重新登录.*管理 ONE 平台/ : /不会挂失.*个人空间/);
    const receipt = { id: eligible.id, adminAccess: enable ? "granted" : null, revision: 3 };
    const result = await applyAdminChange(target, async <T>(path: string, options?: RequestInit) => {
      assert.equal(path, "/api/admin/one-keys/d1/admin-access");
      assert.equal(options?.method, "POST");
      assert.deepEqual(JSON.parse(String(options?.body)), { issuerId: issuer.id, revision: 2, enable, serialNumber: serial });
      return { device: receipt } as T;
    }, new AbortController().signal);
    assert.match(result, enable ? /已获超管权限/ : /权限已撤销/);
    for (const fields of [{ id: "another" }, { revision: 2 }, { adminAccess: enable ? null : "granted" }]) {
      await assert.rejects(applyAdminChange(target, async <T>() => ({ device: { ...receipt, ...fields } } as T), new AbortController().signal));
    }
  }
});

test("collapsed rows never offer admin changes and a granted session cannot report other admin Keys lost", () => {
  const request = async () => { throw new Error("render must be read-only"); };
  for (const primary of [true, false]) {
    const rows: AdminKey[] = [
      { ...issuer, isCurrent: primary }, { ...eligible, isCurrent: !primary, adminAccess: "granted" },
      { ...eligible, id: "peer", serialNumber: "PEER", adminAccess: "granted" },
      { ...eligible, id: "ordinary", serialNumber: "ORDINARY" }
    ];
    const html = renderToStaticMarkup(createElement(OneKeysTab, { initialScope: "", inventory: keyInventory(users, rows), request, reload: request }));
    assert.match(html, /原超管 Key/);
    assert.match(html, /已授权超管 Key/);
    assert.doesNotMatch(html, /设为超管 Key|撤销超管权限|挂失 ORIGINAL/);
    assert.equal(html.includes("挂失 PEER"), primary);
    assert.ok(html.includes("挂失 ORDINARY"));
  }
});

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
