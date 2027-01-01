import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {once} from 'node:events';
import express,{type RequestHandler} from 'express';
import type {Database} from './types.js';
import {activationReserved,assignSerial,configureSeller,invoiceable,recordReferralActivation,recordSale,registerSeller,resolveSeller,stamp} from './referrals.js';
import {closeDue,project,releaseHardware,reviewStatement,settlementBatch,totals} from './referralStatements.js';
import {installReferralRoutes,ownReport,salesReport} from './referralRoutes.js';
import {requireRole} from './middleware.js';

const now=Date.parse('2026-12-21T09:00:00+08:00');
const jan=Date.parse('2027-01-05T00:00:00+08:00');
const feb=Date.parse('2027-02-05T00:00:00+08:00');
const appId='test-wx',subject=(id:string)=>crypto.createHash('sha256').update(JSON.stringify(['wx',appId,'wx-user-'+id])).digest('hex');
const grants=['TEST-A','TEST-B','TEST-C','TEST-D'].map(serial=>({serial}));
function base(){
  const users=['sales','other','buyer','friend','boss'].map((id,i)=>({id,oneNumber:String(100000100+i),enabled:true,
    role:id==='boss'?'admin':'user',defaultWorkspaceId:'w'+id,wechatBinding:{workspaceId:'w'+id,subjectHash:subject(id),linkedAt:stamp(now)}}));
  const db={users,oneKeyDevices:[],workspaceMembers:users.map(u=>({workspaceId:u.defaultWorkspaceId,userId:u.id,role:'owner'})),
    workspaces:users.map(u=>({id:u.defaultWorkspaceId,status:'active'})),auditLogs:[],modelUsageRecords:[],powerLedger:[],
    powerAccounts:users.map(u=>({userId:u.id,workspaceId:u.defaultWorkspaceId,balanceMicros:0})),rechargeOrders:[]} as unknown as Database;
  const [sales,other,buyer,friend]=db.users;
  const a=registerSeller(db,sales,now),b=registerSeller(db,other,now);
  const order={orderNo:'ORDER-001',unitCents:[39900,39900],rateBps:500,code:a.code,paidAt:stamp(now+100),status:'delivered'};
  return {db,a,b,buyer,friend,order,sales,other};
}
test('seller code is stable, tied to exact workspace; rates are server-side, integer bps and at most 30%',()=>{
  const {db,a,b,sales}=base();
  assert.notEqual(a.code,b.code);
  assert.equal(registerSeller(db,sales,now).code,a.code);
  assert.equal(resolveSeller(db,subject('sales'),a.code).self,true);
  assert.equal(resolveSeller(db,subject('other'),a.code).self,false);
  const p={oneNumber:sales.oneNumber,active:true,rateBps:3000};
  for(const rateBps of [-1,1.5,3001,'200',null])assert.throws(()=>configureSeller(db,{...p,rateBps},now));
  configureSeller(db,p,now);
  assert.equal(resolveSeller(db,subject('other'),a.code).rateBps,3000);
  db.workspaceMembers[0].status='disabled';
  assert.throws(()=>ownReport(db,sales,now));assert.throws(()=>resolveSeller(db,subject('other'),a.code));
});
test('one buyer gifting two units, different sellers on repeat, and duplicate callbacks cannot redirect original earnings',()=>{
  const {db,a,b,sales,other,friend,buyer,order}=base();
  const row=recordSale(db,subject('buyer'),order,now+100);
  configureSeller(db,{oneNumber:sales.oneNumber,active:true,rateBps:3000},now+200);
  assert.equal(recordSale(db,subject('buyer'),order,now+300),row);
  assert.equal(row.rateBps,500);
  for(const data of [{code:b.code},{unitCents:[1,1]},{rateBps:3000},{code:'unknown'}])
    assert.throws(()=>recordSale(db,subject('buyer'),{...order,...data},now+300));
  assert.throws(()=>recordSale(db,subject('sales'),{...order,orderNo:'SELF-001'},now+302));
  assert.throws(()=>recordSale(db,subject('friend'),order,now+303));
  assert.equal(db.referralBook!.bindings.length,0);
  const pair=(item:number,serial:string)=>assignSerial(db,{orderNo:order.orderNo,item,serial},now+400,grants);
  assert.throws(()=>pair(1,'absent'));pair(1,'TEST-A');pair(1,'TEST-A');
  assert.throws(()=>pair(2,'TEST-A'));assert.throws(()=>releaseHardware(db,{orderNo:row.orderNo,confirm:true},now+450));
  pair(2,'TEST-B');
  recordReferralActivation(db,'TEST-A',friend,stamp(now+500));
  recordReferralActivation(db,'TEST-A',buyer,stamp(now+500));
  recordReferralActivation(db,'TEST-B',buyer,stamp(now+500));
  assert.equal(db.referralBook!.bindings.length,2);
  assert.deepEqual(db.referralBook!.bindings.map(b=>b.userId),[friend.id,buyer.id]);
  assert.equal(project(db,now+550).lines.size,0);
  releaseHardware(db,{orderNo:row.orderNo,confirm:true},now+600);
  const second=recordSale(db,subject('friend'),{...order,orderNo:'SECOND-01',code:b.code,unitCents:[10000]},now+700);
  assignSerial(db,{orderNo:second.orderNo,item:1,serial:'TEST-C'},now+800,grants);
  recordReferralActivation(db,'TEST-C',friend,stamp(now+900));
  releaseHardware(db,{orderNo:second.orderNo,confirm:true},now+1000);
  assert.deepEqual(db.referralBook!.bindings.map(b=>b.sellerId),[a.userId,a.userId]);
  assert.equal(ownReport(db,sales,now+1100).totalCents,3990);
  assert.equal(ownReport(db,other,now+1100).totalCents,500);
  assert.ok(!JSON.stringify(ownReport(db,sales,now+1100)).includes('TEST-A'));
  assert.ok(!JSON.stringify(salesReport(db,now+1100,grants)).includes(subject('buyer')));
});
test('monthly statements close only once on Beijing 5th; adjustments net once and require verified receipts',()=>{
  const {db,order,sales}=base();
  const sync=(p:object,t:number)=>recordSale(db,subject('buyer'),{...order,...p,syncRevision:t},t);
  const o=sync({},now+200);
  for(const [i,g] of grants.slice(0,2).entries())assignSerial(db,{orderNo:o.orderNo,item:i+1,serial:g.serial},now+300,grants);
  releaseHardware(db,{orderNo:o.orderNo,confirm:true},now+400);
  assert.equal(closeDue(db,jan-1),0);assert.equal(closeDue(db,jan),1);assert.equal(closeDue(db,jan+1),0);
  const bill=db.referralBook!.statements[0];
  assert.equal(totals(bill.lines).totalCents,3990);
  const act=(status:string,props:object={})=>reviewStatement(db,{userId:sales.id,month:'2026-12',status,...props},'boss',feb+10);
  assert.throws(()=>act('paid'));sync({status:'refunding'},jan+100);
  assert.throws(()=>act('reviewed'));assert.ok(activationReserved(db,'TEST-A'));
  sync({refundCents:[0,39900]},jan+200);sync({status:'refunding'},jan+150);
  assert.equal(o.status,'delivered');assert.equal(invoiceable(o.units[1]),0);
  assert.ok(activationReserved(db,'TEST-B'));assert.ok(!activationReserved(db,'TEST-A'));
  assert.throws(()=>act('reviewed'));sync({refundCents:[0,39900]},jan+300);
  assert.equal(closeDue(db,feb),1);assert.equal(closeDue(db,feb),0);
  assert.equal(db.referralBook!.statements.length,2);
  assert.equal(settlementBatch(db,bill).netCents,1995);
  const data={netCents:1995,months:'2026-12,2027-01'};
  assert.throws(()=>act('reviewed'));act('reviewed',data);
  const receipt={...data,receipt:'unique-receipt',confirm:true};
  assert.throws(()=>act('paid',receipt));
  reviewStatement(db,{...data,status:'reviewed',userId:sales.id,month:'2027-01'},'boss',feb+10);
  assert.throws(()=>act('paid',data));act('paid',receipt);act('paid',receipt);
  assert.ok(db.referralBook!.statements.every(s=>s.status==='paid'));
  assert.throws(()=>act('held'));
  assert.equal(ownReport(db,sales,feb+50).totalCents,1995);
});
async function wechatGateway(t:import('node:test').TestContext,db:Database){
  const store={read:async()=>db,mutate:async<T>(fn:(d:Database)=>T)=>{const copy=structuredClone(db);const v=fn(copy);Object.assign(db,copy);return v;}};
  const key=crypto.generateKeyPairSync('ed25519');
  const verificationKey=key.publicKey.export({format:'der',type:'spki'}).toString('base64');
  const auth:RequestHandler=(req,res,next)=>{
    req.user=db.users.find(u=>u.id===req.get('actor'));req.workspaceId=req.get('workspace')||req.user?.defaultWorkspaceId;
    if(!req.user){res.sendStatus(401);return;}next();
  };
  const app=express();app.use(express.json());
  installReferralRoutes(app,[auth,requireRole('admin')],[auth],store,{appId,verificationKey,grants},()=>now+900);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port+'/api/';
  const post=(path:string,data:unknown,headers:Record<string,string>={})=>fetch(url+path,{method:'POST',headers:{...headers,'content-type':'application/json'},body:JSON.stringify(data)});
  function signed(action:string,payload:object={},openId='wx-user-buyer',timestamp=now){
    const requestId=crypto.randomBytes(16).toString('hex');
    const body={action,appId,openId,payload,timestamp,requestId};
    const msg=JSON.stringify(['ONE-REFERRAL-V1',action,appId,openId,payload,timestamp,requestId]);
    const headers={'X-ONE-Signature':crypto.sign(null,Buffer.from(msg),key.privateKey).toString('base64url')};
    return {body,headers};
  }
  return {post,signed,url};
}

