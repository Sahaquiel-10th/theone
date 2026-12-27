import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import express from "express";
import {once} from "node:events";
import {OneFactory,installFactoryRoutes} from "./oneFactory.js";
import {OneKeyService} from "./oneKeyService.js";
import type {Database} from "./types.js";

const secret=()=>crypto.randomBytes(32).toString("base64url");
function fixture() {
  const [admin,other]=["1","2"].map(i=>({userId:"u"+i,workspaceId:"w"+i,deviceId:"d"+i}));
  const users=[admin,other];
  const db={
    users:users.map(a=>({id:a.userId,role:"admin",defaultWorkspaceId:a.workspaceId,enabled:true})),
    workspaces:users.map(a=>({id:a.workspaceId,status:"active"})),
    workspaceMembers:users.map(a=>({...a,status:"active",role:"owner"})),
    deviceChallenges:[],oneTimeLoginCodes:[],oneKeyDevices:users.map(a=>({...a,id:a.deviceId,status:"active",serialNumber:a.deviceId})),auditLogs:[]
  } as unknown as Database;
  const store={read:async()=>db,mutate:async<T>(f:(db:Database)=>T)=>{
    const copy=structuredClone(db),r=f(copy);Object.assign(db,copy);return r;
  }};
  let time=Date.parse("2026-12-26T16:01:00Z");
  const create=()=>new OneFactory(store,()=>time);
  const service=create();
  const data=freshMedia();
  async function pair(a=admin,svc=service) {
    const sessionSecret=secret();
    const id=svc.pair({sessionSecret});
    await svc.approve(id,a);
    return sessionSecret;
  }
  return {db,store,data,admin,other,service,pair,create,tick:(ms:number)=>{time+=ms;}};
}

test("factory reservation and release survive retry, reboot and reauthorization without a second serial",async()=>{
  const {service,db,data,admin,other,pair,create,store}=fixture();
  const key=await pair(), alien=await pair(other);
  const reserve=()=>service.write(key,data,false);
  const results=await Promise.all([reserve(),reserve()]);
  const serial="ONE-USB-F261227-0001";
  assert.deepEqual(results,[{serial,status:"reserved"},{serial,status:"reserved"}]);
  assert.equal(db.factoryBook?.revision,1);
  const release={...data,serial};
  await assert.rejects(service.write(alien,data,false),{code:"CONFLICT"});
  await assert.rejects(service.write(alien,release,true),{code:"CONFLICT"});
  assert.deepEqual(await service.inventory(other),{items:[]});
  await assert.rejects(service.inventory({...other,workspaceId:admin.workspaceId}),{code:"FORBIDDEN"});
  await assert.rejects(service.write(key,{...data,requestId:crypto.randomUUID()},false),{code:"CONFLICT"});
  await assert.rejects(service.write(key,{...release,digest:"a".repeat(64)},true),{code:"CONFLICT"});
  await assert.rejects(service.write(key,{...release,volumeUUID:crypto.randomUUID().toUpperCase()},true),{code:"CONFLICT"});
  const restart=create();
  await assert.rejects(restart.write(key,release,true),{code:"EXPIRED"});
  const newKey=await pair(admin,restart);
  assert.deepEqual(await restart.write(newKey,release,true),{serial,status:"ready"});
  assert.deepEqual(await restart.write(newKey,release,true),{serial,status:"ready"});
  assert.equal(db.factoryBook?.revision,2);
  assert.equal(db.auditLogs.length,1);
  assert.ok(!JSON.stringify(db).includes(key));
  const inventory=await restart.inventory(admin);
  assert.equal(inventory.items[0].status,"ready");
  assert.doesNotMatch(JSON.stringify(inventory),/digest|volumeUUID|sessionHash|userId|deviceId/);
  await assert.rejects(new OneKeyService(store).provision({...admin,serialNumber:serial.toLowerCase()}),/在线制盘/);
  assert.equal(db.referralBook,undefined);
});

test("factory privileges require a live unrestricted admin key, a single correct code, and an unexpired session",async()=>{
  const {service,db,admin,tick,data,pair}=fixture();
  const sessionSecret=secret(), id=service.pair({sessionSecret});
  assert.equal((await service.status({...id,sessionSecret})).status,"pending");
  await assert.rejects(service.write(sessionSecret,data,false),{code:"EXPIRED"});
  await assert.rejects(service.approve({...id,displayCode:"000000"},admin),{code:"CODE"});
  db.oneKeyDevices[0].accessScope="personal";
  await assert.rejects(service.approve(id,admin),{code:"FORBIDDEN"});
  delete db.oneKeyDevices[0].accessScope;
  await service.approve(id,admin);
  await assert.rejects(service.approve(id,admin),{code:"EXPIRED"});
  assert.equal((await service.status({...id,sessionSecret:secret()})).status,"expired");
  assert.equal((await service.status({...id,sessionSecret})).status,"approved");
  const later=service.pair({sessionSecret:secret()});
  tick(300001);
  await assert.rejects(service.approve(later,admin),{code:"EXPIRED"});
  tick(4*3600*1000);
  await assert.rejects(service.write(sessionSecret,data,false),{code:"EXPIRED"});
  const newKey=await pair();
  db.oneKeyDevices[0].status="revoked";
  await assert.rejects(service.write(newKey,data,false),{code:"FORBIDDEN"});
  assert.equal(db.factoryBook,undefined);
});

