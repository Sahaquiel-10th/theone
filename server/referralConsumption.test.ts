import assert from 'node:assert/strict';
import test from 'node:test';
import type {Database} from './types.js';
import {activateMembershipOnly,grantMembership,trialCatalog} from './memberships.js';
import {preparePayment,settlePayment} from './payments.js';
import {availablePowerMicros,chargePower,creditPower,reservePower} from './powerBilling.js';
import {referralConsumption} from './referralConsumption.js';
import {assignSerial,recordReferralActivation,recordSale,registerSeller} from './referrals.js';
import {closeDue,localMonth,project,recordPaymentRefund,releaseHardware,totals} from './referralStatements.js';
import {applyPowerControl} from './adminPowerControls.js';

const owner={userId:'buyer',workspaceId:'home'};
const iso=(ms:number)=>new Date(ms).toISOString();
const binding={...owner,sellerId:'referrer',boundAt:'2020-01-01T00:00:00.000Z'};
const million=1_000_000;
function fixture(){
  return {
    users:[{id:owner.userId,defaultWorkspaceId:owner.workspaceId,enabled:true,role:'user'},{id:'boss',role:'admin',enabled:true}],
    workspaces:[{id:owner.workspaceId,status:'active',kind:'personal'}],workspaceMembers:[{...owner,role:'owner'}],
    powerAccounts:[{id:'wallet',...owner,balanceMicros:0,paidBalanceMicros:0}],
    settings:{rechargeCnyPerPower:7},auditLogs:[],oneKeyDevices:[],powerLedger:[],rechargeOrders:[],modelUsageRecords:[]
  } as unknown as Database;
}
function pay(db:Database,product:number|string){
  if(typeof product==='string')db.settings.membershipBilling={...trialCatalog,enabled:true};
  const {order}=preparePayment(db,owner,'fake-operation-id-'+db.rechargeOrders.length,
    typeof product==='string'?{productId:product}:product,{appId:'app',mchId:'merchant'});
  const remote={out_trade_no:order.id,trade_state:'SUCCESS',appid:'app',mchid:'merchant',
    amount:{currency:'CNY',total:order.payment!.amountFen},transaction_id:'receipt-'+order.id};
  settlePayment(db,remote);
  settlePayment(db,remote);
  return db.rechargeOrders.find(o=>o.id===order.id)!;
}
function debit(db:Database,micros:number,holdId?:string){
  const id='use-'+db.modelUsageRecords.length;
  const row=chargePower(db,{...owner,amountMicros:micros,usageRecordId:id,modelId:'test',title:'fixture',holdId});
  db.modelUsageRecords.push({...owner,id,modelId:'test',conversationId:'none',status:'success',inputTokens:0,outputTokens:0,
    totalTokens:0,source:'fixed',chargedMicros:micros,completedAt:row.createdAt,createdAt:row.createdAt});
  return row;
}
const result=(db:Database)=>referralConsumption(db,[binding]);

test('independent paid membership tracks 60% of ¥99 once, no prepayment or hold earnings',()=>{
  const db=fixture(),o=pay(db,'standard-monthly');
  reservePower(db,{...owner,amountMicros:15*million,holdId:'call'});
  assert.deepEqual(result(db),{lines:[],reviewCount:0});
  const r=debit(db,12*million,'call');
  assert.deepEqual(r.membershipDebits,[{periodId:o.id+':0',amountMicros:12*million}]);
  const snapshot=structuredClone(db);
  const a=result(db);
  assert.deepEqual(result(db),a);
  assert.deepEqual(db,snapshot);
  assert.deepEqual(a,{reviewCount:0,lines:[{...owner,sourceId:o.id,orderId:o.id,kind:'membership',
    sellerId:binding.sellerId,usedMicros:12*million,amountFen:594,baseFen:5940,at:r.createdAt}]});
});