test('signed shop orders accept 999 units with itemised refunds and keep the buyer, rate and last unit intact',async t=>{
  const {db,order,sales,other}=base();
  const {post,signed}=await wechatGateway(t,db);
  const route='referrals/wechat';
  const unitCents=Array(999).fill(39900);
  const send=async(payload:object,openId?:string)=>{
    const w=signed('order',{...order,unitCents,...payload},openId);
    return (await post(route,w.body,w.headers)).status;
  };
  assert.equal(await send({unitCents:[...unitCents,39900]}),400);
  assert.equal(await send({padding:'x'.repeat(20*1024)}),400);
  assert.equal(db.referralBook!.orders.length,0);
  assert.equal(await send({syncRevision:1}),200);
  assert.equal(await send({syncRevision:2},'wx-user-other'),409);
  assert.equal(await send({syncRevision:2,refundCents:[0]}),400);
  releaseHardware(db,{orderNo:order.orderNo,orderOnly:true,confirm:true},now+901);
  assert.equal(ownReport(db,sales,now+902).totalCents,999*1995);
  const refundCents=Array(999).fill(39900);
  refundCents[998]=0;
  assert.equal(await send({syncRevision:2,refundCents}),200);
  assert.equal(await send({syncRevision:2,refundCents}),200);
  const report=salesReport(db,now+903,grants);
  assert.equal(report.orders.length,1);
  assert.equal(report.orders[0].units.length,999);
  assert.equal(report.orders[0].units[997].netCents,0);
  assert.equal(report.orders[0].units[998].item,999);
  assert.equal(report.orders[0].units[998].netCents,39900);
  assert.equal(ownReport(db,sales,now+903).totalCents,1995);
  assert.equal(ownReport(db,other,now+903).totalCents,0);
  assert.equal(await send({syncRevision:3,status:'refunded'}),200);
  assert.equal(ownReport(db,sales,now+904).totalCents,0);
  const oversized=signed('mine',{padding:'x'.repeat(8192)});
  assert.equal((await post(route,oversized.body,oversized.headers)).status,400);
});