test("inspection never allocates or releases, and requires the exact unbound reservation and issuing scope",async()=>{
  const {service,db,data,admin,other,pair,create,tick,store}=fixture();
  const key=await pair(), alien=await pair(other);
  const body={...data,serial:"ONE-USB-F261227-0001"};
  await assert.rejects(service.inspection(key,body),{code:"CONFLICT"});
  assert.equal(db.factoryBook,undefined);
  const receipt=await service.write(key,data,false);
  const initial=structuredClone(db);
  store.mutate=async()=>assert.fail("inspection must be read-only");
  assert.deepEqual(await service.inspection(key,body),receipt);
  await assert.rejects(service.inspection(alien,body),{code:"CONFLICT"});
  for(const field of Object.keys(body)){
    const missing:Record<string,unknown>={...body};
    delete missing[field];
    await assert.rejects(service.inspection(key,missing),{code:field==="sourceVolumeUUID"?"CONFLICT":"INVALID"});
    await assert.rejects(service.inspection(key,{...body,[field]:null}),{code:"INVALID"});
  }
  const different=freshMedia();
  for(const invalid of [{sourceVolumeUUID:data.volumeUUID},{serial:"wrong"},{requestId:"xyz"},{version:"1"},
    {digest:"z".repeat(64)},{profile:"other"},{hardwareHash:""},{volumeUUID:""},{workspaceId:admin.workspaceId}])
    await assert.rejects(service.inspection(key,{...body,...invalid}),{code:"INVALID"});
  for(const mismatch of [{requestId:different.requestId},{hardwareHash:different.hardwareHash},{digest:different.digest},
    {serial:"ONE-USB-F261227-0002"},{version:"0.4.38"},{volumeUUID:different.volumeUUID},
    {sourceVolumeUUID:different.sourceVolumeUUID}])
    await assert.rejects(service.inspection(key,{...body,...mismatch}),{code:"CONFLICT"});
  const restart=create();
  await assert.rejects(restart.inspection(key,body),{code:"EXPIRED"});
  assert.deepEqual(await restart.inspection(await pair(admin,restart),body),receipt);
  assert.deepEqual(db,initial);
  for(const bound of [{serialNumber:body.serial.toLowerCase()},{volumeUUID:body.volumeUUID}]){
    db.oneKeyDevices.push({...db.oneKeyDevices[1],id:"bound",status:"revoked",...bound});
    await assert.rejects(service.inspection(key,body),{code:"CONFLICT"});
    db.oneKeyDevices.pop();
  }
  const entry=db.factoryBook!.entries[0];
  db.factoryBook!.entries.push({...entry,...different,profile:entry.profile});
  await assert.rejects(service.inspection(key,body),{code:"CONFLICT"});
  db.factoryBook!.entries.pop();
  delete entry.sourceVolumeUUID; // Receipt from before the format measurement was recorded.
  await assert.rejects(service.inspection(key,body),{code:"CONFLICT"});
  const {sourceVolumeUUID,...oldBody}=body;
  assert.deepEqual(await service.inspection(key,oldBody),receipt);
  db.oneKeyDevices[0].status="revoked";
  await assert.rejects(service.inspection(key,oldBody),{code:"FORBIDDEN"});
  tick(4*3600*1000);
  await assert.rejects(service.inspection(key,oldBody),{code:"EXPIRED"});
});

test("station quota counts unique reservations only. Releasing the last one is still possible",async()=>{
  const {service,pair,db}=fixture();
  const key=await pair();
  const data=freshMedia;
  for(let i=1;i<100;i++)await service.write(key,data(),false);
  const last=data(),{serial}=await service.write(key,last,false);
  await assert.rejects(service.write(key,data(),false),{code:"LIMIT"});
  assert.deepEqual(await service.inspection(key,{...last,serial}),{serial,status:"reserved"});
  assert.equal((await service.write(key,{...last,serial},true)).status,"ready");
  assert.equal(db.factoryBook?.entries.length,100);
});

