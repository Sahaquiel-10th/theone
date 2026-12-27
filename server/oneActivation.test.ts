import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { OneActivation } from "./oneActivation.js";
import { OneFactory } from "./oneFactory.js";
import { installActivationRoutes } from "./oneActivationRoutes.js";
import { OneKeyService } from "./oneKeyService.js";
import { prepareOneNumbers } from "./oneNumbers.js";
import { publicUser } from "./serializers.js";
import { identityAccess } from "./enterprisePolicy.js";
import { activePeriod, grantMembership, membershipSummary, monthAnniversary, products, trialCatalog } from "./memberships.js";
import type { Database } from "./types.js";

const random = (n=32)=>crypto.randomBytes(n).toString("base64url");
const sign = (key:crypto.KeyObject,data:string|Buffer)=>crypto.sign(null,Buffer.from(data),key).toString("base64url");

function fixture() {
  const db={users:[],workspaceMembers:[],workspaces:[],oneKeyDevices:[],powerAccounts:[],auditLogs:[],
    deviceChallenges:[],oneTimeLoginCodes:[],rechargeOrders:[],settings:{membershipBilling:{...trialCatalog,enabled:true}}} as unknown as Database;
  const store={read:async()=>db,mutate:async<T>(f:(db:Database)=>T)=>{
    const tmp=structuredClone(db), ret=f(tmp); prepareOneNumbers(tmp)?.(); Object.assign(db,tmp);return ret;
  }};
  let at=Date.now();
  const channel=crypto.generateKeyPairSync("ed25519");
  const appId="test-app";
  const samples=["a","b","c"].map(serial=>{
    const pair=crypto.generateKeyPairSync("ed25519");
    const ticket=random();
    const input={ticket,installationId:random(),publicKeyRaw:pair.publicKey.export({format:"jwk"}).x!};
    return {grant:{serial,digest:crypto.createHash("sha256").update(ticket).digest("hex")},input,key:pair.privateKey};
  });
  const make=()=>new OneActivation(store,{appId,verificationKey:channel.publicKey.export({format:"der",type:"spki"}).toString("base64"),
    grants:samples.map(s=>s.grant)},()=>at);
  const service=make();
  async function start(i=0,api=service) {
    const {input,key}=samples[i], session=await api.start(input);
    const proof={activationId:session.activationId,installationId:input.installationId,
      signature:sign(key,["ONE-ACTIVATE-V1",session.activationId,input.installationId,session.nonce].join("\n"))};
    return {session,proof};
  }
  function request(s:{scene:string;displayCode:string},openId="wechat-user-a",action="confirm"){
    const data={appId,action,scene:s.scene,openId,displayCode:action==="confirm"?s.displayCode:undefined,
      timestamp:at,requestId:crypto.randomBytes(16).toString("hex")};
    return {data,signature:sign(channel.privateKey,JSON.stringify(["ONE-WECHAT-V1",action,s.scene,appId,
      openId,data.displayCode||"",at,data.requestId]))};
  }
  function wx(...args:Parameters<typeof request>){
    const {data,signature}=request(...args);return service.wechat(data,signature);
  }
  return {db,service,make,start,request,wx,samples,keys:new OneKeyService(store),factory:new OneFactory(store,()=>at),tick:(n:number)=>{at+=n;}};
}

test("activation issues one personal number for two USBs, preserves account isolation and reuses the standard login",async()=>{
  const f=fixture(), {service,db}=f;
  const a=await f.start(), b=await f.start(1), c=await f.start(2);
  assert.deepEqual(await service.finish(a.proof),{status:"pending"});
  assert.equal((await f.wx(a.session,undefined,"preview")).status,"pending");
  assert.equal((await f.wx(a.session)).status,"confirmed");
  await f.wx(b.session);await f.wx(c.session,"wechat-user-b");
  assert.equal(db.users.length,0);
  const [aa,bb,cc]=await Promise.all([a,b,c].map(x=>service.finish(x.proof)));
  assert.ok(aa.deviceId && bb.deviceId && cc.deviceId);
  assert.equal(db.users.length,2);assert.equal(db.workspaces.length,2);
  assert.equal(db.powerAccounts.length,2);assert.equal(db.oneKeyDevices.length,3);
  const [first,second,third]=db.oneKeyDevices;
  assert.equal(first.userId,second.userId);assert.equal(first.workspaceId,second.workspaceId);
  assert.notEqual(first.workspaceId,third.workspaceId);
  assert.match(db.users[0].oneNumber!,/^\d{9}$/);
  const status=await f.wx(a.session,undefined,"status");
  assert.equal(status.oneNumber,db.users[0].oneNumber);
  assert.ok(!JSON.stringify(db).includes("wechat-user-a"));
  assert.ok(!JSON.stringify(publicUser(db.users[0])).includes("wechatBinding"));
  assert.ok(!JSON.stringify(db).includes(f.samples[0].input.ticket));
  const challenge=await f.keys.challenge(first.id,a.proof.installationId);
  const code=await f.keys.verify(challenge.challengeId,sign(f.samples[0].key,Buffer.from(challenge.nonce,"base64url")));
  assert.equal((await f.keys.redeem(code.loginCode)).workspaceId,first.workspaceId);
  await assert.rejects(f.keys.redeem(code.loginCode));
  const again=f.make(), resumed=await f.start(0,again);
  assert.equal(resumed.session.alreadyActive,true);
  assert.deepEqual(await again.finish(resumed.proof),aa);
  await f.keys.revoke(first.id);
  assert.equal((await service.finish(a.proof)).status,"revoked");
  await assert.rejects(f.start(0,again));
  assert.deepEqual(await service.finish(b.proof),bb);
});

