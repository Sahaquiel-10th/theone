import assert from "node:assert/strict";
import crypto from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import express from "express";
import { OneActivation } from "./oneActivation.js";
import { installActivationRoutes } from "./oneActivationRoutes.js";
import { OneKeyService } from "./oneKeyService.js";
import { prepareOneNumbers } from "./oneNumbers.js";
import { publicUser } from "./serializers.js";
import { identityAccess } from "./enterprisePolicy.js";
import type { Database } from "./types.js";

const random = (n=32)=>crypto.randomBytes(n).toString("base64url");
const sign = (key:crypto.KeyObject,data:string|Buffer)=>crypto.sign(null,Buffer.from(data),key).toString("base64url");

function fixture() {
  const db={users:[],workspaceMembers:[],workspaces:[],oneKeyDevices:[],powerAccounts:[],auditLogs:[],
    deviceChallenges:[],oneTimeLoginCodes:[],rechargeOrders:[]} as unknown as Database;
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
  return {db,service,make,start,request,wx,samples,keys:new OneKeyService(store),tick:(n:number)=>{at+=n;}};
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