test('annual member uses 12 capped allowances; month reset cannot create additional commissions',()=>{
  const db=fixture(),o=pay(db,'standard-annual'),periods=db.powerAccounts[0].membershipPeriods!;
  const first=periods[0];
  debit(db,20*million);
  assert.equal(result(db).lines[0].amountFen,792);
  applyPowerControl(db,'boss',owner.userId,{kind:'reset',periodId:first.id,expectedGrantedMicros:20*million,
    expectedRemainingMicros:0,operationId:'reset-activation-001'});
  debit(db,20*million);
  assert.equal(result(db).lines[0].amountFen,792);
  for(let i=1;i<12;i++){
    periods[i-1].endsAt=iso(Date.now()-1000);
    periods[i].startsAt=iso(Date.now()-1000);
    debit(db,20*million);
  }
  const {lines,reviewCount}=result(db);
  assert.equal(reviewCount,0);
  assert.equal(lines.length,1);
  assert.equal(lines[0].baseFen,o.payment!.amountFen);
  assert.equal(lines[0].amountFen,9504);
});

test('a hold settled after a rollover keeps its original period, even after an upgrade',()=>{
  const db=fixture();
  const o=pay(db,'standard-monthly'),a=db.powerAccounts[0];
  reservePower(db,{...owner,amountMicros:5*million,holdId:'slow'});
  const upgraded=pay(db,'premium-monthly');
  assert.equal(availablePowerMicros(db,owner.workspaceId,owner.userId,Date.parse(a.membershipPeriods![1].startsAt)),70*million);
  assert.equal(availablePowerMicros(db,owner.workspaceId,owner.userId,Date.parse(a.membershipPeriods![0].endsAt)),0);
  debit(db,4*million,'slow');debit(db,7*million);
  const {lines}=result(db);
  assert.equal(lines.find(l=>l.orderId===o.id)?.amountFen,198);
  assert.equal(lines.find(l=>l.orderId===upgraded.id)?.amountFen,299);
});

test('membership plus gift plus principal debit is allocated exactly once at original cash terms',()=>{
  const db=fixture();
  db.settings.rechargeCnyPerPower=3;
  const wallet=pay(db,10),member=pay(db,'standard-monthly');
  creditPower(db,{...owner,type:'gift',title:'gift',amountMicros:2*million});
  const debitRow=debit(db,23*million);
  assert.equal(debitRow.bonusMicros,22*million);
  assert.equal(debitRow.paidPrincipalMicros,million);
  const {lines}=result(db);
  assert.equal(lines.length,2);
  assert.equal(lines.find(l=>l.orderId===wallet.id)?.amountFen,30);
  assert.equal(lines.find(l=>l.orderId===member.id)?.amountFen,990);
});
test('FIFO depletes pre-binding uses without paying them, respects as-of, SQL order and historical prices',()=>{
  const db=fixture();
  const a=pay(db,2);
  db.settings.rechargeCnyPerPower=4;
  const b=pay(db,5);
  const spent=debit(db,million),later=debit(db,3*million);
  const epoch=Date.now()+10;
  spent.createdAt=iso(epoch);later.createdAt=iso(epoch+2);
  db.settings.rechargeCnyPerPower=1000;
  const rel={...binding,boundAt:iso(epoch+1)};
  assert.deepEqual(referralConsumption(db,[rel],epoch+1).lines,[]);
  const before=referralConsumption(db,[rel],epoch+2);
  db.powerLedger.reverse();
  assert.deepEqual(referralConsumption(db,[rel],epoch+2),before);
  assert.equal(before.lines.find(l=>l.orderId===a.id)?.amountFen,70);
  assert.equal(before.lines.find(l=>l.orderId===b.id)?.amountFen,80);
});
test('rounding is cumulative per order, never per tiny model call',()=>{
  const db=fixture();pay(db,1);
  for(let i=0;i<100;i++)debit(db,10_000);
  const single=fixture();pay(single,1);debit(single,million);
  assert.equal(result(db).lines[0].amountFen,70);
  assert.equal(result(db).lines[0].amountFen,result(single).lines[0].amountFen);
});