test("unissued, stolen scene, mismatched signature, expired or replayed callbacks cannot issue a Key",async()=>{
  const f=fixture(), {service}=f;
  await assert.rejects(service.start({...f.samples[0].input,ticket:random()}));
  const a=await f.start(), b=await f.start(1);
  await assert.rejects(service.start({...f.samples[0].input,installationId:random()}));
  await assert.rejects(service.finish({...a.proof,installationId:random()}));
  await assert.rejects(service.finish({...a.proof,signature:b.proof.signature}));
  const {data,signature}=f.request(a.session);
  await assert.rejects(service.wechat({...data,openId:"wrong-user-id"},signature));
  await assert.rejects(service.wechat({...data,appId:"foreign-tenant"},signature));
  await assert.rejects(service.wechat({...data,scene:b.session.scene},signature));
  await assert.rejects(f.wx({...a.session,displayCode:"0000"}),/CODE_MISMATCH/);
  assert.equal(service.screen({...a.session,displayCode:"0000"}).status,"expired");
  await service.wechat(data,signature);await assert.rejects(service.wechat(data,signature));
  await assert.rejects(f.wx(a.session,"wechat-user-b"),/ALREADY_CLAIMED/);
  const earlier=f.request(b.session);
  f.tick(61_000);
  await assert.rejects(service.wechat(earlier.data,earlier.signature));
  f.tick(300_000);
  assert.equal((await service.finish(a.proof)).status,"expired");assert.equal(f.db.users.length,0);
});

test("linking an existing account requires both the pinned session and handset, no automatic reassignment",async()=>{
  const f=fixture(), {db,service}=f;
  const a=await f.start();await f.wx(a.session);await service.finish(a.proof);
  const user=db.users[0],d=db.oneKeyDevices[0],scope={userId:user.id,workspaceId:d.workspaceId,deviceId:d.id,installationId:random()};
  delete user.wechatBinding; // legacy account in this fixture only
  const linked=await service.startLink(scope);
  const qr={scene:linked.scene!,displayCode:linked.displayCode!};
  await assert.rejects(service.finishLink(scope,qr));
  await f.wx(qr);
  assert.equal(db.users[0].wechatBinding,undefined);
  for(const prop of ["deviceId","workspaceId","userId","installationId"])await assert.rejects(service.finishLink({...scope,[prop]:random()},qr));
  await service.finishLink(scope,qr);
  assert.equal((await service.startLink(scope)).status,"active");
  const b=await f.start(1);await f.wx(b.session);await service.finish(b.proof);
  assert.equal(db.users.length,1);assert.equal(db.oneKeyDevices[1].workspaceId,scope.workspaceId);
  const c=await f.start(2);await f.wx(c.session);
  db.workspaceMembers[0].status="disabled";
  await assert.rejects(service.finish(c.proof));
  assert.equal(db.oneKeyDevices.length,2);
});

async function adminFixture() {
  const f=fixture(), {db,keys}=f, createdAt=new Date().toISOString();
  const userId="original", workspaceId="default";
  db.users.push({id:userId,username:"existing",enabled:true,role:"admin",defaultWorkspaceId:workspaceId,
    oneNumber:"123456789",passwordHash:"unused",createdAt});
  db.workspaces.push({id:workspaceId,name:"Existing",slug:"home",status:"active",createdAt,updatedAt:createdAt});
  db.workspaceMembers.push({id:"member",workspaceId,userId,role:"owner",createdAt});
  const original=await keys.provision({userId,workspaceId,serialNumber:"original-admin"});
  const scope={userId,workspaceId,deviceId:original.device.id,installationId:random()};
  const link=await f.service.startLink(scope);
  const qr={scene:link.scene!,displayCode:link.displayCode!};
  return {...f,scope,qr};
}

