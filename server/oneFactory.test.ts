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
    oneKeyDevices:users.map(a=>({...a,id:a.deviceId,status:"active",serialNumber:a.deviceId})),auditLogs:[]
  } as unknown as Database;
  const store={read:async()=>db,mutate:async<T>(f:(db:Database)=>T)=>{
    const copy=structuredClone(db),r=f(copy);Object.assign(db,copy);return r;
  }};
  let time=Date.parse("2026-12-26T16:01:00Z");
  const create=()=>new OneFactory(store,()=>time);
  const service=create();
  const data={requestId:crypto.randomUUID(),digest:crypto.randomBytes(32).toString("hex"),
    volumeUUID:crypto.randomUUID().toUpperCase(),version:"0.4.34"};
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

test("station quota counts unique reservations only. Releasing the last one is still possible",async()=>{
  const {service,pair,db}=fixture();
  const key=await pair();
  const data=()=>({requestId:crypto.randomUUID(),digest:crypto.randomBytes(32).toString("hex"),
    volumeUUID:crypto.randomUUID().toUpperCase(),version:"0.4.34"});
  for(let i=1;i<100;i++)await service.write(key,data(),false);
  const last=data(),{serial}=await service.write(key,last,false);
  await assert.rejects(service.write(key,data(),false),{code:"LIMIT"});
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
    assert.equal((await (await post("release",{...data,serial:result.serial},auth)).json()).status,"ready");
  }finally{server.close();}
});