test('confirmed partial and full refunds produce cumulative net totals including zero; invalid ones hold',()=>{
  for(const kind of [10,'standard-monthly']){
    const db=fixture(),order=pay(db,kind);
    debit(db,5*million);
    const cutoff=Date.now();
    const refund={...owner,id:'r1',orderId:order.id,amountFen:2000,createdAt:iso(cutoff+1)};
    const rest={...refund,id:'r2',amountFen:order.payment!.amountFen-2000,createdAt:iso(cutoff+2)};
    const project=(items:typeof refund[],at=cutoff+2)=>referralConsumption(db,[binding],at,items);
    const prev=project([]).lines[0];
    assert.deepEqual(project([refund],cutoff),project([]));
    const next=project([refund,refund]).lines[0];
    assert.equal(next.sourceId,prev.sourceId);
    assert.equal(next.amountFen-prev.amountFen,kind===10?-100:-50);
    assert.equal(next.at,refund.createdAt);
    const reversed=project([refund,rest]).lines[0];
    assert.equal(reversed.amountFen,0);assert.equal(reversed.baseFen,0);
    assert.equal(reversed.at,rest.createdAt);
    for(const bad of [[refund,{...refund,amountFen:3000}],[refund,{...rest,amountFen:rest.amountFen+1}],
      [{...refund,workspaceId:'wrong'}],[{...refund,amountFen:-1}]]){
      const x=project(bad);assert.equal(x.lines.length,0);assert.ok(x.reviewCount>0);
    }
  }
});

test('unverified history, duplicate debits and ambiguous settlement evidence never authorize commission',()=>{
  const original=fixture();pay(original,'standard-monthly');debit(original,10*million);
  for(const alter of [
    (db:Database)=>delete db.powerLedger[0].membershipDebits,
    (db:Database)=>delete db.rechargeOrders[0].payment!.transactionId,
    (db:Database)=>{db.modelUsageRecords[0].source='unknown';},
    (db:Database)=>{db.modelUsageRecords[0].status='needs_review';},
    (db:Database)=>{db.modelUsageRecords[0].reservedMicros=10;},
    (db:Database)=>{db.powerLedger.push({...db.powerLedger[0],id:'another'});},
    (db:Database)=>{db.rechargeOrders.push({...db.rechargeOrders[0],id:'replayed'});},
    (db:Database)=>{db.rechargeOrders[0].payment!.amountFen--;},
    (db:Database)=>{db.powerLedger[0].membershipDebits![0].amountMicros--;},
  ]){
    const db=structuredClone(original);
    alter(db);
    const out=result(db);
    assert.ok(out.reviewCount>0);assert.deepEqual(out.lines,[]);
  }
  const old=fixture();
  creditPower(old,{...owner,amountMicros:4*million,type:'recharge',title:'legacy'});
  debit(old,2*million);
  assert.deepEqual(result(old),{lines:[],reviewCount:1});
});

test('no hardware bundles, welcome gifts, admin, excluded or inactive owners, no conflicting/self referrals',()=>{
  const gift=fixture();activateMembershipOnly(gift);debit(gift,10*million);
  assert.deepEqual(result(gift),{lines:[],reviewCount:0});
  const bundled=fixture(),o=pay(bundled,'standard-key');
  grantMembership(bundled,o);debit(bundled,1*million);
  assert.deepEqual(result(bundled),{lines:[],reviewCount:0});
  const base=fixture();pay(base,10);debit(base,5*million);
  for(const alter of [
    (db:Database)=>{db.users[0].role='admin';},
    (db:Database)=>{db.users[0].analyticsExcluded=true;},
    (db:Database)=>{db.users[0].enabled=false;},
    (db:Database)=>{db.workspaceMembers[0].status='disabled';},
    (db:Database)=>{db.workspaces[0].kind='company';},
  ]){
    const db=structuredClone(base);alter(db);assert.deepEqual(result(db).lines,[]);
  }
  assert.deepEqual(referralConsumption(base,[binding,{...binding,sellerId:'other'}]).lines,[]);
  assert.deepEqual(referralConsumption(base,[{...binding,sellerId:owner.userId}]).lines,[]);
});

test('cross-workspace ledger, user, membership, order or payment evidence never fills a matching id',()=>{
  for(const product of [10,'standard-monthly']){
    const original=fixture();pay(original,product);debit(original,5*million);
    assert.ok(result(original).lines.length===1);
    for(const key of ['workspaceId','userId'] as const){
      for(const table of ['workspaceMembers','powerAccounts','powerLedger','rechargeOrders','modelUsageRecords'] as const){
        const db=structuredClone(original);
        db[table][0][key]='other';
        assert.deepEqual(result(db).lines,[],table);
      }
      assert.deepEqual(referralConsumption(original,[{...binding,[key]:'other'}]).lines,[]);
    }
  }
});