test("existing admin confirms on the original Key, keeps the number and activates two personal Keys",async()=>{
  const {scope,qr,db,service,wx,start,samples,keys}=await adminFixture();
  const access=()=>identityAccess(db,scope,scope.deviceId);
  assert.equal(access().wechatLinked,false);
  assert.equal((await wx(qr,undefined,"preview")).kind,"link");
  await wx(qr);
  await assert.rejects(service.finishLink({...scope,installationId:random()},qr));
  const a=await start(), b=await start(1);
  await wx(a.session);
  assert.deepEqual(await service.finish(a.proof),{status:"pending"});
  assert.equal(db.users.length,1);
  assert.equal(db.users[0].wechatBinding,undefined);
  await service.finishLink(scope,qr);
  assert.equal(access().wechatLinked,true);
  assert.equal(access().role,"platform_admin");
  assert.equal((await wx(qr,undefined,"status")).oneNumber,"123456789");
  await wx(b.session);
  for (const [i,request] of [a,b].entries()) {
    const {deviceId}=await service.finish(request.proof);
    assert.ok(deviceId);
    const d=db.oneKeyDevices.find(k=>k.id===deviceId)!;
    assert.equal(d.accessScope,"personal");
    assert.equal(d.userId,scope.userId);
    assert.equal(d.workspaceId,scope.workspaceId);
    assert.equal(identityAccess(db,scope,d.id).role,"personal");
    assert.equal((await wx(request.session,undefined,"status")).oneNumber,"123456789");
    await assert.rejects(service.startLink({...scope,deviceId}),/UNAUTHORIZED/);
    const challenge=await keys.challenge(d.id,request.proof.installationId);
    const code=await keys.verify(challenge.challengeId,sign(samples[i].key,Buffer.from(challenge.nonce,"base64url")));
    assert.equal((await keys.redeem(code.loginCode)).role,"user");
  }
  assert.equal(db.oneKeyDevices.length,3);
  assert.equal(db.users.length,1);
  assert.equal(db.workspaces.length,1);
  assert.equal(db.users[0].role,"admin");
  assert.equal(db.auditLogs.filter(log=>log.action==="wechat.linked").length,1);
  assert.ok(!JSON.stringify(db).includes("wechat-user-a"));
});

test("linking an admin rechecks the original Key and personal owner at final confirmation",async()=>{
  for (const change of ["revoked","personal","company","disabled","expired"]){
    const {scope,qr,db,service,wx,tick}=await adminFixture();
    await wx(qr);
    if(change==="revoked")db.oneKeyDevices[0].status="revoked";
    if(change==="personal")db.oneKeyDevices[0].accessScope="personal";
    if(change==="company")db.workspaces[0].kind="company";
    if(change==="disabled")db.workspaceMembers[0].status="disabled";
    if(change==="expired")tick(301000);
    await assert.rejects(service.finishLink(scope,qr));
    assert.equal(db.users[0].wechatBinding,undefined);
  }
  const {qr,db,service,wx,start}=await adminFixture();
  const other=await start();
  await wx(other.session);
  await service.finish(other.proof);
  await assert.rejects(wx(qr),/IDENTITY_CONFLICT/);
  assert.equal(db.users[0].wechatBinding,undefined);
  assert.equal(db.users.length,2);
});

test("activation HTTP surface issues only a short lived QR, never a credential or account selector",async t=>{
  const f=fixture(), app=express();
  app.use(express.json());
  installActivationRoutes(app,[(req,res)=>{res.status(401).end();}],f.service);
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>{server.close();});
  const address=server.address();assert.ok(address && typeof address!=="string");
  const post=(path:string,body:object,auth="")=>fetch("http://127.0.0.1:"+address.port+"/api/one-key/activation/"+path,
    {method:"POST",headers:{"Content-Type":"application/json","X-ONE-Signature":auth},body:JSON.stringify(body)});
  const qc=await post("check",{ticket:f.samples[0].input.ticket});
  assert.equal(qc.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await qc.json(),{status:"ready",serial:"a"});
  assert.equal((await post("link/start",{})).status,401);
  const {session,proof}=await f.start();
  const screen=await post("screen",{scene:session.scene,displayCode:session.displayCode,includeQR:true});
  assert.equal(screen.headers.get("cache-control"),"private, no-store");
  const visible=await screen.json();
  assert.match(visible.qrDataUrl,/^data:image\/png;base64,/);
  assert.deepEqual(Object.keys(visible).sort(),["expiresAt","kind","qrDataUrl","status"]);
  const {data,signature}=f.request(session);
  assert.equal((await post("wechat",data)).status,403);
  assert.equal((await post("wechat",data,signature)).status,200);
  const result=await (await post("finish",{...proof,workspaceId:"fake",userId:"fake"})).json();
  assert.deepEqual(Object.keys(result).sort(),["deviceId","status"]);
  assert.notEqual(f.db.oneKeyDevices[0].workspaceId,"fake");
});

test("factory checks do not allocate sessions or expose identities, including used and revoked tickets",async()=>{
  const f=fixture(), {service,db,samples}=f;
  const input=samples[0].input;
  await assert.rejects(service.check({ticket:"malformed"}));
  assert.deepEqual(await service.check({ticket:random()}),{status:"unavailable"});
  const pristine=structuredClone(db);
  for(let i=0;i<3;i++)assert.deepEqual(await service.check(input),{status:"ready",serial:"a"});
  assert.deepEqual(db,pristine);
  await f.start();
  assert.deepEqual(await service.check(input),{status:"unavailable"});
  f.tick(301000);
  assert.deepEqual(await service.check(input),{status:"ready",serial:"a"});
  const a=await f.start();
  await f.wx(a.session);
  const {deviceId}=await service.finish(a.proof);
  assert.ok(deviceId);
  assert.deepEqual(await f.make().check({...input,workspaceId:"other"}),{status:"unavailable"});
  await f.keys.revoke(deviceId);
  assert.deepEqual(await f.make().check(input),{status:"unavailable"});
  assert.deepEqual(await service.check(samples[1].input),{status:"ready",serial:"b"});
});