test("factory HTTP endpoints require interactive admin consent and a separate station secret",async()=>{
  const {service,admin,data}=fixture();
  const app=express();
  app.use(express.json());
  installFactoryRoutes(app,[(req,res,next)=>{
    if(!req.get("x-test-admin")){res.sendStatus(403);return;}
    req.user={id:admin.userId} as any;req.workspaceId=admin.workspaceId;req.oneKeyDeviceId=admin.deviceId;next();
  }],service);
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");
  try{
    const addr=server.address();assert.ok(addr && typeof addr!=="string");
    const post=(path:string,body:object,headers={})=>fetch("http://127.0.0.1:"+addr.port+"/api/factory/"+path,
      {method:"POST",body:JSON.stringify(body),headers:{"content-type":"application/json",...headers}});
    const sessionSecret=secret();
    const id=await (await post("pair",{sessionSecret})).json();
    const request={serial:"ONE-USB-F261227-0001",expectedRevision:0};
    assert.equal((await post("reissue/create",request)).status,403);
    assert.equal((await post("reissue/create",request,{"x-test-admin":"1"})).status,403);
    assert.match(id.displayCode,/^\d{6}$/);
    assert.equal((await post("approve",id)).status,403);
    assert.equal((await post("approve",id,{"x-test-admin":"1"})).status,403);
    assert.equal((await post("approve",id,{"x-test-admin":"1","x-one-factory-confirm":"yes"})).status,200);
    assert.equal((await post("reserve",data)).status,401);
    const auth={Authorization:"Bearer "+sessionSecret};
    const reply=await post("reserve",data,auth);
    assert.match(reply.headers.get("cache-control")!,/no-store/);
    const result=await reply.json();
    assert.equal(result.status,"reserved");
    assert.equal((await post("inventory",{},auth)).status,403);
    const receipt={...data,serial:result.serial};
    assert.equal((await post("inspection",receipt,{"x-test-admin":"1"})).status,401);
    assert.equal((await post("inspection",{...receipt,serial:undefined},auth)).status,400);
    const checked=await post("inspection",receipt,auth);
    assert.equal(checked.status,200);
    assert.match(checked.headers.get("cache-control")!,/no-store/);
    assert.deepEqual(await checked.json(),{status:"reserved",serial:result.serial});
    assert.equal((await (await post("release",{...data,serial:result.serial},auth)).json()).status,"ready");
    const ready=await post("inspection",receipt,auth);
    const unknown=await post("inspection",{...freshMedia(),serial:"ONE-USB-F261227-1234"},auth);
    assert.equal(ready.status,409);
    assert.equal(unknown.status,409);
    assert.deepEqual(await ready.json(),await unknown.json());
  }finally{server.close();}
});

