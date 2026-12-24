import type { Database, ModelUsageRecord, PowerLedgerEntry, RechargeOrder } from './types.js';
import { personal, type SalesRefund } from './referrals.js';

type Owner = {workspaceId:string; userId:string};
type Binding = Owner & {sellerId:string; boundAt:string};
type Kind = 'principal' | 'membership';
export type ConsumptionLine = Owner & {
  sourceId:string; orderId:string; kind:Kind; sellerId:string;
  amountFen:number; baseFen:number; usedMicros:number; at:string;
};

const scope = (o:Owner) => JSON.stringify([o.workspaceId,o.userId]);
const natural = (n:unknown): n is number => typeof n==='number' && Number.isSafeInteger(n) && n>=0;
const when = (at?:string) => Date.parse(at??'');
function unique<T>(items:readonly T[], key:(row:T)=>string|undefined) {
  const map=new Map<string,T|undefined>();
  for(const row of items){
    const k=key(row);
    if(k) map.set(k,map.has(k)?undefined:row);
  }
  return map;
}

// Power is not money. All cash valuations use the original confirmed receipt.
// Reject an ambiguous transaction even if one candidate is in the right space.
function paidFen(o:RechargeOrder, tx:Map<string,RechargeOrder|undefined>, asOf:number) {
  const p=o.payment;
  if(o.status!=='paid'||!(when(o.paidAt)<=asOf)||o.corporatePayment||o.externalPaymentReference||
    p?.channel!=='wechat'||p.state!=='paid'||!p.transactionId||tx.get(p.transactionId)!==o||
    !natural(p.amountFen)||!p.amountFen||p.amountFen/100!==o.amountCny||
    (o.product&&o.product.amountFen!==p.amountFen)) return;
  return p.amountFen;
}

// A publisher's subsidised portion is separate from what the visitor paid.
function confirmed(e:PowerLedgerEntry, u:ModelUsageRecord|undefined, asOf:number) {
  if(!u||u.status!=='success'||u.sponsorship||u.reservedMicros||u.reviewReason||
    (u.source!=='provider'&&u.source!=='fixed')||!(when(u.completedAt)<=asOf)||
    (e.actorUserId??e.userId)!==e.userId||e.modelId!==u.modelId)return false;
  if(!u.commercial)return scope(u)===scope(e)&&(!u.payerUserId||u.payerUserId===e.userId)&&u.chargedMicros===-e.amountMicros;
  const c=u.commercial,s=c.snapshot;
  if(c.status!=='settled'||s.publisherUserId!==u.userId||s.publisherWorkspaceId!==u.workspaceId)return false;
  if(s.payerUserId===e.userId&&s.payerWorkspaceId===e.workspaceId)return c.payerChargedMicros===-e.amountMicros;
  // Deplete the publisher's own wallet, but keep it out of referral earnings.
  if(scope(u)===scope(e)&&c.publisherChargedMicros===-e.amountMicros)return 'subsidy' as const;
  return false;
}

// Cumulative half-up rounding, once per paid order. Micro-debits and separate
// periods never get their own minimum fen. Statements subtract prior totals.
function prorate(fen:number, used:number, total:number, divisor:number){
  const d=BigInt(total)*BigInt(divisor);
  return Number((BigInt(fen)*BigInt(used)+d/2n)/d);
}
function refundSummary(o:RechargeOrder, refunds:readonly SalesRefund[], cash:number) {
  const seen=new Map<string,SalesRefund>();
  let net=cash,last=0;
  for(const r of refunds){
    const prev=seen.get(r.id);
    if(!r.id||!natural(r.amountFen)||!r.amountFen||scope(r)!==scope(o)||!(when(r.createdAt)>=when(o.paidAt)))return;
    if(prev){
      if(prev.amountFen!==r.amountFen||prev.createdAt!==r.createdAt)return;
      continue;
    }
    if(r.amountFen>net)return;
    seen.set(r.id,r);
    net-=r.amountFen;
    last=Math.max(last,when(r.createdAt));
  }
  return {net,last};
}

/**
 * Read-only, inclusive cutoff. Inputs are server-validated one-level bindings
 * and confirmed refund adjustments. Absence of proof is not a reversal.
 */
