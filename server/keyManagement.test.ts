import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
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

async function directoryServer(t:TestContext,db:Database){
  const app=express();
  app.use(express.json());
  installKeyManagement(app,[(req,_res,next)=>{
    req.user=db.users[0];req.workspaceId=req.get("x-workspace")||"home";req.oneKeyDeviceId=req.get("x-device")||"dev_1";
    req.oneKeyAdminRevision=db.oneKeyDevices.find(d=>d.id===req.oneKeyDeviceId)?.adminRevision;
    next();
  }],{read:async()=>db,mutate:async f=>f(db)});
  const server=app.listen(0,"127.0.0.1");
  t.after(()=>server.close());
  await once(server,"listening");
  const addr=server.address();assert.ok(addr&&typeof addr!=="string");
  return (path="",method="GET",headers={},body?:unknown)=>fetch("http://127.0.0.1:"+addr.port+"/api/admin/"+(path||"one-keys"),
    {method,headers,body:JSON.stringify(body)});
}

test("directory and revocation require a live unrestricted admin in their own workspace; stale personal forms cannot issue Keys",async t=>{
  const db=fixture(),request=await directoryServer(t,db);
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

async function grantFixture(t:TestContext){
  const db=fixture(), [primary,,,target]=db.oneKeyDevices;
  const at="2026-12-27T10:00:00.000Z";
  db.users[0].wechatBinding={workspaceId:"home",subjectHash:"a".repeat(64),linkedAt:at};
  target.volumeUUID="BBBDFF76-1CD9-495F-A215-14A8B80DF8C8";
  target.trustedInstallations=["b".repeat(64)];
  target.publicKey="factory-public-key";
  Object.assign(db.factoryBook!.entries[0],{
    userId:primary.userId,workspaceId:primary.workspaceId,deviceId:primary.id,
    volumeUUID:target.volumeUUID,profile:"the-one-v1",hardwareHash:"c".repeat(64),readyAt:at
  });
  const sibling={...target,id:"dev_5",serialNumber:"ONE-USB-F261227-0002",publicKey:"other-public-key",
    volumeUUID:"D7B65829-C80D-4C4B-948B-DCCF152A301C"};
  db.oneKeyDevices.push(sibling);
  db.factoryBook!.entries.push({...db.factoryBook!.entries[0],serial:sibling.serialNumber,
    volumeUUID:sibling.volumeUUID,hardwareHash:"d".repeat(64)});
  const request=await directoryServer(t,db);
  const initial={issuerId:primary.id,revision:0,serialNumber:target.serialNumber,enable:true};
  const change=(fields:Record<string,unknown>={},current=primary.id,id=target.id)=>
    request("one-keys/"+id+"/admin-access","POST",{"x-device":current,"Content-Type":"application/json"},{...initial,...fields});
  const directory=async(current=primary.id)=>{
    const res=await request("","GET",{"x-device":current});
    assert.equal(res.status,200);
    return (await res.json()).devices as ReturnType<typeof keyDirectory>;
  };
  return {db,primary,target,sibling,request,change,directory};
}

test("primary Key can grant and remove admin access to just one verified personal Key without changing its binding",async t=>{
  const {db,primary,target,sibling,request,change,directory}=await grantFixture(t);
  const credentials=()=>{
    const scope={deviceId:target.id,createdAt:"2026-12-27",expiresAt:"2099-12-27"};
    const code={...scope,id:"code-"+db.oneTimeLoginCodes.length,userId:"owner",workspaceId:"home",tokenHash:"secret"};
    const challenge={...scope,id:"challenge-"+db.deviceChallenges.length,nonce:"secret",attempts:0};
    db.oneTimeLoginCodes.push(code);
    db.deviceChallenges.push(challenge);
    return ()=>{assert.ok(db.oneTimeLoginCodes.at(-1)?.usedAt);assert.ok(db.deviceChallenges.at(-1)?.usedAt);};
  };
  const before=structuredClone(db);
  const keys=await directory();
  assert.equal(keys.find(d=>d.id===primary.id)?.adminAccess,"primary");
  assert.deepEqual(keys.filter(d=>d.adminChange).map(d=>d.id).sort(),[target.id,sibling.id]);
  assert.deepEqual(keys.find(d=>d.id===target.id)?.adminChange,{issuerId:primary.id,revision:0});
  const invalidated=credentials();
  const granted=await change();
  assert.equal(granted.status,200);
  assert.deepEqual(await granted.json(),{device:{id:target.id,adminAccess:"granted",revision:1}});
  invalidated();
  const next=await directory();
  const row=next.find(d=>d.id===target.id);
  assert.equal(row?.adminAccess,"granted");
  assert.equal(next.find(d=>d.id===sibling.id)?.adminAccess,undefined);
  assert.deepEqual(row?.adminChange,{issuerId:primary.id,revision:1});
  assert.doesNotMatch(JSON.stringify(next),/adminGrant|subjectHash|publicKey|volumeUUID|trustedInstallations|hardwareHash/);
  assert.equal(target.accessScope,"personal");
  assert.equal(db.auditLogs.length,1);
  const afterGrant=structuredClone(db);
  assert.equal((await change()).status,409);
  assert.equal((await change({enable:false})).status,409);
  assert.ok((await directory(target.id)).every(d=>!d.adminChange));
  assert.equal((await change({enable:false,revision:1},target.id)).status,403);
  assert.equal((await change({issuerId:target.id,serialNumber:sibling.serialNumber},target.id,sibling.id)).status,403);
  assert.equal((await request("one-keys/"+primary.id+"/revoke","POST",{"x-device":target.id})).status,403);
  assert.deepEqual(db,afterGrant);

  const invalidatedAgain=credentials();
  const removed=await change({enable:false,revision:1});
  assert.equal(removed.status,200);
  assert.deepEqual(await removed.json(),{device:{id:target.id,adminAccess:null,revision:2}});
  invalidatedAgain();
  assert.equal((await change()).status,409);
  assert.equal((await request("","GET",{"x-device":target.id})).status,403);
  assert.equal((await directory()).find(d=>d.id===target.id)?.adminAccess,undefined);
  assert.equal(db.auditLogs.length,2);
  assert.deepEqual(db.auditLogs.map(log=>log.action),["admin.one_key.admin_granted","admin.one_key.admin_removed"]);
  assert.deepEqual(db.auditLogs.map(log=>log.details),[1,2].map(revision=>({issuer:{kind:"primary",id:primary.id},revision})));
  for(const log of db.auditLogs){
    assert.equal(log.actorUserId,primary.userId);
    assert.equal(log.workspaceId,primary.workspaceId);
    assert.equal(log.targetId,target.id);
  }
  assert.equal(db.oneTimeLoginCodes[0].usedAt,undefined);
  assert.equal(target.status,"active");
  assert.equal(target.accessScope,"personal");
  assert.deepEqual(db.users,before.users);
  assert.deepEqual(db.factoryBook,before.factoryBook);
  const others=(state:Database)=>state.oneKeyDevices.filter(d=>d.id!==target.id);
  assert.deepEqual(others(db),others(before));
});

test("admin grants reject stale, forged, self, other owner and cross-workspace requests without issuing privileges",async t=>{
  const {db,primary,target,change}=await grantFixture(t);
  const before=structuredClone(db);
  assert.equal((await change({issuerId:target.id})).status,403);
  assert.equal((await change({issuer:{kind:"operator"}},target.id)).status,403);
  assert.equal((await change({serialNumber:primary.serialNumber})).status,409);
  assert.equal((await change({revision:1})).status,409);
  for(const fields of [{enable:"true"},{revision:"0"},{enable:null}]){
    assert.equal((await change(fields)).status,400);
  }
  for(const d of db.oneKeyDevices.slice(0,3)){
    assert.ok([403,409].includes((await change({serialNumber:d.serialNumber},primary.id,d.id)).status));
  }
  assert.deepEqual(db,before);
  const invalid:Array<(state:Database)=>void>=[
    s=>{s.oneKeyDevices[3].userId="customer";},s=>{s.oneKeyDevices[3].workspaceId="other";},
    s=>{s.oneKeyDevices[3].status="revoked";},s=>{s.oneKeyDevices[3].trustedInstallations=[];},
    s=>{s.oneKeyDevices[3].returnedToStockAt="2026-12-28";},s=>{s.users[0].defaultWorkspaceId="other";},
    s=>{delete s.oneKeyDevices[3].volumeUUID;},s=>{s.oneKeyDevices[0].status="revoked";},
    s=>{s.users[0].enabled=false;},s=>{s.users[0].role="user";},
    s=>{s.users[0].wechatBinding!.workspaceId="other";},s=>{delete s.users[0].wechatBinding;},
    s=>{s.workspaces[0].kind="company";},s=>{s.workspaces[0].status="suspended";},
    s=>{s.workspaceMembers[0].status="disabled";},s=>{s.workspaceMembers[0].role="member";}
  ];
  for(const invalidate of invalid){
    Object.assign(db,structuredClone(before));
    invalidate(db);
    const invalidState=structuredClone(db);
    const denied=await change();
    assert.ok([403,409].includes(denied.status),String(invalidate));
    assert.deepEqual(db,invalidState);
  }
});