const voucherSpec={label:"合作工厂 · 首批",validDays:30,limit:1};
function freshMedia() {
  return {requestId:crypto.randomUUID(),volumeUUID:crypto.randomUUID().toUpperCase(),version:"0.4.34",
    sourceVolumeUUID:crypto.randomUUID().toUpperCase(),
    digest:crypto.randomBytes(32).toString("hex"),hardwareHash:crypto.randomBytes(32).toString("hex"),profile:"the-one-v1"};
}
test("factory vouchers survive a restart; two stations share one durable quota; retries and verification are free",async()=>{
  const {db,service,create,admin,other,pair}=fixture();
  const {code,item}=await service.createCode(voucherSpec,admin);
  assert.match(code,/^ONE(-[A-F0-9]{4}){8}$/);
  assert.equal(item.remaining,1);
  assert.ok(!JSON.stringify(db).includes(code));
  assert.deepEqual(await service.codes(other),{items:[]});
  const a=secret(),b=secret();
  const session=await service.redeem({code,sessionSecret:a});
  assert.equal(session.remaining,1);
  assert.equal(session.batchId,item.id);
  await service.redeem({code:code.toLowerCase().replaceAll("-"," "),sessionSecret:b});
  assert.equal((await service.status({pairId:session.pairId,sessionSecret:a})).status,"approved");
  const d=freshMedia();
  await assert.rejects(service.write(a,{...d,profile:undefined},false),{code:"INVALID"});
  const [r1,r2]=await Promise.allSettled([service.write(a,d,false),service.write(b,freshMedia(),false)]);
  assert.ok(r1.status==="fulfilled"&&r2.status==="rejected");
  assert.equal(r2.reason.code,"QUOTA");
  const first=r1.value;
  assert.ok("remaining" in first && first.remaining===0 && "batchId" in first && first.batchId===item.id);
  assert.deepEqual(await service.write(b,d,false),first);
  assert.equal(db.factoryBook!.entries.length,1);
  assert.equal(db.factoryBook!.entries[0].gift,"standard-monthly");
  assert.equal(db.factoryBook!.entries[0].batchId,item.id);
  assert.ok(!JSON.stringify(await service.inventory(admin)).includes(d.hardwareHash));
  const next=create(),newToken=secret();
  assert.equal((await next.redeem({code,sessionSecret:newToken})).remaining,0);
  await assert.rejects(next.write(newToken,freshMedia(),false),{code:"QUOTA"});
  await assert.rejects(next.write(newToken,{...d,hardwareHash:undefined},false),{code:"CONFLICT"});
  const release={serial:first.serial,volumeUUID:d.volumeUUID,requestId:d.requestId,digest:d.digest};
  await assert.rejects(next.write(await pair(admin,next),release,true),{code:"CONFLICT"});
  const otherBatch=await next.createCode(voucherSpec,admin),alternate=secret();
  await next.redeem({code:otherBatch.code,sessionSecret:alternate});
  await assert.rejects(next.write(alternate,release,true),{code:"CONFLICT"});
  const snapshot=structuredClone(db), inspect={...d,serial:first.serial};
  assert.deepEqual(await next.inspection(newToken,inspect),{serial:first.serial,status:"reserved"});
  await assert.rejects(next.inspection(alternate,inspect),{code:"CONFLICT"});
  await assert.rejects(next.inspection(await pair(admin,next),inspect),{code:"CONFLICT"});
  assert.deepEqual(db,snapshot);
  assert.equal((await next.write(newToken,release,true)).status,"ready");
  await assert.rejects(next.inspection(newToken,inspect),{code:"CONFLICT"});
  assert.equal((await next.write(newToken,release,true)).status,"ready");
  const listing=await next.codes(admin);
  assert.equal(listing.items[1].used,1);
  assert.equal(listing.items[1].ready,1);
  assert.equal(listing.items[0].used,0);
  assert.equal((await next.inventory(admin)).items[0].batchLabel,item.label);
  assert.doesNotMatch(JSON.stringify(listing),/codeHash|userId|workspaceId|deviceId|sessionHash|hardwareHash/);
  assert.deepEqual(await next.inventory(other),{items:[]});
  assert.ok(!JSON.stringify(db).includes(newToken));
});
test("factory voucher invalidation applies to open stations; no batch access via another admin or a scoped Key",async()=>{
  const {db,service,admin,other,tick}=fixture();
  for(const invalid of [{limit:-1},{limit:2.5},{limit:10001},{validDays:366},{validDays:0},{label:"  "}])
    await assert.rejects(service.createCode({...voucherSpec,...invalid},admin),{code:"INVALID"});
  const {item,code}=await service.createCode(voucherSpec,admin);
  const sessionSecret=secret();
  const {pairId}=await service.redeem({code,sessionSecret});
  await assert.rejects(service.revokeCode({id:item.id},other),{code:"FORBIDDEN"});
  await assert.rejects(service.redeem({code:"F".repeat(31),sessionSecret:secret()}),{code:"VOUCHER"});
  const d=freshMedia();
  const {serial}=await service.write(sessionSecret,d,false);
  const revoked=await service.revokeCode({id:item.id},admin);
  assert.ok(revoked.item.revokedAt);
  assert.deepEqual(await service.revokeCode({id:item.id},admin),revoked);
  await assert.rejects(service.status({pairId,sessionSecret}),{code:"VOUCHER"});
  await assert.rejects(service.inspection(sessionSecret,{...d,serial}),{code:"VOUCHER"});
  await assert.rejects(service.write(sessionSecret,{...d,serial},true),{code:"VOUCHER"});
  await assert.rejects(service.redeem({code,sessionSecret:secret()}),{code:"VOUCHER"});
  assert.equal(db.factoryBook!.entries[0].readyAt,undefined);
  const expired=await service.createCode({...voucherSpec,validDays:1},admin);
  tick(24*3600000);
  await assert.rejects(service.redeem({code:expired.code,sessionSecret:secret()}),{code:"VOUCHER"});
  const live=await service.createCode(voucherSpec,admin);
  const active=secret();
  await service.redeem({code:live.code,sessionSecret:active});
  db.oneKeyDevices[0].accessScope="personal";
  await assert.rejects(service.write(active,freshMedia(),false),{code:"FORBIDDEN"});
  await assert.rejects(service.redeem({code:live.code,sessionSecret:secret()}),{code:"FORBIDDEN"});
  await assert.rejects(service.codes(admin),{code:"FORBIDDEN"});
  await assert.rejects(service.createCode(voucherSpec,admin),{code:"FORBIDDEN"});
});
test("new standard profile records benefits, legacy reservations stay untouched; repeated volume or hardware cannot claim another gift",async()=>{
  const {service,db,pair,admin,data}=fixture();
  const key=await pair();
  const old=await service.write(key,data,false);
  const existing=db.factoryBook!.entries[0];
  delete existing.gift;delete existing.profile;delete existing.sourceVolumeUUID;delete existing.hardwareHash;
  const legacy={...data,hardwareHash:undefined,sourceVolumeUUID:undefined,profile:undefined};
  assert.equal((await service.write(key,legacy,false)).serial,old.serial);
  assert.equal((await service.write(key,{...legacy,serial:old.serial},true)).status,"ready");
  const media=freshMedia();
  await service.write(key,media,false);
  await assert.rejects(service.write(key,{...freshMedia(),volumeUUID:media.volumeUUID},false),{code:"CONFLICT"});
  await assert.rejects(service.write(key,{...freshMedia(),hardwareHash:media.hardwareHash},false),{code:"HARDWARE"});
  assert.equal(db.factoryBook!.entries.length,2);
  const {items}=await service.inventory(admin);
  assert.equal(items[0].hardwareRecorded,true);
  assert.equal(items[0].gift,"standard-monthly");
  assert.equal(items[1].gift,undefined);
});