test('raising the shop limit leaves offline orders capped at 100 units',()=>{
  const {db,order}=base();
  const manual=(n:number)=>recordSale(db,subject('buyer'),{...order,unitCents:Array(n).fill(39900)},now+100,'manual');
  assert.throws(()=>manual(101),/每件实收金额/);
  assert.equal(manual(100).units.length,100);
});

test('signed WeChat device list only shows Keys belonging to the linked personal owner, without sales or order effects',async t=>{
  const {db,buyer,friend}=base();
  delete db.referralBook;
  buyer.analyticsExcluded=true;
  const device={id:'original',serialNumber:'ONE-USB-1000',userId:buyer.id,workspaceId:buyer.defaultWorkspaceId,
    publicKey:'not-for-wechat',status:'active' as const,createdAt:stamp(now),lastUsedAt:stamp(now+1)};
  db.oneKeyDevices.push(
    {...device,id:'lost',serialNumber:'OLD',status:'revoked',accessScope:'personal',revokedAt:stamp(now+2)},
    {...device,id:'returned',serialNumber:'RETURNED',status:'revoked',accessScope:'personal',
      revokedAt:stamp(now+2),returnedToStockAt:stamp(now+3)},
    device,{...device,id:'elsewhere',serialNumber:'PRIVATE-A',workspaceId:friend.defaultWorkspaceId},
    {...device,id:'someone',serialNumber:'PRIVATE-B',userId:friend.id});
  const {post,signed}=await wechatGateway(t,db);
  const route='referrals/wechat';
  const ask=async(payload:object={},openId?:string)=>{
    const w=signed('devices',payload,openId);
    return (await post(route,w.body,w.headers)).json();
  };
  const original=structuredClone(db);
  const w=signed('devices');
  assert.equal((await post(route,{...w.body,openId:'wx-user-friend'},w.headers)).status,403);
  const response=await post(route,w.body,w.headers);
  assert.match(response.headers.get('cache-control')||'',/no-store/);
  assert.deepEqual(await response.json(),{oneNumber:buyer.oneNumber,devices:[
    {serialNumber:'ONE-USB-1000',status:'active',createdAt:stamp(now),lastUsedAt:stamp(now+1)},
    {serialNumber:'OLD',status:'revoked',createdAt:stamp(now),lastUsedAt:stamp(now+1),revokedAt:stamp(now+2)}
  ]});
  assert.equal((await post(route,w.body,w.headers)).status,403);
  assert.deepEqual(await ask({},'wx-user-friend'),{oneNumber:friend.oneNumber,devices:[]});
  assert.deepEqual(await ask({userId:friend.id,workspaceId:friend.defaultWorkspaceId}),{error:'INVALID_REQUEST'});
  assert.deepEqual(db,original);
  const denied={error:'NOT_LINKED'};
  assert.deepEqual(await ask({},'unbound-wechat'),denied);
  friend.wechatBinding!.subjectHash=subject('buyer');
  assert.deepEqual(await ask(),denied);
  friend.wechatBinding!.subjectHash=subject('friend');
  buyer.wechatBinding!.workspaceId=friend.defaultWorkspaceId;
  assert.deepEqual(await ask(),denied);
  buyer.wechatBinding!.workspaceId=buyer.defaultWorkspaceId;
  buyer.enabled=false;
  assert.deepEqual(await ask(),denied);
  buyer.enabled=true;
  db.workspaceMembers.find(m=>m.userId===buyer.id)!.status='disabled';
  assert.deepEqual(await ask(),denied);
});

