import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import type {Database} from './types.js';
import {applyPowerControl,powerControlPreview,installAdminPowerControls} from './adminPowerControls.js';
import {chargePower,availablePowerMicros} from './powerBilling.js';
const fixture=()=>({users:[{id:'admin',role:'admin',enabled:true,defaultWorkspaceId:'wa',username:'admin'},{id:'b',role:'user',enabled:true,defaultWorkspaceId:'wb',username:'B'}],workspaces:[{id:'wa',status:'active'},{id:'wb',status:'active'}],workspaceMembers:[{workspaceId:'wa',userId:'admin'},{workspaceId:'wb',userId:'b'}],powerAccounts:[{id:'a',userId:'admin',workspaceId:'wa',balanceMicros:14e6,paidBalanceMicros:7e6,reservedMicros:1e6,powerHolds:[{id:'inflight',walletMicros:0,periods:[{id:'current',amountMicros:1e6}]}],membershipPeriods:[{id:'current',grantedMicros:20e6,remainingMicros:8e6,startsAt:new Date(Date.now()-60000).toISOString(),endsAt:new Date(Date.now()+86400000).toISOString()},{id:'future',grantedMicros:20e6,remainingMicros:20e6,startsAt:new Date(Date.now()+86400000).toISOString(),endsAt:new Date(Date.now()+2*86400000).toISOString()}]},{id:'b',userId:'b',workspaceId:'wb',balanceMicros:3e6}],settings:{},auditLogs:[],powerLedger:[],chatOperations:[{workspaceId:'wa',userId:'admin',workRun:{state:'failed',unconfirmedProtection:true}}]} as unknown as Database);
test('gift requires admin, exact owned workspace and reason; retries cannot duplicate or retarget credits',()=>{
 const db=fixture(),before=structuredClone(db.powerAccounts[0]);
 const input={kind:'gift' as const,operationId:'gift-test-operation-001',power:2.5,title:'故障补偿'};
 assert.throws(()=>applyPowerControl(db,'b','admin',input),/管理员/);
 const result=applyPowerControl(db,'admin','b',input);assert.equal(db.powerAccounts[1].balanceMicros,5.5e6);assert.deepEqual(db.powerAccounts[0],before);
 assert.deepEqual(applyPowerControl(db,'admin','b',input),result);assert.equal(db.powerLedger.length,1);assert.equal(db.auditLogs.length,1);
 const restarted=JSON.parse(JSON.stringify(db)) as Database;assert.deepEqual(applyPowerControl(restarted,'admin','b',input),result);assert.equal(restarted.powerAccounts[1].balanceMicros,5.5e6);assert.equal(restarted.powerLedger.length,1);
 assert.throws(()=>applyPowerControl(db,'admin','admin',input),/不一致/);
 assert.throws(()=>applyPowerControl(db,'admin','b',{...input,power:3}),/不一致/);
 assert.throws(()=>applyPowerControl(db,'admin','b',{...input,operationId:'new-gift-operation-01',title:''}),/备注/);
 db.workspaceMembers=db.workspaceMembers.filter(m=>m.userId!=='b');assert.throws(()=>powerControlPreview(db,'admin','b'),/账号或空间/);
});
test('reset restores current allowance only, preserves holds and settles the original in-flight request once',()=>{
 const db=fixture(),a=db.powerAccounts[0],before=structuredClone(db),input={kind:'reset' as const,operationId:'reset-test-operation-01',periodId:'current',expectedRemainingMicros:8e6,expectedGrantedMicros:20e6};
 const result=applyPowerControl(db,'admin','admin',input);assert.equal(result.amountMicros,12e6);assert.equal(a.membershipPeriods![0].remainingMicros,20e6);assert.equal(availablePowerMicros(db,'wa','admin'),33e6);
 assert.deepEqual(a.powerHolds,before.powerAccounts[0].powerHolds);assert.equal(a.reservedMicros,1e6);assert.equal(a.balanceMicros,14e6);assert.equal(a.paidBalanceMicros,7e6);
 assert.deepEqual(a.membershipPeriods![1],before.powerAccounts[0].membershipPeriods![1]);assert.equal(a.membershipPeriods![0].endsAt,before.powerAccounts[0].membershipPeriods![0].endsAt);assert.deepEqual(db.chatOperations,before.chatOperations);assert.deepEqual(db.powerAccounts[1],before.powerAccounts[1]);
 assert.deepEqual(applyPowerControl(db,'admin','admin',input),result);assert.equal(db.powerLedger.length,1);
 chargePower(db,{workspaceId:'wa',userId:'admin',amountMicros:500000,modelId:'m',usageRecordId:'test',title:'settle',holdId:'inflight'});assert.equal(a.membershipPeriods![0].remainingMicros,19.5e6);assert.equal(a.reservedMicros,0);
 assert.throws(()=>applyPowerControl(db,'admin','admin',{...input,operationId:'stale-reset-operation-1'}),/已变化/);
});
test('admin routes reject ordinary users and forged browser workspace; reset previews are exact and stale-safe',async t=>{
 const db=fixture(),app=express();app.use(express.json());
 const admin:express.RequestHandler=(req,res,next)=>{if(req.headers.authorization!=='admin'){res.sendStatus(403);return;}req.user={id:'admin'} as any;next();};
 installAdminPowerControls(app,[admin],{read:async()=>db,mutate:async fn=>fn(db)});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});const base=`http://127.0.0.1:${(server.address() as any).port}`;
 assert.equal((await fetch(base+'/api/admin/users/admin/power-controls')).status,403);
 const preview=await(await fetch(base+'/api/admin/users/admin/power-controls?workspaceId=wb',{headers:{authorization:'admin'}})).json() as any;assert.equal(preview.workspaceId,'wa');assert.equal(preview.current.reservedMicros,1e6);
 const body={operationId:'http-reset-operation-1',periodId:'current',expectedRemainingMicros:8e6,expectedGrantedMicros:20e6,workspaceId:'wb',userId:'b'};
 const send=()=>fetch(base+'/api/admin/users/admin/reset-membership',{method:'POST',headers:{authorization:'admin','content-type':'application/json'},body:JSON.stringify(body)});
 assert.equal((await send()).status,200);assert.equal((await send()).status,200);assert.equal(db.powerAccounts[1].balanceMicros,3e6);assert.equal(db.powerLedger.length,1);
});