test("factory preflight detects duplicate physical serial and volume before preparing a blank drive, without spending a slot",async()=>{
  const {service,admin,db}=fixture();
  const {code}=await service.createCode({...voucherSpec,limit:2},admin);
  const sessionSecret=secret();
  const {pairId}=await service.redeem({code,sessionSecret});
  const disk=freshMedia();
  const req={pairId,sessionSecret,preflight:"the-one-v1",sourceVolumeUUID:disk.sourceVolumeUUID,hardwareHash:freshMedia().hardwareHash};
  const before=await service.status({...req,hardwareHash:disk.hardwareHash});
  assert.ok("profile" in before && before.profile==="the-one-v1");
  assert.equal(db.factoryBook!.entries.length,0);
  await service.write(sessionSecret,disk,false);
  await assert.rejects(service.status({...req,hardwareHash:disk.hardwareHash}),{code:"HARDWARE"});
  await assert.rejects(service.status({...req,volumeUUID:disk.volumeUUID}),{code:"CONFLICT"});
  await service.write(sessionSecret,freshMedia(),false);
  await assert.rejects(service.status(req),{code:"QUOTA"});
  assert.equal((await service.status({pairId,sessionSecret})).status,"approved");
});

test("factory supplier HTTP: a code authorizes only production on its batch and cannot enumerate or issue codes",async()=>{
  const {service,admin,db}=fixture();
  const app=express();
  app.use(express.json());
  installFactoryRoutes(app,[(req,res,next)=>{
    if(req.get("x-test-admin")!=="yes"){res.sendStatus(403);return;}
    req.user={id:admin.userId} as any;req.workspaceId=admin.workspaceId;req.oneKeyDeviceId=admin.deviceId;next();
  }],service);
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");
  try{
    const addr=server.address();assert.ok(addr&&typeof addr!=="string");
    const post=(path:string,body:object,headers={})=>fetch("http://127.0.0.1:"+addr.port+"/api/factory/"+path,{
      method:"POST",body:JSON.stringify(body),headers:{"content-type":"application/json",...headers}});
    const who={"x-test-admin":"yes"},adminHeaders={...who,"x-one-factory-confirm":"yes"};
    assert.equal((await post("codes/create",voucherSpec,who)).status,403);
    const create=await post("codes/create",voucherSpec,adminHeaders);
    assert.match(create.headers.get("cache-control")!,/no-store/);
    const {code,item}=await create.json();
    const sessionSecret=secret();
    const granted=await post("redeem",{code,sessionSecret});
    const approval=await granted.json();
    assert.equal(approval.status,"approved");
    const auth={Authorization:"Bearer "+sessionSecret};
    for(const path of ["codes","codes/create","codes/revoke","inventory","approve","reissue/create"])
      assert.equal((await post(path,{id:item.id},auth)).status,403);
    for(const action of ["update","archive","delete","restore"]){
      assert.equal((await post("codes/"+action,{id:item.id},auth)).status,403);
      assert.equal((await post("codes/"+action,{id:item.id},who)).status,403);
    }
    assert.equal((await post("inventory",{batchId:null},who)).status,403);
    const unused=await (await post("codes/create",voucherSpec,adminHeaders)).json();
    const target={id:unused.item.id};
    const update={...target,label:"备用工位",limit:12,extendDays:3,expectedUpdatedAt:unused.item.createdAt};
    const changed=await post("codes/update",update,adminHeaders);
    assert.equal(changed.status,200);
    assert.equal((await changed.json()).item.limit,12);
    assert.equal((await post("codes/update",update,adminHeaders)).status,409);
    assert.equal((await post("codes/delete",target,adminHeaders)).status,200);
    assert.equal((await post("codes/restore",target,adminHeaders)).status,200);
    assert.equal((await post("codes/archive",target,adminHeaders)).status,200);
    assert.equal((await post("redeem",{code:unused.code,sessionSecret:secret()})).status,403);
    const d=freshMedia();
    const pre=await post("status",{pairId:approval.pairId,sessionSecret,preflight:"the-one-v1",
      sourceVolumeUUID:d.sourceVolumeUUID,hardwareHash:d.hardwareHash});
    assert.equal((await pre.json()).profile,"the-one-v1");
    const {serial,remaining}=await (await post("reserve",d,auth)).json();
    assert.equal(remaining,0);
    assert.equal((await (await post("release",{...d,serial},auth)).json()).status,"ready");
    const list=await (await post("codes",{},who)).json();
    assert.equal(list.items.find((r:{id:string})=>r.id===item.id).ready,1);
    assert.deepEqual(await (await post("inventory",{batchId:unused.item.id},who)).json(),{items:[]});
    assert.equal((await (await post("inventory",{batchId:item.id},who)).json()).items[0].serial,serial);
    assert.doesNotMatch(JSON.stringify(list),/codeHash|ONE-/);
    assert.equal((await post("codes/revoke",{id:item.id},who)).status,403);
    assert.equal((await post("codes/revoke",{id:item.id},adminHeaders)).status,200);
    assert.equal((await post("reserve",d,auth)).status,403);
    assert.equal((await post("redeem",{code,sessionSecret:secret()})).status,403);
    assert.ok(db.factoryBook!.entries[0].readyAt);
  }finally{server.close();}
});