test("USB inventory rejects invalid entries, duplicates and any accidentally included secrets",async()=>{
  const {validateUsbGrants}=await import("./oneActivationTrust.js");
  const a={serial:"ONE-USB-TEST-0001",digest:"a".repeat(64)};
  const b={serial:"ONE-USB-TEST-0002",digest:"b".repeat(64)};
  assert.equal(validateUsbGrants([a,b]).length,2);
  for(const c of [{...b,serial:a.serial},{...b,digest:a.digest},{...b,serial:"usb"},
      {...b,digest:random()},{...b,ticket:random()}])assert.throws(()=>validateUsbGrants([a,c]));
});

test("the returned pilot can retire only its own Key, once, under the original active owner with another full Key",async()=>{
  const {retireSignedPilot}=await import("./onePilotRetirement.js");
  const f=fixture(), {service,db,samples}=f;
  const a=await f.start();
  await f.wx(a.session);
  const {deviceId}=await service.finish(a.proof);
  assert.ok(deviceId);
  const d=db.oneKeyDevices[0];
  d.serialNumber="ONE-USB-1223-A";
  db.users[0].role="admin";
  const {userId,workspaceId}=d;
  const {device}=await f.keys.provision({userId,workspaceId,serialNumber:"LIFELINE"});
  const c=await f.keys.challenge(deviceId,a.proof.installationId);
  await f.keys.verify(c.challengeId,sign(samples[0].key,Buffer.from(c.nonce,"base64url")));
  await f.keys.challenge(deviceId,a.proof.installationId);
  await f.keys.challenge(device.id,a.proof.installationId);
  const sig=sign(samples[0].key,JSON.stringify(["ONE-RETIRE-PILOT-V1",d.serialNumber,d.id,d.publicKey]));
  const initial=structuredClone(db);
  for(const change of [
    (b:Database)=>{b.oneKeyDevices[0].workspaceId="elsewhere";},
    (b:Database)=>{b.oneKeyDevices[0].id="other";},
    (b:Database)=>{b.oneKeyDevices[0].userId="other";},
    (b:Database)=>{b.oneKeyDevices[0].accessScope=undefined;},
    (b:Database)=>{b.oneKeyDevices[0].serialNumber="ONE-USB-1223-B";},
    (b:Database)=>{b.oneKeyDevices[1].workspaceId="other";},
    (b:Database)=>{b.oneKeyDevices[1].userId="other";},
    (b:Database)=>{b.oneKeyDevices[1].status="revoked";},
    (b:Database)=>{b.workspaces[0].kind="company";},
    (b:Database)=>{b.workspaceMembers[0].status="disabled";},
    (b:Database)=>{b.users[0].role="user";},
    (b:Database)=>{b.users[0].wechatBinding=undefined;},
    (b:Database)=>{b.oneKeyDevices.push({...b.oneKeyDevices[0]});},
  ]){
    const copy=structuredClone(db); change(copy);
    const before=structuredClone(copy);
    retireSignedPilot(copy,sig);
    assert.deepEqual(copy,before);
  }
  retireSignedPilot(db);
  retireSignedPilot(db,random(64));
  assert.deepEqual(db,initial);
  retireSignedPilot(db,sig);
  assert.equal(db.oneKeyDevices[0].status,"revoked");
  assert.ok(db.oneTimeLoginCodes[0].usedAt && db.deviceChallenges[1].usedAt);
  assert.deepEqual(db.deviceChallenges[2],initial.deviceChallenges[2]);
  assert.deepEqual(db.oneKeyDevices[1],initial.oneKeyDevices[1]);
  assert.deepEqual(db.users,initial.users);
  assert.equal(db.auditLogs.at(-1)?.workspaceId,workspaceId);
  assert.equal(db.auditLogs.at(-1)?.targetId,deviceId);
  const done=structuredClone(db);
  retireSignedPilot(db,sig);
  assert.deepEqual(db,done);
});

function reservedFactoryFixture(){
  const f=fixture(),{db}=f;
  const sample=f.samples[0],ticket=random(),volumeUUID=crypto.randomUUID().toUpperCase();
  const input={...sample.input,ticket,volumeUUID};
  const serial="ONE-USB-F261227-0001";
  db.factoryBook={revision:1,entries:[{
    serial,digest:crypto.createHash("sha256").update(ticket).digest("hex"),volumeUUID,version:"0.4.34",
    userId:"operator",workspaceId:"station",deviceId:"admin",requestId:crypto.randomUUID(),sessionHash:"test",
    createdAt:new Date().toISOString()
  }]};
  return {...f,sample,input,serial,volumeUUID};
}