test('the account list, gift confirmation, and personal ledger agree on spendable power without charging a hold twice',async()=>{
 const {adminWallet,personalLedger}=await import('./adminPowerControls.js');
 const db=fixture(),user=db.users[0],a=db.powerAccounts[0];
 a.balanceMicros=0;a.paidBalanceMicros=0;a.reservedMicros=3e6;
 a.membershipPeriods![0].tier='standard';
 a.membershipPeriods![0].grantedMicros=40e6;
 a.membershipPeriods![0].remainingMicros=20e6;
 a.powerHolds![0].periods[0].amountMicros=3e6;
 const before=adminWallet(db,user);
 assert.equal(before.kind,'personal');
 assert.equal(before.availableMicros,17e6);
 assert.equal(before.heldMicros,3e6);
 assert.equal(powerControlPreview(db,'admin','admin').availableMicros,17e6);
 const input={kind:'gift' as const,operationId:'gift-idempotent-operation-001',power:10,title:'公测补偿',expectedWorkspaceId:'wa'};
 assert.throws(()=>applyPowerControl(db,'admin','admin',{...input,expectedWorkspaceId:'wb'}),/空间已变化/);
 const receipt=applyPowerControl(db,'admin','admin',input);
 assert.equal(receipt.availableBeforeMicros,17e6);
 assert.equal(receipt.availableAfterMicros,27e6);
 assert.equal(receipt.afterMicros,10e6);
 assert.equal(a.membershipPeriods![0].remainingMicros,20e6);
 assert.deepEqual(applyPowerControl(db,'admin','admin',input),receipt);
 const rows=personalLedger(db,'admin','admin','gift',1);
 assert.equal(rows.total,1);
 assert.equal(rows.items[0].id,receipt.entryId);
 assert.equal(rows.items[0].remark,'公测补偿');
 assert.equal(rows.items[0].batch,false);
 assert.equal(availablePowerMicros(db,'wa','admin'),27e6);
 // Retained holds against a previous month must not reduce the next month twice.
 a.powerHolds![0].periods[0].id='expired';
 const later=adminWallet(db,user);
 assert.equal(later.kind,'personal');
 assert.equal(later.heldMicros,0);
 assert.equal(later.availableMicros,30e6);
 assert.deepEqual(applyPowerControl(db,'admin','admin',input),receipt);
});

