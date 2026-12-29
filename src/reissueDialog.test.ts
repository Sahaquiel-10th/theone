import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { deviceRows, matchDevices, reissueTarget } from "./AdminKeys";
import { FactoryRecord, type MadeKey } from "./FactoryAdmin";
import { ApiError } from "./oneApi";
import { keyInventory, type AdminKey } from "./oneNumber";
import { ReissueDialog, reissueFeedback, validReissue } from "./ReissueDialog";

const admin = { id: "owner", username: "one_owner", enabled: true, defaultWorkspaceId: "personal", oneNumber: "123456789" };
const serial = "ONE-USB-F261227-0001", createdAt = "2026-12-27T08:00:00Z";
const device: AdminKey = { id: "k1", serialNumber: serial, createdAt, status: "active", isCurrent: false,
  userId: admin.id, username: admin.username, workspaceId: admin.defaultWorkspaceId, source: "factory" };
const entry: MadeKey = { serial, createdAt, status: "active", readyAt: createdAt, hardwareRecorded: true, canReissue: true };
function check(made: Partial<MadeKey> = {}, key: Partial<AdminKey> = {}) {
  const rows = deviceRows(keyInventory([admin], [{ ...device, ...key }]), [{ ...entry, ...made }]);
  return rows.map(reissueTarget).filter(Boolean);
}

test("reissue eligibility needs one server-authorized, verified, noncurrent factory binding in the exact owner workspace", () => {
  assert.deepEqual(check(), [{ serial, owner: "登录名 one_owner · ONE 123 456 789", stage: undefined, expectedRevision: 0 }]);
  const ineligible: Partial<MadeKey>[] = [
    { serial: "ANOTHER" }, { status: "ready" }, { status: "reserved" }, { status: "revoked" },
    { canReissue: undefined }, { canReissue: false }, { hardwareRecorded: false }, { readyAt: undefined },
    { reissueStatus: "pending" }, { reissueStatus: "replaced" }, { replacedBy: "ANOTHER" }, { replaces: "OLD" }
  ];
  for (const fields of ineligible) assert.deepEqual(check(fields), []);
  const other: Partial<AdminKey>[] = [
    { isCurrent: true }, { isCurrent: undefined }, { workspaceId: "other" }, { userId: "another" },
    { source: "legacy" }, { source: "scan" }, { status: "revoked" }, { adminAccess: "primary" }, { adminAccess: "granted" }
  ];
  for (const key of other) assert.deepEqual(check({}, key), []);
});

test("only a pending or reserved original may regenerate against its latest revision, never an ordinary revoked or replaced Key", () => {
  const revoked = { status: "revoked" as const };
  for (const stage of ["pending", "reserved"] as const) {
    const made = { ...revoked, reissueStatus: stage, reissueRevision: 3, replacedBy: stage === "reserved" ? "NEW" : undefined };
    assert.equal(check(made, revoked)[0]?.expectedRevision, 3);
    assert.equal(check(made, revoked)[0]?.stage, stage);
    assert.deepEqual(check({ ...made, canReissue: false }, revoked), []);
    assert.deepEqual(check(made, { ...revoked, workspaceId: "another" }), []);
  }
  assert.deepEqual(check(revoked, revoked), []);
  assert.deepEqual(check({ ...revoked, reissueStatus: "pending", replacedBy: "NEW" }, revoked), []);
  assert.deepEqual(check({ ...revoked, reissueStatus: "reserved" }, revoked), []);
  assert.deepEqual(check({ ...revoked, reissueStatus: "replaced", replacedBy: "NEW" }, revoked), []);
});