test("identically named batches have isolated drill-downs including the empty state",async()=>{
  const {admin,other,service,pair,data,db}=fixture();
  const first=await service.createCode(voucherSpec,admin);
  const empty=await service.createCode(voucherSpec,admin);
  const sessionSecret=secret();
  await service.redeem({code:first.code,sessionSecret});
  await service.write(await pair(),data,false);
  const {serial}=await service.write(sessionSecret,freshMedia(),false);
  assert.equal((await service.inventory(admin)).items.length,2);
  assert.deepEqual((await service.inventory(admin,first.item.id)).items.map(e=>e.serial),[serial]);
  assert.deepEqual(await service.inventory(admin,empty.item.id),{items:[]});
  for(const id of ["",null,[],{},123,crypto.randomUUID()]) {
    await assert.rejects(service.inventory(admin,id),{code:"FORBIDDEN"});
  }
  await assert.rejects(service.inventory(other,first.item.id),{code:"FORBIDDEN"});
  for(const action of ["update","delete","archive","restore","revoke"] as const) {
    await assert.rejects(service.manageCode(action,{id:empty.item.id},other),{code:"FORBIDDEN"});
    await assert.rejects(service.manageCode(action,{id:empty.item.id},{...admin,workspaceId:other.workspaceId}),{code:"FORBIDDEN"});
  }
  db.oneKeyDevices[0].accessScope="personal";
  await assert.rejects(service.inventory(admin,empty.item.id),{code:"FORBIDDEN"});
  await assert.rejects(service.manageCode("delete",{id:empty.item.id},admin),{code:"FORBIDDEN"});
});

test("editing a voucher preserves its code, counts and owner, enforces limits, expiry and stale edit protection",async()=>{
  const {admin,service,db,tick,create}=fixture();
  const {item,code}=await service.createCode(voucherSpec,admin);
  const sessionSecret=secret(),{pairId}=await service.redeem({code,sessionSecret});
  const body={id:item.id,label:"第二工位",limit:2,expectedUpdatedAt:item.createdAt,extendDays:1};
  for(const replace of [{extendDays:-1},{extendDays:366},{extendDays:1.2},{label:" "},{label:"换\n行"},{limit:1.1},{limit:0},{limit:10001}])
    await assert.rejects(service.manageCode("update",{...body,...replace},admin),{code:"INVALID"});
  const result=await service.manageCode("update",{...body,workspaceId:"w2",codeHash:"overwrite"},admin);
  assert.equal(Date.parse(result.item.expiresAt),Date.parse(item.expiresAt)+86400000);
  assert.equal(result.item.label,body.label);
  await assert.rejects(service.manageCode("update",body,admin),{code:"CONFLICT"});
  const status=await service.status({pairId,sessionSecret});
  assert.ok("remaining" in status && status.remaining===2);
  for(let i=0;i<2;i++)await service.write(sessionSecret,freshMedia(),false);
  await assert.rejects(service.manageCode("update",{...body,limit:1,expectedUpdatedAt:result.item.updatedAt},admin),{code:"QUOTA"});
  assert.equal((await create().redeem({code,sessionSecret:secret()})).remaining,0);
  tick(40*86400000);
  const renewed=await service.manageCode("update",{...body,expectedUpdatedAt:result.item.updatedAt},admin);
  assert.equal(Date.parse(renewed.item.expiresAt),Date.parse(item.createdAt)+41*86400000);
  assert.equal(renewed.item.used,2);
  assert.equal(db.factoryBook!.revision,5);
  assert.equal(db.factoryBook!.batches![0].workspaceId,admin.workspaceId);
  assert.ok(!JSON.stringify(db.auditLogs).includes(code));
});

test("no archiving pending media or deleting used vouchers; trash recovery restores records only",async()=>{
  const {admin,service,db,create}=fixture();
  const {item,code}=await service.createCode(voucherSpec,admin);
  const id=item.id,sessionSecret=secret(),disk=freshMedia();
  await service.redeem({code,sessionSecret});
  await assert.rejects(service.manageCode("archive",{id},admin),{code:"CONFLICT"});
  const {serial}=await service.write(sessionSecret,disk,false);
  await assert.rejects(service.manageCode("archive",{id},admin),{code:"CONFLICT"});
  await service.write(sessionSecret,{...disk,serial},true);
  assert.ok((await service.manageCode("archive",{id},admin)).item.archivedAt);
  await assert.rejects(service.manageCode("delete",{id},admin),{code:"CONFLICT"});
  await assert.rejects(service.redeem({code,sessionSecret:secret()}),{code:"VOUCHER"});
  assert.equal((await create().inventory(admin,id)).items[0].serial,serial);
  assert.equal((await service.manageCode("restore",{id},admin)).item.ready,1);
  assert.equal((await service.redeem({code,sessionSecret:secret()})).remaining,0);
  const empty=await service.createCode(voucherSpec,admin),auth=secret();
  await service.redeem({code:empty.code,sessionSecret:auth});
  const record={id:empty.item.id};
  const removed=(await service.manageCode("delete",record,admin)).item;
  assert.ok(removed.deletedAt && removed.revokedAt);
  await assert.rejects(service.write(auth,freshMedia(),false),{code:"VOUCHER"});
  const restored=(await create().manageCode("restore",record,admin)).item;
  assert.ok(!restored.deletedAt && restored.revokedAt);
  await assert.rejects(service.manageCode("update",{...record,expectedUpdatedAt:restored.updatedAt,label:"a",limit:2},admin),{code:"CONFLICT"});
  await assert.rejects(service.redeem({code:empty.code,sessionSecret:secret()}),{code:"VOUCHER"});
  assert.ok((await service.manageCode("archive",record,admin)).item.archivedAt);
  assert.equal(db.factoryBook!.entries.length,1);
});