test("activation HTTP gives a QC handoff only for the exact unreleased ticket and volume",async t=>{
  const {service,db,input,serial}=reservedFactoryFixture();
  const app=express();
  app.use(express.json());
  installActivationRoutes(app,[],service);
  const server=app.listen(0,"127.0.0.1");await once(server,"listening");t.after(()=>{server.close();});
  const address=server.address();assert.ok(address && typeof address!=="string");
  const post=(path:string,body:object)=>fetch("http://127.0.0.1:"+address.port+"/api/one-key/activation/"+path,
    {method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  const initial=structuredClone(db);
  const pending=await post("start",input);
  assert.equal(pending.status,409);
  assert.equal(pending.headers.get("cache-control"),"private, no-store");
  const hint=await pending.json();
  assert.deepEqual(Object.keys(hint).sort(),["code","error"]);
  assert.equal(hint.code,"INSPECTION_REQUIRED");
  assert.match(hint.error,/未通过制盘复检.*交回制盘人员/);
  assert.ok(!hint.error.includes(serial));
  assert.deepEqual(await (await post("check",input)).json(),{status:"unavailable"});
  for(const change of [{ticket:random()},{volumeUUID:crypto.randomUUID().toUpperCase()},{volumeUUID:undefined}]){
    const unknown=await post("start",{...input,...change});
    assert.equal(unknown.status,403);
    assert.equal((await unknown.json()).code,"UNAUTHORIZED");
  }
  assert.deepEqual(db,initial);
});

test("factory release, first activation, new computer and revocation are bound to one device and WeChat owner",async()=>{
  const f=reservedFactoryFixture(),{db,service,keys,wx,sample,input,serial,volumeUUID}=f;
  assert.deepEqual(await service.check(input),{status:"unavailable"});
  await assert.rejects(service.start(input),{code:"INSPECTION_REQUIRED"});
  assert.ok(db.factoryBook);
  db.factoryBook.entries[0].readyAt=new Date().toISOString();
  assert.deepEqual(await service.check(input),{status:"ready",serial});
  const copied=crypto.randomUUID().toUpperCase();
  for(const bad of [undefined,copied]){
    await assert.rejects(service.start({...input,volumeUUID:bad}),{code:"UNAUTHORIZED"});
  }
  const session=await service.start(input);
  const finish=(s:{activationId:string;nonce:string},installationId:string)=>({
    activationId:s.activationId,installationId,
    signature:sign(sample.key,["ONE-ACTIVATE-V1",s.activationId,installationId,s.nonce].join("\n"))
  });
  await wx(session);
  const {deviceId}=await service.finish(finish(session,input.installationId));assert.ok(deviceId);
  assert.equal(db.users.length,1);
  assert.equal(db.oneKeyDevices.length,1);
  assert.equal(db.oneKeyDevices[0].serialNumber,serial);
  assert.equal(db.referralBook,undefined);
  assert.equal(db.powerAccounts[0].membershipPeriods,undefined);
  assert.equal(db.factoryBook.entries[0].giftGrantedAt,undefined);
  assert.equal("keyGift" in service.screen(session),false);
  assert.equal(db.oneKeyDevices[0].accessScope,"personal");
  await keys.challenge(deviceId,input.installationId,volumeUUID);
  await assert.rejects(keys.challenge(deviceId,input.installationId),/原盘/);
  await assert.rejects(keys.challenge(deviceId,input.installationId,copied),/原盘/);
  const next=random();
  const startProof=(installationId:string,volume=volumeUUID)=>{
    const nonce=random(18);
    return {deviceId,installationId,volumeUUID:volume,nonce,
      signature:sign(sample.key,["ONE-COMPUTER-V1",deviceId,installationId,volume,nonce].join("\n"))};
  };
  assert.equal((await service.computerStart(startProof(input.installationId))).status,"trusted");
  await assert.rejects(service.computerStart(startProof(next,copied)),{code:"UNAUTHORIZED"});
  await assert.rejects(service.computerStart({...startProof(next),installationId:random()}),{code:"UNAUTHORIZED"});
  const req=startProof(next), pending=await service.computerStart(req);assert.equal(pending.status,"pending");
  await assert.rejects(service.computerStart(req),{code:"UNAUTHORIZED"});
  assert.equal(service.screen(pending).kind,"computer");
  const proof=finish(pending,next);
  await assert.rejects(service.finish(proof),{code:"UNAUTHORIZED"});
  assert.deepEqual(await service.computerFinish(proof),{status:"pending"});
  await assert.rejects(wx(pending,"someone-else"),{code:"IDENTITY_CONFLICT"});
  await assert.rejects(keys.challenge(deviceId,next,volumeUUID),/微信/);
  await wx(pending);
  await assert.rejects(keys.challenge(deviceId,next,volumeUUID),/微信/);
  await assert.rejects(service.computerFinish({...proof,installationId:input.installationId}),{code:"UNAUTHORIZED"});
  assert.deepEqual(await service.computerFinish(proof),{status:"active",deviceId});
  assert.equal((await wx(pending,undefined,"status")).status,"active");
  assert.equal((await f.make().computerStart(startProof(next))).status,"trusted");
  const login=await keys.challenge(deviceId,next,volumeUUID);
  const code=await keys.verify(login.challengeId,sign(sample.key,Buffer.from(login.nonce,"base64url")));
  assert.equal((await keys.redeem(code.loginCode)).userId,db.users[0].id);
  assert.equal(db.users.length,1);
  assert.equal(db.oneKeyDevices[0].trustedInstallations?.length,2);
  assert.ok(!JSON.stringify(db.oneKeyDevices).includes(next));
  const newComputer=random(), expired=await service.computerStart(startProof(newComputer));assert.equal(expired.status,"pending");
  await wx(expired);
  f.tick(300001);
  assert.equal((await service.computerFinish(finish(expired,newComputer))).status,"expired");
  await assert.rejects(keys.challenge(deviceId,newComputer,volumeUUID));
  const waiting=await service.computerStart(startProof(newComputer));assert.equal(waiting.status,"pending");
  await wx(waiting);
  await keys.revoke(deviceId);
  assert.equal((await service.computerFinish(finish(waiting,newComputer))).status,"revoked");
  await assert.rejects(service.computerStart(startProof(next)),{code:"UNAUTHORIZED"});
  await assert.rejects(keys.challenge(deviceId,next,volumeUUID));
});

function giftedFixture() {
  const f=fixture();
  const createdAt=new Date().toISOString();
  const inputs=f.samples.map(({input})=>({...input,ticket:random(),volumeUUID:crypto.randomUUID().toUpperCase()}));
  f.db.factoryBook={revision:1,entries:inputs.map(({ticket,volumeUUID},i)=>({
    serial:"ONE-USB-F261227-000"+(i+1),digest:crypto.createHash("sha256").update(ticket).digest("hex"),
    volumeUUID,version:"0.4.34",userId:"operator",workspaceId:"station",deviceId:"admin",requestId:crypto.randomUUID(),
    sessionHash:"test",createdAt,readyAt:createdAt,gift:"standard-monthly"
  }))};
  async function scan(i=0,api=f.service) {
    const input=inputs[i], session=await api.start(input);
    const proof={activationId:session.activationId,installationId:input.installationId,
      signature:sign(f.samples[i].key,["ONE-ACTIVATE-V1",session.activationId,input.installationId,session.nonce].join("\n"))};
    return {session,proof};
  }
  return {...f,scan,inputs};
}

test("supplier reserve and release give one benefit to the activating customer, with a scoped receipt for the issuing admin",async()=>{
  const {factory,scope,service,db,wx,samples}=await adminFixture();
  const {userId,workspaceId,deviceId}=scope, admin={userId,workspaceId,deviceId};
  const batch=await factory.createCode({label:"首批",limit:1,validDays:7},admin);
  const sessionSecret=random();
  await factory.redeem({code:batch.code,sessionSecret});
  const ticket=random(), volumeUUID=crypto.randomUUID().toUpperCase();
  const request={volumeUUID,requestId:crypto.randomUUID(),version:"0.4.34",profile:"the-one-v1",
    sourceVolumeUUID:crypto.randomUUID().toUpperCase(),hardwareHash:crypto.randomBytes(32).toString("hex"),
    digest:crypto.createHash("sha256").update(ticket).digest("hex")};
  const {serial}=await factory.write(sessionSecret,request,false);
  const input={...samples[0].input,ticket,volumeUUID};
  await assert.rejects(service.start(input),{code:"INSPECTION_REQUIRED"});
  assert.deepEqual(await factory.inspection(sessionSecret,{...request,serial}),{status:"reserved",serial});
  await assert.rejects(service.start(input),{code:"INSPECTION_REQUIRED"});
  await factory.write(sessionSecret,{...request,serial},true);
  const [stock]=(await factory.inventory(admin)).items;
  assert.equal(stock.gift,"standard-monthly");
  assert.equal(stock.giftGrantedAt,undefined);
  const session=await service.start(input);
  await wx(session);
  assert.equal(db.powerAccounts.length,0);
  const signature=sign(samples[0].key,["ONE-ACTIVATE-V1",session.activationId,input.installationId,session.nonce].join("\n"));
  await service.finish({activationId:session.activationId,installationId:input.installationId,signature});
  const [issued]=(await factory.inventory(admin)).items;
  const [customer]=db.powerAccounts;
  assert.notEqual(customer.workspaceId,workspaceId);
  assert.notEqual(customer.userId,userId);
  assert.equal(customer.membershipPeriods!.length,1);
  assert.equal(issued.giftGrantedAt,customer.membershipPeriods![0].startsAt);
  assert.equal(issued.giftEndsAt,customer.membershipPeriods![0].endsAt);
  assert.ok(!JSON.stringify(issued).includes(customer.userId));
  assert.equal((await factory.codes(admin)).items[0].activated,1);
  assert.equal(db.rechargeOrders.length,0);
});

test("factory gifts are committed on first activation only; retries, restarts and two Keys share one personal schedule",async()=>{
  const {service,scan,wx,db,make,tick,inputs}=giftedFixture();
  const {session,proof}=await scan();
  assert.deepEqual(await service.finish(proof),{status:"pending"});
  assert.equal("keyGift" in service.screen(session),false);
  await wx(session);
  assert.equal(db.powerAccounts.length,0);
  assert.equal(db.factoryBook?.entries[0].giftGrantedAt,undefined);
  const [a,b]=await Promise.all([service.finish(proof),service.finish(proof)]);
  assert.ok(a.deviceId);assert.deepEqual(a,b);
  assert.equal(db.factoryBook?.revision,2);
  assert.equal(db.powerAccounts.length,1);
  const account=db.powerAccounts[0], entry=db.factoryBook!.entries[0], period=account.membershipPeriods![0];
  assert.equal(account.membershipPeriods?.length,1);
  assert.equal(account.balanceMicros,0);
  assert.equal(period.tier,"standard");
  assert.equal(period.grantedMicros,trialCatalog.standardMonthlyMicros);
  assert.equal(period.remainingMicros,period.grantedMicros);
  assert.equal(period.startsAt,entry.giftGrantedAt);
  assert.equal(entry.giftStartsAt,period.startsAt);
  assert.equal(entry.giftEndsAt,period.endsAt);
  assert.equal(Date.parse(period.endsAt),monthAnniversary(Date.parse(period.startsAt),1));
  assert.equal(service.screen(session).keyGift,true);
  assert.equal("keyGift" in service.screen({...session,displayCode:"0000"}),false);
  await wx(session);await service.finish(proof);
  const restarted=make(), recovered=await scan(0,restarted);
  assert.equal(recovered.session.alreadyActive,true);
  assert.deepEqual(await restarted.finish(recovered.proof),a);
  await assert.rejects(service.start({...inputs[0],volumeUUID:inputs[1].volumeUUID}),{code:"UNAUTHORIZED"});
  assert.equal(db.factoryBook?.revision,2);
  assert.equal(db.powerAccounts[0].membershipPeriods?.length,1);
  tick(1000);
  const second=await scan(1);await wx(second.session);
  await service.finish(second.proof);
  assert.equal(db.users.length,1);
  assert.equal(db.powerAccounts.length,1);
  assert.equal(db.oneKeyDevices.length,2);
  assert.equal(db.factoryBook?.revision,3);
  const periods=db.powerAccounts[0].membershipPeriods!;
  assert.equal(periods.length,2);
  assert.equal(periods[0].endsAt,periods[1].startsAt);
  assert.equal(db.factoryBook?.entries[1].giftStartsAt,periods[1].startsAt);
  assert.deepEqual(membershipSummary(db,account).keyGifts,periods.map(({startsAt,endsAt})=>({startsAt,endsAt})));
  assert.equal(db.rechargeOrders.length,0);assert.equal(db.referralBook,undefined);
  assert.equal(db.auditLogs.filter(l=>l.action==="membership.key.gift.granted").length,2);
});

test("activation gift runs behind paid premium, respects a custom monthly allowance and never crosses workspaces",async()=>{
  const {service,db,wx,start,scan,tick}=giftedFixture();
  const old=await start();await wx(old.session);await service.finish(old.proof);
  assert.equal(db.powerAccounts[0].membershipPeriods,undefined);
  const {workspaceId,userId,createdAt}=db.powerAccounts[0], at=Date.parse(createdAt);
  const paid=products(trialCatalog).find(p=>p.id==="premium-monthly")!;
  grantMembership(db,{id:"paid",workspaceId,userId,status:"paid",requestedMicros:0,amountCny:299,
    cnyPerPowerSnapshot:7,createdAt,product:paid},at);
  db.powerAccounts[0].membershipPeriods![0].remainingMicros=100;
  db.powerAccounts[0].balanceMicros=123;
  const premium=structuredClone(db.powerAccounts[0].membershipPeriods![0]);
  db.settings.membershipBilling!.standardMonthlyMicros=45e6;
  const other=await scan(2);await wx(other.session,"wechat-user-b");await service.finish(other.proof);
  const foreign=structuredClone(db.powerAccounts[1]);
  assert.notEqual(foreign.workspaceId,workspaceId);
  tick(1000);
  const second=await scan(1);await wx(second.session);
  await service.finish({...second.proof,workspaceId:foreign.workspaceId,userId:foreign.userId});
  assert.deepEqual(db.powerAccounts[1],foreign);
  const local=db.powerAccounts[0];
  assert.equal(local.balanceMicros,123);
  assert.deepEqual(activePeriod(local,at+1000),premium);
  const gift=local.membershipPeriods![1];
  assert.equal(gift.tier,"standard");
  assert.equal(gift.grantedMicros,45e6);
  assert.equal(gift.startsAt,premium.endsAt);
  assert.equal(db.factoryBook?.entries[1].giftStartsAt,premium.endsAt);
  assert.throws(()=>membershipSummary(db,{workspaceId:foreign.workspaceId,userId}));
  assert.deepEqual(membershipSummary(db,local,Date.parse(gift.endsAt)).keyGifts,[]);
});

test("missing wallet, disabled owner, company or withdrawn release cannot consume a factory gift",async()=>{
  const {service,db,wx,start,scan}=giftedFixture();
  const old=await start();await wx(old.session);await service.finish(old.proof);
  const {proof,session}=await scan(1);await wx(session);
  const before=structuredClone(db);
  for (const change of [
    (d:Database)=>{d.powerAccounts[0].workspaceId="other";},
    (d:Database)=>{d.workspaceMembers[0].status="disabled";},
    (d:Database)=>{d.workspaces[0].kind="company";},
    (d:Database)=>{delete d.factoryBook!.entries[1].readyAt;}
  ]) {
    change(db);
    const snapshot=structuredClone(db);
    await assert.rejects(service.finish(proof));
    assert.deepEqual(db,snapshot);
    assert.equal("keyGift" in service.screen(session),false);
    Object.assign(db,structuredClone(before));
  }
  assert.equal((await service.finish(proof)).status,"active");
  assert.ok(db.factoryBook!.entries[1].giftGrantedAt);
  assert.equal(db.powerAccounts[0].membershipPeriods?.length,1);
});

for (const sameUser of [true,false]) test("reissued physical Key preserves the old account and gifts only a new buyer, same user="+sameUser,async()=>{
  const {factory,scope,service,db,wx,samples,keys}=await adminFixture();
  const {userId,workspaceId,deviceId}=scope,admin={userId,workspaceId,deviceId};
  const batch=await factory.createCode({label:"原批",limit:1,validDays:7},admin);
  const hardwareHash=crypto.randomBytes(32).toString("hex");
  async function issue(i:number,code:string,openId:string,original?:{volumeUUID:string;digest:string;id:string}) {
    const sessionSecret=random();
    const {pairId}=await factory.redeem({code,sessionSecret});
    const ticket=random(),volumeUUID=crypto.randomUUID().toUpperCase();
    const request={volumeUUID,requestId:crypto.randomUUID(),version:"0.4.34",profile:"the-one-v1",hardwareHash,
      sourceVolumeUUID:original?.volumeUUID??crypto.randomUUID().toUpperCase(),
      digest:crypto.createHash("sha256").update(ticket).digest("hex")};
    if(original)await factory.status({pairId,sessionSecret,preflight:request.profile,hardwareHash,
      sourceVolumeUUID:original.volumeUUID,reissueDigest:original.digest,reissueDeviceId:original.id});
    const {serial}=await factory.write(sessionSecret,request,false);
    await factory.write(sessionSecret,{...request,serial},true);
    const input={...samples[i].input,ticket,volumeUUID};
    const session=await service.start(input);
    await wx(session,openId);
    const signature=sign(samples[i].key,["ONE-ACTIVATE-V1",session.activationId,input.installationId,session.nonce].join("\n"));
    const proof={activationId:session.activationId,installationId:input.installationId,signature};
    assert.equal((await service.finish(proof)).status,"active");
    const device=db.oneKeyDevices.find(d=>d.serialNumber===serial)!;
    return {serial,volumeUUID,digest:request.digest,id:device.id,owner:device.userId,proof,
      gift:!!service.screen(session).keyGift,installationId:input.installationId};
  }
  const first=await issue(0,batch.code,"wechat-user-a");
  assert.ok(first.gift);
  const prior=structuredClone(db.powerAccounts[0]);
  const grant=await factory.createReissue({serial:first.serial,expectedRevision:0},admin);
  await assert.rejects(keys.challenge(first.id,first.installationId,first.volumeUUID));
  assert.equal((await service.finish(first.proof)).status,"revoked");
  const second=await issue(1,grant.code,sameUser?"wechat-user-a":"wechat-user-b",first);
  assert.equal(second.gift,!sameUser);
  assert.equal(first.owner===second.owner,sameUser);
  assert.equal((await service.finish(second.proof)).status,"active");
  assert.deepEqual(db.powerAccounts[0],prior);
  assert.equal(db.powerAccounts.length,sameUser?1:2);
  for (const account of db.powerAccounts)assert.equal(account.membershipPeriods!.length,1);
  assert.equal(db.rechargeOrders.length,0);
  const inventory=(await factory.inventory(admin,batch.item.id)).items;
  assert.equal(inventory.length,1);
  const [next]=inventory;
  assert.equal(next.status,"active");
  assert.equal(next.replaces,first.serial);
  assert.equal((await factory.codes(admin)).items[0].activated,1);
  assert.equal(!!next.giftAlreadyGranted,sameUser);
  assert.equal(!!next.giftGrantedAt,!sameUser);
  assert.equal(db.oneKeyDevices.find(d=>d.id===first.id)!.status,"revoked");
  assert.equal(next.canReissue,false);
});