test("released stock replaces the old binding without inheriting its owner, and old serial lookup stays in the same batch", () => {
  const fresh: MadeKey = { ...entry, serial: "ONE-USB-F261228-0005", batchId: "batch1", status: "ready",
    replaces: serial, canReissue: false, gift: "standard-monthly" };
  const second = { ...entry, serial: "ONE-USB-F261228-0006", batchLabel: serial, batchId: "batch2" };
  for (const keys of [[], [device]]) {
    // The old directory response can be in flight when inventory switches to the new serial.
    const inventory = keyInventory([admin], keys);
    const all = deviceRows(inventory, [fresh, second]);
    const batch = deviceRows(inventory, [fresh, second], "batch1");
    assert.equal(all.length, 2);
    assert.equal(batch.length, 1);
    assert.equal(batch[0].bound, undefined);
    assert.equal(batch[0].status, "ready");
    assert.equal(reissueTarget(batch[0]), undefined);
    for (const term of [fresh.serial, serial, " " + serial.toLowerCase(), "261227-0001"]) {
      assert.deepEqual(matchDevices(batch, inventory, term), batch);
    }
    assert.deepEqual(matchDevices(all, inventory, serial), batch);
    assert.deepEqual(matchDevices(batch, inventory, admin.oneNumber), []);
    assert.deepEqual(matchDevices(batch, inventory, admin.username), []);
    assert.deepEqual(matchDevices(deviceRows(inventory, [fresh], "batch2"), inventory, serial), []);
  }
  const details = (row: MadeKey) => renderToStaticMarkup(createElement(FactoryRecord, { row }));
  assert.match(details(fresh), /已按新货入库，待买家扫码激活/);
  assert.match(details(fresh), /返工前编号 ONE-USB-F261227-0001/);
  assert.doesNotMatch(details({ ...fresh, readyAt: undefined, status: "reserved" }), /已按新货入库/);
  const claimed = details({ ...fresh, status: "active", giftAlreadyGranted: true });
  assert.doesNotMatch(claimed, /待买家扫码激活|发放状态待核对/);
  assert.match(claimed, /原账号已领取，不重复赠送/);
});

test("before release, searching the original Key leads to the recoverable reissue", () => {
  const reserved = { ...entry, serial: "ONE-USB-F261228-0005", status: "reserved" as const,
    replaces: serial, readyAt: undefined, canReissue: false };
  const inventory = keyInventory([admin], [{ ...device, status: "revoked" }]);
  const rows = deviceRows(inventory, [reserved, { ...entry, status: "revoked", reissueStatus: "reserved",
    reissueRevision: 2, replacedBy: reserved.serial }]);
  const found = matchDevices(rows, inventory, serial);
  assert.equal(found.length, 1);
  assert.equal(reissueTarget(found[0])?.expectedRevision, 2);
});

test("a reissue confirmation is explicit, starts disabled, and carries no credentials", () => {
  const request = async () => { throw new Error("no automatic write"); };
  const target = check()[0]!;
  const confirm = (stage?: "pending" | "reserved") => renderToStaticMarkup(createElement(ReissueDialog, {
    target: { ...target, stage }, request, close: () => {}
  }));
  const html = confirm();
  for (const text of [serial, "ONE 123 456 789", "立即挂失", "已发会员", "未售测试盘", "只显示一次", "永久失效",
    "复检通过后解除原绑定", "按新货入库", "历史记录", "同一账号不重复获赠"]) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /disabled=""[^>]*>确认挂失并生成/);
  assert.doesNotMatch(html, /factory-secret|复制返工码/);
  assert.match(confirm("pending"), /原返工码将立即失效/);
  assert.match(confirm("reserved"), /继续复检/);
  const record = renderToStaticMarkup(createElement(FactoryRecord, { row: { ...entry, formatted: true, replaces: "ORIGINAL", replacedBy: "NEW" } }));
  for (const text of ["已换新卷标识", "返工前编号 ORIGINAL", "返工后编号 NEW"]) {
    assert.ok(record.includes(text));
  }
});

test("only a matching and unexpired receipt can reveal a single reissue code, never an API error body", () => {
  const code = "ONE-R" + "-123A".repeat(8);
  const receipt = { serial, code, expiresAt: createdAt }, now = Date.parse(createdAt) - 10;
  assert.equal(validReissue(receipt, serial, now), true);
  for (const value of [undefined, { ...receipt, serial: "other" }, { ...receipt, expiresAt: "invalid" },
    { ...receipt, code: code.replace("-R", "") }, { ...receipt, code: "arbitrary" }]) {
    assert.equal(validReissue(value, serial, now), false);
  }
  assert.equal(validReissue(receipt, serial, now + 10), false);
  for (const status of [401, 403, 409, 429, 500]) {
    assert.ok(!reissueFeedback(new ApiError(code, undefined, status)).includes(code));
  }
});