export function referralConsumption(db:Database, bindings:readonly Binding[], asOf=Date.now(), refunds:readonly SalesRefund[]=[]) {
  const lines:ConsumptionLine[]=[];
  let reviewCount=0;
  if(!Number.isFinite(asOf))return {lines,reviewCount:1};
  const owners=unique(bindings.filter(b=>!(when(b.boundAt)>asOf)), b=>b.userId);
  const ledger=new Map<string,PowerLedgerEntry[]>();
  for(const e of db.powerLedger){
    const b=owners.get(e.userId);
    if(!b||b.workspaceId!==e.workspaceId)continue;
    const k=scope(e), list=ledger.get(k)??[];
    list.push(e);ledger.set(k,list);
  }
  const accounts=unique(db.powerAccounts,scope);
  const orders=unique(db.rechargeOrders,o=>o.id);
  const tx=unique(db.rechargeOrders,o=>o.payment?.transactionId);
  const usage=unique(db.modelUsageRecords,u=>u.id);
  const reversals=new Map<string,SalesRefund[]>();
  for(const r of refunds){
    if(when(r.createdAt)>asOf)continue;
    const list=reversals.get(r.orderId)??[];
    list.push(r);reversals.set(r.orderId,list);
  }
  for(const b of owners.values()){
    if(!b||!b.sellerId||b.sellerId===b.userId||!Number.isFinite(when(b.boundAt))){reviewCount++;continue;}
    const user=personal(db,db.users.find(u=>u.id===b.userId),b.workspaceId);
    if(!user||user.role!=='user'||user.analyticsExcluded)continue;
    const account=accounts.get(scope(b));
    if(!account){reviewCount++;continue;}
    const all=ledger.get(scope(b))??[];
    // SQL does not preserve insertion order. Credit ties are resolved by
    // wallet balance and then stable id, never the order returned by a query.
    const entries=all.filter(e=>when(e.createdAt)<=asOf).sort((a,d)=>
      when(a.createdAt)-when(d.createdAt)||Number(d.type==='recharge')-Number(a.type==='recharge')||
      (a.type==='recharge'?1:-1)*(a.balanceBeforeMicros-d.balanceBeforeMicros)||a.id.localeCompare(d.id));
    const byId=unique(entries,e=>e.id);
    const credits=unique(entries.filter(e=>e.type==='recharge'),e=>e.batchId);
    const debits=unique(entries.filter(e=>e.type==='usage'),e=>e.usageRecordId);
    const periods=unique(account.membershipPeriods??[],p=>p.id);
    const blocked=new Set<string>();
    // Reconcile against the full wallet before filtering on the statement
    // date. A missing fragment must not look like a negative adjustment to
    // a previously verified source. Administrative resets are not sales.
    const remaining=new Map<string,number>();
    for(const [id,p] of periods)if(p)remaining.set(id,p.grantedMicros);
    let principalBalance=0;
    for(const e of all){
      if(e.type==='recharge')principalBalance+=e.paidPrincipalMicros??0;
      if(e.type==='usage'){
        principalBalance-=e.paidPrincipalMicros??0;
        for(const d of e.membershipDebits??[]){
          remaining.set(d.periodId,(remaining.get(d.periodId)??0)-d.amountMicros);
        }
      }
      const reset=e.membershipAdjustment;
      if(e.type==='adjustment'&&reset){
        remaining.set(reset.periodId,(remaining.get(reset.periodId)??0)+reset.afterMicros-reset.beforeMicros);
      }
    }
    const periodUsage=new Map<string,number>();
    const totals=new Map<string,{order:RechargeOrder;used:number;last:number}>();
    const track=(o:RechargeOrder,n:number,t:number,valid:boolean|'subsidy')=>{
      if(!n||valid==='subsidy'||t<when(b.boundAt))return;
      if(!valid||!(when(o.paidAt)<=t)){
        blocked.add(o.id);reviewCount++;return;
      }
      const prior=totals.get(o.id);
      totals.set(o.id,{order:o,used:(prior?.used??0)+n,last:t});
    };
    // Include pre-binding consumption in FIFO depletion, never in earnings.
    // Even a legacy cash lot without a verified receipt occupies its position.
    const lots:{order?:RechargeOrder;left:number}[]=[];
    let first=0,walletOK=natural(principalBalance)&&principalBalance===(account.paidBalanceMicros??0);
    for(const e of entries){
      const t=when(e.createdAt);
      if(e.type==='recharge'){
        if(!natural(e.paidPrincipalMicros)||e.paidPrincipalMicros!==e.amountMicros){walletOK=false;continue;}
        const o=e.batchId?orders.get(e.batchId):undefined;
        const ok=o&&!o.product&&scope(o)===scope(b)&&e.batchId&&credits.get(e.batchId)===e&&byId.get(e.id)===e&&
          o.requestedMicros===e.amountMicros&&when(o.paidAt)===t;
        lots.push({order:ok?o:undefined,left:e.amountMicros});
        continue;
      }
      if(e.type!=='usage'||e.amountMicros===0)continue;
      const member=e.membershipMicros??0,paid=e.paidPrincipalMicros??0;
      if(!paid&&!member){
        if(e.paidPrincipalMicros===undefined&&t>=when(b.boundAt))reviewCount++;
        continue;
      }
      const valid=natural(paid)&&natural(member)&&natural(e.bonusMicros)&&e.bonusMicros>=member&&
        paid+e.bonusMicros===-e.amountMicros&&byId.get(e.id)===e&&!!e.usageRecordId&&
        debits.get(e.usageRecordId)===e&&confirmed(e,usage.get(e.usageRecordId),asOf);
      if(!natural(paid))walletOK=false;
      else if(paid){
        let left=paid;
        while(left>0&&first<lots.length){
          const lot=lots[first],take=Math.min(left,lot.left);
          if(lot.order)track(lot.order,take,t,valid);
          else if(t>=when(b.boundAt))reviewCount++;
          left-=take;lot.left-=take;
          if(!lot.left)first++;
        }
        if(left)walletOK=false;
      }
      if(!member)continue;
      const parts=e.membershipDebits??[];
      if(!natural(member)||parts.some(x=>!natural(x.amountMicros))||parts.reduce((n,x)=>n+x.amountMicros,0)!==member){
        if(t>=when(b.boundAt))reviewCount++;
        continue;
      }
      for(const part of parts){
        const period=periods.get(part.periodId),o=period&&orders.get(period.orderId);
        if(!period){reviewCount++;continue;}
        if(account.membershipWelcomeGift?.campaignId&&period.orderId===account.membershipWelcomeGift.campaignId+':'+b.userId)continue;
        if(!o||scope(o)!==scope(b)){reviewCount++;continue;}
        if(o.product?.kind==='key')continue;
        const p=o.product,idx=Number(period.id.slice(o.id.length+1));
        if(p?.kind!=='membership'||!natural(idx)||idx>=p.months||period.id!==o.id+':'+idx||
          !natural(p.monthlyMicros)||!p.monthlyMicros||!natural(p.months)||p.months<1||
          period.grantedMicros!==p.monthlyMicros||period.tier!==p.tier||period.version!==p.version||
          !natural(period.remainingMicros)||remaining.get(period.id)!==period.remainingMicros||
          !(when(o.membershipActivatedAt)<=t)){
          blocked.add(o.id);reviewCount++;continue;
        }
        const used=periodUsage.get(period.id)??0;
        // Resetting the monthly allowance does not sell another paid month.
        const take=Math.min(part.amountMicros,Math.max(0,period.grantedMicros-used));
        periodUsage.set(period.id,used+take);
        track(o,take,t,valid);
      }
    }
    if(!walletOK)reviewCount++;
    for(const {order:o,used,last} of totals.values()){
      if(blocked.has(o.id)||(!o.product&&!walletOK))continue;
      const cash=paidFen(o,tx,asOf);
      const net=cash&&refundSummary(o,reversals.get(o.id)??[],cash);
      const total=o.product?o.product.monthlyMicros*o.product.months:o.requestedMicros;
      if(!net||!natural(total)||!natural(used)||!used||used>total){reviewCount++;continue;}
      const amountFen=prorate(net.net,used,total,10);
      if(!amountFen&&cash===net.net)continue;
      lines.push({sourceId:o.id,orderId:o.id,kind:o.product?'membership':'principal',amountFen,
        userId:b.userId,workspaceId:b.workspaceId,sellerId:b.sellerId,baseFen:prorate(net.net,used,total,1),
        usedMicros:used,at:new Date(Math.max(last,net.last)).toISOString()});
    }
  }
  return {lines:lines.sort((a,b)=>a.sourceId.localeCompare(b.sourceId)),reviewCount};
}
