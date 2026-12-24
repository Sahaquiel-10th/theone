import {test} from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {randomUUID} from 'node:crypto';
import express from 'express';
import {adminUsageSummaries} from './adminUsage.js';
import {storeActivity, DAY} from './productActivity.js';
import {productMetrics} from './productMetrics.js';
import {installProductMetricsRoutes} from './productMetricsRoutes.js';
import type {Database} from './types.js';
import {publicUser} from './serializers.js';

const now=Date.parse('2026-12-24T12:00:00+08:00');
const iso=(days=0)=>new Date(now-days*DAY).toISOString();
const scope={userId:'u',workspaceId:'w'},other={userId:'v',workspaceId:'z'};
function fixture(){
  const accounts=[scope,other,{userId:'admin',workspaceId:'admin-room'},{userId:'test',workspaceId:'test-room'}];
  return {
    users:accounts.map(s=>({id:s.userId,username:s.userId,enabled:true,defaultWorkspaceId:s.workspaceId,role:s.userId==='admin'?'admin':'user',analyticsExcluded:s.userId==='test',createdAt:iso(40)})),
    workspaces:accounts.map(s=>({id:s.workspaceId,status:'active',kind:'personal'})),workspaceMembers:accounts.map(s=>({...s})),
    powerAccounts:accounts.map(s=>({...s,balanceMicros:0,reservedMicros:0})),
    settings:{officialFeatures:['first','second','private'].map(id=>({id,workspaceId:id==='private'?'z':undefined,status:'approved',
      release:{id:'rid',version:2,userIds:['u']},history:[1,2].map(version=>({version,values:{name:id==='private'?'PRIVATE_NAME':id,instructions:'PRIVATE_PROMPT'}}))}))},
    oneKeyDevices:[],powerLedger:[],auditLogs:[],executionTasks:[],modelUsageRecords:[],rechargeOrders:[],chatOperations:[],conversations:[],attachments:[],retrievalLogs:[]
  } as unknown as Database;
}
function addTask(db:Database, owner:typeof scope, id:string, options:{days?:number;retry?:string;failed?:boolean;version?:number;both?:boolean}={}){
  const ts=iso(options.days),version=options.version??2;
  const key={...owner,operationId:id,conversationId:'c'+id,requestId:'r'+id};
  db.chatOperations!.push({...key,id,updatedAt:ts,createdAt:ts,status:options.failed?'failed':'completed',
    workRun:{state:options.failed?'failed':'completed',resultOutcome:options.failed?'failed':'completed',resultMessageId:'m'+id,
      skills:[{id:'first',version},{id:'second',version}],explicitSkillIds:['first'],retryOfOperationId:options.retry,
      steps:(options.both?[0,1]:[0]).map(i=>({namespace:'worker',tool:'feature_'+i,state:options.failed?'failed':'completed'}))}} as any);
  db.conversations.push({...owner,id:key.conversationId,title:'PRIVATE_TITLE',messages:[{id:'m'+id,role:'assistant',content:'PRIVATE_TEXT'}]} as any);
  return key;
}
test('a verified dispatched task is active, retries count once and isolated receipts do not expose customer content',()=>{
  const db=fixture();
  addTask(db,scope,'attempt',{failed:true});addTask(db,scope,'retry',{retry:'attempt',both:true});
  addTask(db,{userId:'admin',workspaceId:'admin-room'},'staff');
  addTask(db,{userId:'test',workspaceId:'test-room'},'test');
  addTask(db,{userId:'u',workspaceId:'z'},'forged');
  const m=productMetrics(db,now);
  assert.equal(m.summary.dau,1);assert.equal(m.summary.activated,1);
  assert.equal(m.skills.rows.length,2);
  const a=m.skills.rows.find(r=>r.id==='first')!,b=m.skills.rows.find(r=>r.id==='second')!;
  assert.equal(a.deliveries,1);assert.equal(a.runs,1);assert.equal(a.manual,1);
  assert.equal(b.automatic,1);assert.equal(b.deliveredUsers,1);assert.equal(b.visible,1);
  assert.doesNotMatch(JSON.stringify(m),/PRIVATE_/);
  db.conversations[1].workspaceId='z';
  assert.equal(productMetrics(db,now).summary.dau,0);
});
test('version cohorts use mature dates, pending and unexecuted candidate Skills never inflate delivery counts',()=>{
  const db=fixture();addTask(db,scope,'d1',{days:10,version:1});addTask(db,scope,'d2',{days:4});addTask(db,scope,'pending');
  db.chatOperations!.at(-1)!.status='pending';
  const m=productMetrics(db,now);
  assert.equal(m.summary.dau,0);
  assert.deepEqual(m.skills.rows[0].versions,[2,1]);
  assert.equal(m.skills.rows[0].repeatRate,1);
  assert.equal(m.skills.rows[0].deliveries,2);assert.equal(m.skills.rows[0].finished,2);
  assert.equal(m.skills.rows[1].runs,0);
  assert.equal(productMetrics(db,now,7).skills.rows[0].runs,2);
});
test('energy buckets conserve debits, isolate identical request ids across scopes and reconcile against unique debit ids',()=>{
  const db=fixture(),k=addTask(db,scope,'same',{both:true});
  const call={...k,id:'charge',status:'success',chargedMicros:20,costMicros:12,completedAt:iso(),featurePriceSnapshot:{id:'first',version:2}};
  db.modelUsageRecords.push(...[call,call,{...call,...other,id:'orphan',chargedMicros:2},
    {...call,id:'overhead',featurePriceSnapshot:undefined,chargedMicros:7,costMicros:undefined},
    {...call,id:'forged',workspaceId:'z',chargedMicros:500}] as any);
  const debit={...scope,id:'l',amountMicros:-20,usageRecordId:'charge',type:'usage'};
  db.powerLedger.push(debit as any,debit as any,{...debit,id:'wrong',workspaceId:'z'} as any);
  const m=productMetrics(db,now),p=m.skills.power;
  assert.equal(p.total,29);assert.equal(p.direct,20);assert.equal(p.shared,7);assert.equal(p.unassigned,2);
  assert.equal(p.unknownCost,1);assert.equal(p.matched,20);assert.equal(p.disputed,9);
  assert.equal(m.skills.rows.reduce((sum,r)=>sum+r.chargedMicros,0),20);
  assert.equal(m.users[0].chargedMicros30,27);assert.equal(m.users[1].chargedMicros30,2);
});
test('activation is distinct from completion, membership access uses actual availability, payments are split',()=>{
  const db=fixture();db.users[0].createdAt=iso(2);db.users[0].wechatBinding={workspaceId:'w',subjectHash:'SECRET',linkedAt:iso(2)};
  for(const id of ['k1','k2']){
    db.oneKeyDevices.push({...scope,id} as any);
    db.auditLogs.push({id,actorUserId:'u',workspaceId:'w',action:'one-key.activated',targetId:id,createdAt:iso(2)} as any);
  }
  const before=productMetrics(db,now);assert.equal(before.summary.activatedDevices,2);assert.equal(before.summary.activatedUsers,1);
  assert.equal(before.summary.wechat,1);assert.equal(before.summary.activated,0);
  addTask(db,scope,'d1',{days:1.5});
  db.powerAccounts[0].membershipPeriods=[{startsAt:iso(3),endsAt:iso(-3),remainingMicros:20e6,id:'p'} as any];
  for(const kind of ['key','membership'])db.rechargeOrders.push({...scope,id:kind,status:'paid',payment:{state:'paid',transactionId:kind},paidAt:iso(1),product:{kind},amountCny:99} as any);
  const m=productMetrics(db,now);assert.equal(m.summary.delivery24.rate,1);assert.equal(m.users[0].availableMicros,20e6);
  assert.equal(m.summary.lowBalance,0);assert.equal(m.summary.rechargeCny30,0);assert.equal(m.summary.membershipCny30,99);assert.equal(m.summary.keyCny30,99);
});
test('visits are merged across tabs and days, scoped, bounded and absent from the account projection',()=>{
  const db=fixture(),event={eventId:randomUUID(),kind:'open' as const,featureId:'first'};
  assert.equal(storeActivity(db,other,event,now),false);
  assert.equal(storeActivity(db,{...scope,workspaceId:'z'},event,now),false);
  assert.equal(storeActivity(db,scope,{...event,featureId:'private'},now),false);
  assert.equal(storeActivity(db,scope,event,now-3600000),true);
  storeActivity(db,scope,event,now-3500000);storeActivity(db,scope,{eventId:randomUUID(),kind:'visit'},now-3400000);
  storeActivity(db,scope,{...event,eventId:randomUUID(),kind:'select'},now);
  const m=productMetrics(db,now);assert.equal(m.summary.visits30,2);assert.equal(m.summary.visitors30,1);assert.equal(m.summary.dau,0);
  assert.equal(m.skills.rows[0].opens,1);assert.equal(m.skills.rows[0].selections,1);
  assert.equal('productActivity' in publicUser(db.users[0]),false);
  for(let n=1;n<70;n++)storeActivity(db,scope,{eventId:randomUUID(),kind:'visit'},now+n*DAY);
  assert.equal(db.users[0].productActivity!.days.length,31);assert.equal(db.users[0].productActivity!.recent.length,64);
});
test('visit endpoint binds authenticated user, rejects extra fields, invalid scope, disabled membership and unauthorized features',async t=>{
  const db=fixture(),app=express();app.use(express.json());
  installProductMetricsRoutes(app,[(req,res)=>{res.sendStatus(403);}],{read:async()=>db,mutate:async fn=>fn(db)},[(req,res,next)=>{
    if(!req.headers['x-key']){res.sendStatus(428);return;}req.user=db.users[0];req.workspaceId='w';next();
  }]);
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close()});
  const post=(body:unknown,auth=true)=>fetch('http://127.0.0.1:'+(server.address() as any).port+'/api/me/product-activity',{method:'POST',body:JSON.stringify(body),headers:{'content-type':'application/json',...(auth?{'x-key':'yes'}:{})}}).then(r=>r.status);
  const data={eventId:randomUUID(),kind:'open',featureId:'first'};
  assert.equal(await post(data,false),428);assert.equal(await post({...data,workspaceId:'z'}),400);
  assert.equal(await post({...data,text:'PRIVATE'}),400);assert.equal(await post({...data,featureId:'private'}),403);
  assert.equal(await post(data),204);assert.equal(await post(data),204);
  assert.equal(db.users[0].productActivity!.days[0].skills[0].opens,1);
  db.workspaceMembers[0].status='disabled';assert.equal(await post(data),403);
});
test('last seven calendar days cannot include eight dates',()=>{
  const db=fixture();
  for(let n=0;n<=7;n++)db.modelUsageRecords.push({...scope,id:'f'+n,createdAt:iso(n),status:'failed'} as any);
  assert.equal(adminUsageSummaries(db,now).find(u=>u.userId==='u')!.activeDays7d,7);
  assert.equal(productMetrics(db,now).summary.dau,0);
});
test('direct coordinator replies require a linked successful call and an exact final receipt, not a dispatch acknowledgement',()=>{
  const db=fixture(),k=addTask(db,scope,'coordinator');
  const op=db.chatOperations![0];delete op.workRun;op.assistantMessageId='mcoordinator';db.conversations[0].coordinatorMain=true;
  assert.equal(productMetrics(db,now).summary.dau,0);
  db.modelUsageRecords.push({...k,id:'billing',status:'success',activity:'coordinator',completedAt:iso()} as any);
  assert.equal(productMetrics(db,now).summary.dau,1);
  op.dispatchedTaskId='waiting';assert.equal(productMetrics(db,now).summary.dau,0);
  delete op.dispatchedTaskId;op.failure={code:'account_unavailable',stage:'accepting',outcome:'unknown'};
  assert.equal(productMetrics(db,now).summary.dau,0);
});