test("fresh media require a changed UUID and distinct hardware even when the whole lot ships with one UUID",async()=>{
  const {service,admin,data,db}=fixture();
  const {code}=await service.createCode({...voucherSpec,limit:2},admin);
  const sessionSecret=secret(),{pairId}=await service.redeem({sessionSecret,code});
  const auth={sessionSecret,pairId,preflight:data.profile};
  for(const bad of [{hardwareHash:undefined},{sourceVolumeUUID:undefined},{volumeUUID:data.sourceVolumeUUID}]) {
    await assert.rejects(service.status({...auth,...data,...bad}),{code:"FORMAT_REQUIRED"});
    await assert.rejects(service.write(sessionSecret,{...data,...bad},false),{code:"FORMAT_REQUIRED"});
  }
  assert.equal(db.factoryBook!.entries.length,0);
  for(const disk of [data,{...freshMedia(),sourceVolumeUUID:data.sourceVolumeUUID}]) {
    const before=await service.status({...auth,...disk,volumeUUID:undefined});
    assert.ok("formatRequired" in before && before.formatRequired);
    await service.status({...auth,...disk});
    await service.write(sessionSecret,disk,false);
  }
  assert.equal((await service.inventory(admin)).items.filter(i=>i.formatted).length,2);
});

async function reissueFixture(){
  const f=fixture(), {service,admin,data,db}=f;
  const {code,item}=await service.createCode({...voucherSpec,limit:2},admin);
  const supplier=secret();
  await service.redeem({sessionSecret:supplier,code});
  const {serial}=await service.write(supplier,data,false);
  await service.write(supplier,{...data,serial},true);
  delete db.factoryBook!.entries[0].sourceVolumeUUID; // 0.4.36 original
  const oldId="activated-personal-key", createdAt=new Date().toISOString();
  db.oneKeyDevices.push({id:oldId,serialNumber:serial,userId:admin.userId,workspaceId:admin.workspaceId,
    status:"active",publicKey:"test",volumeUUID:data.volumeUUID,accessScope:"personal",createdAt,trustedInstallations:["old-machine"]});
  db.deviceChallenges.push({id:"ch",deviceId:oldId,nonce:"n",attempts:0,expiresAt:createdAt,createdAt});
  db.oneTimeLoginCodes.push({id:"login",tokenHash:"fake",...admin,deviceId:oldId,expiresAt:createdAt,createdAt});
  const request={serial,expectedRevision:0};
  const replacement={...freshMedia(),sourceVolumeUUID:data.volumeUUID,hardwareHash:data.hardwareHash};
  const proof={preflight:data.profile,hardwareHash:data.hardwareHash,sourceVolumeUUID:data.volumeUUID,
    reissueDigest:data.digest,reissueDeviceId:oldId};
  return {...f,request,replacement,proof,supplier,batchId:item.id};
}

test("only the issuing admin can retire an exact active personal unit, with single-use revision and no secret leakage",async()=>{
  const {service,db,admin,other,request,proof}=await reissueFixture();
  const original=()=>db.oneKeyDevices.find(k=>k.id===proof.reissueDeviceId)!;
  await assert.rejects(service.createReissue(request,other),{code:"FORBIDDEN"});
  await assert.rejects(service.createReissue(request,{...admin,workspaceId:other.workspaceId}),{code:"FORBIDDEN"});
  await assert.rejects(service.createReissue(request,{...admin,deviceId:original().id}),{code:"FORBIDDEN"});
  original().volumeUUID=freshMedia().volumeUUID;
  await assert.rejects(service.createReissue(request,admin),{code:"CONFLICT"});
  original().volumeUUID=proof.sourceVolumeUUID;
  assert.equal(original().status,"active");
  assert.equal((await service.inventory(admin)).items[0].canReissue,true);
  const {code}=await service.createReissue(request,admin);
  await assert.rejects(service.createReissue(request,admin),{code:"CONFLICT"});
  assert.match(code,/^ONE-R(-[A-F0-9]{4}){8}$/);
  assert.equal(original().status,"revoked");
  assert.ok(db.deviceChallenges[0].usedAt && db.oneTimeLoginCodes[0].usedAt);
  assert.equal(db.oneKeyDevices.filter(k=>k.status==="active").length,2);
  assert.equal(JSON.stringify(db).includes(code),false);
  assert.deepEqual((await service.inventory(other)).items,[]);
  const inventory=await service.inventory(admin);
  assert.equal(inventory.items[0].reissueStatus,"pending");
  assert.doesNotMatch(JSON.stringify(inventory),/codeHash|hardwareHash|[vV]olumeUUID|DeviceId|digest/);
});