test('individual ledger filters trusted owner before paging and never includes company, foreign or private rows',async()=>{
 const {adminWallet,personalLedger}=await import('./adminPowerControls.js');
 const db=fixture();
 for(let i=0;i<214;i++)db.powerLedger.push({
   id:'entry-'+i,userId:'b',workspaceId:'wb',type:i===0?'gift':'usage',title:i===0?'批次补偿':'private usage content',
   amountMicros:i===0?1e6:-2,createdAt:new Date(Date.now()-500000+i).toISOString(),balanceBeforeMicros:1,balanceAfterMicros:2,
   usageRecordId:'owner-only',...(i===0?{batchId:'batch-a',createdByUserId:'admin'}:{})
 });
 db.powerLedger.push({...db.powerLedger[0],workspaceId:'wa',id:'foreign-1'},{...db.powerLedger[0],userId:'admin',id:'foreign-2'});
 const first=personalLedger(db,'admin','b','all',1);
 assert.equal(first.total,214);assert.equal(first.items.length,12);
 assert.equal(first.items[0].id,'entry-213');
 assert.doesNotMatch(JSON.stringify(first),/foreign-|owner-only|private usage content/);
 const gift=personalLedger(db,'admin','b','gift',1);
 assert.equal(gift.total,1);assert.equal(gift.items[0].id,'entry-0');assert.equal(gift.items[0].batch,true);
 assert.equal(personalLedger(db,'admin','b','all',18).items.at(-1)?.id,'entry-0');
 assert.throws(()=>personalLedger(db,'b','b','all',1),/管理员/);
 assert.throws(()=>personalLedger(db,'admin','b','wrong',1),/无效/);
 db.workspaces[1].kind='company';
 assert.deepEqual(adminWallet(db,db.users[1]),{kind:'company'});
 assert.throws(()=>personalLedger(db,'admin','b','all',1),/企业/);
 db.workspaces[1].kind='personal';db.workspaceMembers[1].status='disabled';
 assert.equal(adminWallet(db,db.users[1]).kind,'unavailable');
 assert.throws(()=>personalLedger(db,'admin','b','all',1),/账号或空间/);
});

test('administrator ledger API scopes to the target rather than browser user and workspace parameters',async t=>{
 const db=fixture(),app=express();app.use(express.json());
 applyPowerControl(db,'admin','b',{kind:'gift',operationId:'credit-to-b-test-01',power:1,title:'测试额度'});
 const admin:express.RequestHandler=(req,res,next)=>{if(req.headers.authorization!=='admin'){res.sendStatus(403);return;}req.user={id:'admin'} as any;next();};
 installAdminPowerControls(app,[admin],{read:async()=>db,mutate:async fn=>fn(db)});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
 const url='http://127.0.0.1:'+(server.address() as import('node:net').AddressInfo).port+'/api/admin/users/b/power-ledger?workspaceId=wa&userId=admin';
 assert.equal((await fetch(url)).status,403);
 const response=await fetch(url,{headers:{authorization:'admin'}});
 assert.equal(response.headers.get('cache-control'),'no-store');
 const data=await response.json() as {workspaceId:string;userId:string;total:number};
 assert.equal(data.workspaceId,'wb');assert.equal(data.userId,'b');assert.equal(data.total,1);
});