test('wechat gateway authenticates actor and action, rejects replay, arbitrary orders, stale edit or another workspace',async t=>{
  const {db,sales,order}=base();
  const {post,signed,url}=await wechatGateway(t,db);
  const route='referrals/wechat',w=signed('order',order);
  assert.equal((await post(route,w.body)).status,403);
  assert.equal((await post(route,{...w.body,openId:'another-person'},w.headers)).status,403);
  assert.equal((await post(route,w.body,w.headers)).status,200);
  assert.equal((await post(route,w.body,w.headers)).status,403);
  const mine=signed('mine',{userId:sales.id});
  const response=await (await post(route,mine.body,mine.headers)).json();
  assert.notEqual(response.code,order.code);assert.deepEqual(response.bills,[]);
  const stale=signed('mine',{},undefined,now-90000);
  assert.equal((await post(route,stale.body,stale.headers)).status,403);
  assert.equal((await post('me/referrals',{}, {actor:'sales',workspace:'wother'})).status,400);
  assert.equal((await fetch(url+'admin/referrals')).status,401);
  assert.equal((await fetch(url+'admin/referrals',{headers:{actor:'sales'}})).status,403);
  const p={action:'assign',orderNo:order.orderNo,serial:'TEST-A',item:1,revision:db.referralBook!.revision};
  assert.equal((await post('admin/referrals',p,{actor:'other'})).status,403);
  assert.equal((await post('admin/referrals',p,{actor:'boss'})).status,200);
  assert.equal((await post('admin/referrals',{...p,item:2},{actor:'boss'})).status,409);
  assert.ok(!JSON.stringify(db).includes('wx-user-buyer'));
});

