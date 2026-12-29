import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { operate } from "../deploy/admin-key.js";
import type { OneKeyDevice, AuditLog } from "./types.js";

function fixture() {
  const serial = "ONE-USB-F261227-0042", key = "mock-public-key";
  const fp = createHash("sha256").update(key).digest("hex");
  const target: OneKeyDevice = {
    id:"current", userId:"owner", workspaceId:"home", serialNumber:serial, accessScope:"personal",
    publicKey:key, volumeUUID:"volume", trustedInstallations:["trusted"], status:"active", createdAt:"2026-12-27"
  };
  const primary = {id:"original", userId:"owner", workspaceId:"home", status:"active"};
  const row = {
    target, userId:"owner", workspaceId:"home", ownerId:"owner", ownerRole:"admin", enabled:"true",
    home:"home", linked:"home", spaceId:"home", kind:null, spaceStatus:"active",
    memberId:"owner", memberSpace:"home", memberRole:"owner", memberStatus:null
  };
  const state = {transactions:0, commits:0, rollbacks:0, offlineChecks:0, writes:[] as string[],
    receipts:[] as AuditLog[], failReadback:false, noPrimary:false};
  const conn = {
    async beginTransaction() { state.transactions++; },
    async commit() { state.commits++; },
    async rollback() { state.rollbacks++; },
    async execute(query:string, values:string[]) {
      const sql = query.replace(/\s+/g," ").trim();
      if (sql.startsWith("SELECT")) {
        if (sql.includes("JOIN audit_logs")) {
          const receipt = state.receipts.at(-1);
          assert.deepEqual(values,[serial,receipt?.id]);
          return [state.failReadback ? [] : [structuredClone({target, receipt})]];
        }
        assert.ok(sql.endsWith("FOR UPDATE"));
        if (sql.includes("JOIN users")) {
          assert.deepEqual(values,[serial]);
          assert.doesNotMatch(sql,/password|token|conversation|message|subjectHash/i);
          return [[structuredClone(row)]];
        }
        assert.deepEqual(values,["owner","home"]);
        return [state.noPrimary ? [] : [structuredClone({original:primary})]];
      }
      state.writes.push(sql);
      if (sql.startsWith("UPDATE one_key_devices")) {
        assert.deepEqual(values.slice(-5),[serial,"owner","home","current",String(target.adminRevision ?? 0)]);
        if (sql.includes("JSON_REMOVE")) delete target.adminGrant;
        else target.adminGrant = JSON.parse(values[0]);
        target.adminRevision = Number(values.at(-6));
      } else if (sql.startsWith("INSERT INTO audit_logs")) {
        assert.equal(values[1],"home");
        assert.equal(values[2],null);
        state.receipts.push(JSON.parse(values[3]));
      } else {
        assert.match(sql,/^UPDATE (one_time_login_codes|device_challenges) .*usedAt.*IS NULL$/);
        assert.deepEqual(values.slice(1),["home","current","current"]);
      }
      return [{affectedRows:1}];
    }
  } as unknown as Parameters<typeof operate>[0];
  const run = (mode:string, revision = "0", hash = fp, stopped = () => { state.offlineChecks++; }) =>
    operate(conn, [mode,serial,hash,revision],stopped);
  return {run, row, primary, state, target, serial};
}

test("offline console verifies a single public fingerprint, preserves activation identity, audits changes and never writes on check", async () => {
  const {run,state,target,serial} = fixture(), original = structuredClone(target);
  assert.deepEqual(await run("check"), {mode:"check", serialNumber:serial, revision:0, granted:false});
  assert.equal(state.offlineChecks,0);
  assert.deepEqual(state.writes,[]);
  const granted = await run("grant");
  assert.equal(granted.granted,true);
  assert.equal(state.commits,1);
  assert.equal(state.offlineChecks,2);
  assert.equal(state.writes.length,4);
  assert.deepEqual(target.adminGrant?.issuer,{kind:"operator"});
  assert.equal(state.receipts[0].action,"admin.one_key.admin_granted");
  assert.equal(state.receipts[0].targetId,"current");
  assert.equal((await run("check","1")).granted,true);
  await assert.rejects(run("grant"),/STALE_REVISION/);
  await assert.rejects(run("grant","1"),/POLICY_REJECTED/);
  assert.equal(state.writes.length,4);
  assert.equal((await run("remove","1")).revision,2);
  assert.equal(state.commits,2);
  assert.equal(state.receipts[1].action,"admin.one_key.admin_removed");
  assert.deepEqual(target,{...original, adminRevision:2});
});

test("console refuses mismatched ownership, workspace, operator input, Key, or active service before any write", async () => {
  for (const patch of [{ownerRole:"user"},{linked:"elsewhere"},{home:"second"},{memberSpace:"other"},
    {memberId:"another"},{memberRole:"member"},{spaceStatus:"suspended"},{memberStatus:"disabled"},{kind:"company"}]) {
    const {run,state,row} = fixture();
    Object.assign(row,patch);
    await assert.rejects(run("grant"),/OWNER_MISMATCH/);
    assert.equal(state.rollbacks,1);
    assert.equal(state.writes.length,0);
  }
  const {run,state,primary} = fixture();
  await assert.rejects(run("grant","-1"),/usage/);
  await assert.rejects(run("grant","0",undefined,()=>{throw Error("running");}),/running/);
  assert.equal(state.transactions,0);
  await assert.rejects(run("grant","0","0".repeat(64)),/KEY_MISMATCH/);
  state.noPrimary=true;
  await assert.rejects(run("grant"),/NO_PRIMARY/);
  state.noPrimary=false;
  primary.workspaceId="other";
  await assert.rejects(run("grant"),/NO_PRIMARY/);
  assert.equal(state.commits,0);
  assert.equal(state.writes.length,0);
});

test("offline console rolls back on failed audit readback or service returning during the transaction", async () => {
  for (const failReadback of [true,false]) {
    const {run,state} = fixture();
    state.failReadback=failReadback;
    await assert.rejects(run("grant","0",undefined,()=>{ if (++state.offlineChecks>1) throw Error("started"); }),
      failReadback ? /READBACK_FAILED/ : /started/);
    assert.equal(state.rollbacks,1);
    assert.equal(state.commits,0);
  }
});