test("reissue verifies old disk before erase, resumes after code rotation, and never spends the supplier quota twice",async()=>{
  const {service,admin,request,supplier,replacement,proof,db,pair,tick,create,batchId}=await reissueFixture();
  const {code}=await service.createReissue(request,admin);
  const sessionSecret=secret(),first=await service.redeem({code,sessionSecret});
  const checks={...proof,pairId:first.pairId,sessionSecret};
  const normal=await pair();
  assert.ok("reissueSerial" in first && first.reissueSerial===request.serial);
  for(const wrong of [{reissueDeviceId:"other"},{reissueDigest:undefined},{hardwareHash:freshMedia().hardwareHash},
    {sourceVolumeUUID:freshMedia().sourceVolumeUUID},{volumeUUID:replacement.volumeUUID}])
    await assert.rejects(service.status({...checks,...wrong}),{code:"REISSUE"});
  await assert.rejects(service.write(sessionSecret,replacement,false),{code:"REISSUE"});
  for(const token of [supplier,normal])await assert.rejects(service.write(token,replacement,false),{code:"HARDWARE"});
  await service.status(checks);
  await assert.rejects(service.write(sessionSecret,{...replacement,volumeUUID:proof.sourceVolumeUUID},false),{code:"FORMAT_REQUIRED"});
  const rotated=await service.createReissue({...request,expectedRevision:1},admin);
  await assert.rejects(service.write(sessionSecret,replacement,false),{code:"VOUCHER"});
  await assert.rejects(service.redeem({code,sessionSecret:secret()}),{code:"VOUCHER"});
  const token=secret(),second=await service.redeem({code:rotated.code,sessionSecret:token});
  assert.equal(second.batchId,first.batchId);
  await service.status({...checks,sessionSecret:token,pairId:second.pairId,volumeUUID:replacement.volumeUUID});
  const issued=await service.write(token,replacement,false);
  assert.notEqual(issued.serial,request.serial);
  assert.equal((await service.inventory(admin,batchId)).items[0].reissueStatus,"reserved");
  assert.deepEqual(db.oneKeyDevices.find(d=>d.id===proof.reissueDeviceId)?.trustedInstallations,["old-machine"]);
  await assert.rejects(service.write(token,freshMedia(),false),{code:"REISSUE"});
  const release={...replacement,serial:issued.serial};
  const snapshot=structuredClone(db);
  assert.deepEqual(await service.inspection(token,release),{serial:issued.serial,status:"reserved"});
  await assert.rejects(service.inspection(sessionSecret,release),{code:"VOUCHER"});
  for(const unauthorized of [supplier,normal])await assert.rejects(service.inspection(unauthorized,release),{code:"CONFLICT"});
  assert.deepEqual(db,snapshot);
  for(const unauthorized of [supplier,normal])await assert.rejects(service.write(unauthorized,release,true),{code:"CONFLICT"});
  tick(86400001);
  const restart=create();
  await assert.rejects(restart.redeem({code:rotated.code,sessionSecret:secret()}),{code:"VOUCHER"});
  const last=await restart.createReissue({...request,expectedRevision:2},admin);
  const resumed=secret(), renewed=await restart.redeem({code:last.code,sessionSecret:resumed});
  assert.equal(renewed.remaining,0);
  assert.deepEqual(await restart.inspection(resumed,release),{serial:issued.serial,status:"reserved"});
  assert.deepEqual(await restart.write(resumed,replacement,false),issued);
  for(let i=0;i<2;i++)assert.equal((await restart.write(resumed,release,true)).status,"ready");
  await assert.rejects(restart.inspection(resumed,release),{code:"CONFLICT"});
  await assert.rejects(restart.createReissue({...request,expectedRevision:3},admin),{code:"CONFLICT"});
  const current=(await restart.inventory(admin)).items;
  const [after]=current;
  assert.equal(current.length,1);
  assert.equal(after.status,"ready");
  assert.equal(after.replaces,request.serial);
  assert.equal(after.batchId,batchId);
  assert.deepEqual((await restart.inventory(admin,batchId)).items,current);
  const retired=db.oneKeyDevices.find(d=>d.id===proof.reissueDeviceId)!;
  assert.equal(retired.returnedToStockAt,after.readyAt);
  assert.equal(retired.trustedInstallations,undefined);
  assert.equal(retired.status,"revoked");
  assert.equal(db.factoryBook!.entries[0].reissue!.replacedBy,after.serial);
  const [stock]= (await restart.codes(admin)).items;
  assert.deepEqual([stock.used,stock.remaining,stock.ready,stock.activated],[1,1,1,0]);
  const changed=await restart.manageCode("update",{id:batchId,expectedUpdatedAt:stock.createdAt,limit:2,label:"新货"},admin);
  assert.equal(changed.item.activated,0);
  assert.equal(db.auditLogs.filter(a=>a.action==="admin.one_key.revoked").length,1);
  assert.equal(db.auditLogs.filter(a=>a.action==="one-key.factory.reissued").length,1);
});
