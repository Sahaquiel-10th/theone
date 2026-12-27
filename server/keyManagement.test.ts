import assert from "node:assert/strict";
import test from "node:test";
import { once } from "node:events";
import express from "express";
import type { Database, OneKeyDevice } from "./types.js";
import { installKeyManagement, keyDirectory } from "./keyManagement.js";

function fixture(){
  const legacy: OneKeyDevice={id:"dev_1",serialNumber:"ONE-USB-1223-B",userId:"owner",workspaceId:"home",
    status:"active",createdAt:"2026-09-12",publicKey:"not-returned"};
  return {
    users:[{id:"owner",username:"admin",defaultWorkspaceId:"home",role:"admin",enabled:true},
      {id:"customer",username:"user",defaultWorkspaceId:"other",role:"user",enabled:true}],
    workspaces:[{id:"home",status:"active"},{id:"other",status:"active"}],
    workspaceMembers:[{userId:"owner",workspaceId:"home",role:"owner"},{userId:"customer",workspaceId:"other",role:"owner"}],
    oneKeyDevices:[legacy,{...legacy,id:"dev_2",serialNumber:"another",userId:"customer",workspaceId:"other"},
      {...legacy,id:"dev_3",serialNumber:"ONE-USB-0001",accessScope:"personal"},
      {...legacy,id:"dev_4",serialNumber:"ONE-USB-F261227-0001",accessScope:"personal",volumeUUID:"private",trustedInstallations:["hidden"]}],
    factoryBook:{revision:1,entries:[{serial:"ONE-USB-F261227-0001",digest:"private"}]},
    auditLogs:[],deviceChallenges:[],oneTimeLoginCodes:[{deviceId:"dev_2"}]
  } as unknown as Database;
}

test("legacy aliases are stable across list order, nickname, revocation and reload; activation credentials stay private",()=>{
  const db=fixture(),before=structuredClone(db);
  const keys=keyDirectory(db,"dev_1");
  assert.deepEqual(db,before);
  assert.equal(new Set(keys.map(k=>k.managementNumber)).size,4);
  assert.equal(keys[0].serialNumber,"ONE-USB-1223-B");
  assert.match(keys[0].managementNumber,/^ONE-USB-L[A-F\d]{16}$/);
  assert.deepEqual(keys.map(k=>k.source),["legacy","legacy","scan","factory"]);
  assert.ok(keys.slice(2).every(k=>k.managementNumber===k.serialNumber));
  assert.doesNotMatch(JSON.stringify(keys),/publicKey|private|trustedInstallations|volumeUUID|digest|not-returned/);
  db.oneKeyDevices[0].status="revoked";
  db.oneKeyDevices.reverse();
  db.users[0].username="new";
  const after=keyDirectory(structuredClone(db),"dev_2");
  for(const k of keys) assert.equal(after.find(d=>d.id===k.id)?.managementNumber,k.managementNumber);
});

test("directory clears only returned personal bindings and preserves serial history",()=>{
  const db=fixture();
  const [admin,legacy,personal,returned]=db.oneKeyDevices;
  const at="2026-12-27T10:00:00.000Z";
  legacy.status="revoked";
  legacy.returnedToStockAt=at; // A stray timestamp cannot hide an unrestricted Key.
  personal.returnedToStockAt=at; // Or a live one.
  returned.status="revoked";
  assert.deepEqual(keyDirectory(db,admin.id).map(k=>k.id),[admin.id,legacy.id,personal.id,returned.id]);
  returned.returnedToStockAt=at;
  const before=structuredClone(db);
  assert.deepEqual(keyDirectory(db,admin.id).map(k=>k.id),[admin.id,legacy.id,personal.id]);
  assert.deepEqual(db,before);
});

test("directory and revocation require a live unrestricted admin in their own workspace; stale personal forms cannot issue Keys",async t=>{
  const db=fixture(),user=db.users[0];
  const app=express();
  installKeyManagement(app,[(req,_res,next)=>{
    req.user=user;req.workspaceId=req.get("x-workspace")||"home";req.oneKeyDeviceId=req.get("x-device")||"dev_1";next();
  }],{read:async()=>db,mutate:async f=>f(db)});
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await once(server,"listening");
  const addr=server.address();assert.ok(addr&&typeof addr!=="string");
  const request=(path="",method="GET",headers={})=>fetch("http://127.0.0.1:"+addr.port+"/api/admin/"+(path||"one-keys"),{method,headers});
  const res=await request();
  assert.equal(res.status,200);
  assert.match(res.headers.get("cache-control")!,/no-store/);
  assert.equal((await res.json()).devices.filter((k:any)=>k.isCurrent).length,1);
  for(const headers of [{"x-workspace":"other"},{"x-device":"dev_3"},{"x-device":"dev_2"},{"x-device":"unknown"}]){
    assert.equal((await request("","GET",headers)).status,403);
    assert.equal((await request("one-keys/dev_2/revoke","POST",headers)).status,403);
  }
  for(const path of ["users","one-keys"])assert.equal((await request(path,"POST")).status,410);
  assert.equal((await request("one-keys/dev_1/revoke","POST")).status,409);
  assert.deepEqual(db,fixture());
  for(let i=0;i<2;i++)assert.equal((await request("one-keys/dev_2/revoke","POST")).status,200);
  assert.equal(db.auditLogs.length,1);
  assert.equal(db.auditLogs[0].workspaceId,"other");
  assert.equal(db.oneKeyDevices[1].status,"revoked");
  assert.ok(db.oneTimeLoginCodes[0].usedAt);
  assert.equal(db.oneKeyDevices[0].status,"active");
  db.workspaceMembers[0].status="disabled";
  assert.equal((await request()).status,403);
});