test('offline order data is minimised, subject remains unbound until activation, serial change retires only the original unactivated device',async()=>{
  const {manualSale,refundOffline,confirmOffline}=await import('./referrals.js');
  const {db,a,buyer,sales}=base();
  const p={orderNo:'OFF-123456',code:a.code,buyerReference:'BUYER-TEMP-001',paidAt:stamp(now+10),unitCents:[39900],confirm:true};
  assert.throws(()=>manualSale(db,{...p,buyerReference:sales.oneNumber},now+20));
  assert.throws(()=>manualSale(db,{...p,confirm:false},now+20));
  manualSale(db,p,now+20);assert.throws(()=>manualSale(db,p,now+20));
  assert.equal(JSON.stringify(db).includes(p.buyerReference),false);
  assert.throws(()=>confirmOffline(db,p,now+20));
  const target={orderNo:p.orderNo,item:1};
  assignSerial(db,{...target,serial:'TEST-A'},now+100,grants);
  assignSerial(db,{...target,serial:'TEST-B',previous:'TEST-A'},now+200,grants);
  assert.equal(activationReserved(db,'TEST-A'),true);assert.equal(activationReserved(db,'TEST-B'),false);
  recordReferralActivation(db,'TEST-B',buyer,stamp(now+230));
  assert.throws(()=>assignSerial(db,{...target,serial:'TEST-C',previous:'TEST-B'},now+250,grants));
  confirmOffline(db,p,now+260);releaseHardware(db,p,now+290);
  const ref={...target,reference:'REF-00001',cents:10000,confirm:true};
  refundOffline(db,ref,now+300);refundOffline(db,ref,now+300);
  assert.throws(()=>refundOffline(db,{...ref,cents:200},now+310));
  const before=structuredClone(db);
  const prev=ownReport(db,sales,jan-1);
  assert.equal(prev.bills[0].month,'2026-12');assert.equal(prev.totalCents,1495);
  assert.deepEqual(db,before);
  assert.equal(closeDue(db,jan),1);assert.equal(ownReport(db,sales,jan+1).totalCents,1495);
});

test('sales without a Key can settle hardware after delivery without binding an account or changing a legacy order',async()=>{
  const {manualSale,confirmOffline,refundOffline}=await import('./referrals.js');
  const {db,order,sales}=base();
  const online=recordSale(db,subject('buyer'),order,now+100);
  const receipt={orderNo:order.orderNo,orderOnly:true,confirm:true};
  assert.throws(()=>releaseHardware(db,{...receipt,confirm:false},now+110));
  releaseHardware(db,receipt,now+120);
  assert.ok(online.orderOnly);
  assert.throws(()=>assignSerial(db,{...receipt,item:1,serial:'TEST-A'},now+130,grants));
  const offline={orderNo:'OFF-NEW01',buyerReference:'BUYER-001',unitCents:[39900],code:order.code,
    paidAt:stamp(now+110),orderOnly:true,confirm:true};
  manualSale(db,offline,now+150);
  assert.throws(()=>releaseHardware(db,offline,now+160));
  confirmOffline(db,offline,now+170);
  releaseHardware(db,offline,now+180);
  const calc=()=>totals(project(db,now+300).lines.get(sales.id)??[]);
  assert.equal(calc().hardwareCents,3*1995);
  refundOffline(db,{...offline,item:1,cents:39900,reference:'REF-NEW01'},now+200);
  assert.equal(calc().hardwareCents,2*1995);
  assert.equal(calc().powerCents,0);
  assert.deepEqual(db.referralBook!.bindings,[]);
  assert.equal(db.oneKeyDevices.length,0);
  const mixed=recordSale(db,subject('buyer'),{...order,orderNo:'OTHER-001'},now+220);
  assignSerial(db,{orderNo:mixed.orderNo,item:1,serial:'TEST-A'},now+230,grants);
  assert.throws(()=>releaseHardware(db,{...receipt,orderNo:mixed.orderNo},now+250));
});