test('missing or incomplete prior debit evidence holds the source instead of implying a refund',()=>{
  for(const product of [10,'standard-monthly']){
    const db=fixture();pay(db,product);
    debit(db,million);debit(db,2*million);
    const before=result(db);
    assert.equal(before.lines.length,1);
    db.powerLedger.splice(-1,1);
    const held=result(db);
    assert.ok(held.reviewCount>0);
    assert.deepEqual(held.lines,[]);
  }
});
test('commercial receipts require an exact settled payer, never the other workspace or the base quote',()=>{
  const db=fixture();pay(db,10);debit(db,3*million);
  const usage=db.modelUsageRecords[0];
  usage.userId='publisher';usage.workspaceId='author-space';usage.chargedMicros=2*million;
  usage.commercial={status:'settled',publisherReservedMicros:0,payerReservedMicros:0,
    publisherChargedMicros:0,payerChargedMicros:3*million,snapshot:{publicationId:'p',publicationVersion:1,
    publisherWorkspaceId:usage.workspaceId,publisherUserId:usage.userId,payerWorkspaceId:owner.workspaceId,
    payerUserId:owner.userId,multiplier:1.5,publisherShareBps:0,policyRevision:1}};
  assert.equal(result(db).lines[0].amountFen,210);
  usage.commercial.snapshot.payerWorkspaceId='other';
  assert.deepEqual(result(db).lines,[]);
  usage.commercial.snapshot.payerWorkspaceId=owner.workspaceId;
  usage.commercial.status='pending';
  assert.deepEqual(result(db).lines,[]);
});

test('issued sale and consumption statement is stable after a later refund; only the next month adjusts',()=>{
  const db=fixture(),at=Date.now()-1000;
  const seller={...db.users[0],id:binding.sellerId,defaultWorkspaceId:'seller-home',oneNumber:'555555555',
    wechatBinding:{workspaceId:'seller-home',subjectHash:'seller',linkedAt:iso(at)}};
  db.users.push(seller);
  db.workspaces.push({...db.workspaces[0],id:seller.defaultWorkspaceId});
  db.workspaceMembers.push({...db.workspaceMembers[0],userId:seller.id,workspaceId:seller.defaultWorkspaceId});
  const profile=registerSeller(db,seller,at);
  const orderNo='TEST-ORDER-001',serial='ONE-USB-TEST-0001';
  recordSale(db,'other',{orderNo,code:profile.code,rateBps:500,unitCents:[39900],paidAt:iso(at),status:'delivered'},at);
  assignSerial(db,{orderNo,item:1,serial},at,[{serial}]);
  recordReferralActivation(db,serial,db.users[0],iso(at));
  releaseHardware(db,{orderNo,confirm:true},at);
  const order=pay(db,'standard-monthly');
  const charge=debit(db,12*million);
  const [y,m]=localMonth(Date.parse(charge.createdAt)).split('-').map(Number);
  const nextMonth=Date.UTC(y,m,6);
  closeDue(db,nextMonth);
  assert.equal(closeDue(db,nextMonth),0);
  const rows=db.referralBook!.statements;
  const first=structuredClone(rows);
  assert.deepEqual(totals(rows.flatMap(s=>s.lines)),{hardwareCents:1995,powerCents:594,totalCents:2589});
  assert.equal(project(db,nextMonth).lines.size,0);
  const refund={id:'refund-1',amountFen:4900,orderId:order.id,confirm:true};
  recordPaymentRefund(db,refund,nextMonth);
  recordPaymentRefund(db,refund,nextMonth);
  assert.equal(db.referralBook!.refunds.length,1);
  assert.equal(totals(project(db,nextMonth).lines.get(seller.id)!).powerCents,-294);
  closeDue(db,Date.UTC(y,m+1,6));
  assert.deepEqual(rows.slice(0,-1),first);
  assert.equal(totals(rows.at(-1)!.lines).totalCents,-294);
  assert.equal(project(db,Date.UTC(y,m+1,6)).lines.size,0);
});
