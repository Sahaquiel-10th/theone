import type {Database} from './types.js';
import {referralConsumption} from './referralConsumption.js';
import {check,editBook,invoiceable,orderByNo,sellerOwner,stamp,type Form,type SalesLine,type Statement} from './referrals.js';

const offset=8*3600_000;
export const localMonth=(t:number)=>stamp(t+offset).slice(0,7);
function nextMonth(month:string){
  const [year,n]=month.split('-').map(Number);
  return new Date(Date.UTC(year,n,1)).toISOString().slice(0,7);
}
const start=(month:string)=>Date.parse(month+'-01T00:00:00+08:00');
export const totals=(lines:SalesLine[])=>{
  const hardwareCents=lines.reduce((a,l)=>a+(l.kind==='hardware'?l.cents:0),0);
  const totalCents=lines.reduce((a,l)=>a+l.cents,0);
  return {hardwareCents,powerCents:totalCents-hardwareCents,totalCents};
};
export function releaseHardware(db:Database,p:Form,now:number){
  const o=orderByNo(db,p.orderNo);
  check(o.status==='delivered'&&o.units.every(u=>!invoiceable(u)||u.serial)&&p.confirm===true,'请先完成配号，核实签收和售后状态');
  if(!o.releasedAt){editBook(db,now);o.releasedAt=stamp(now);}
}
export function recordPaymentRefund(db:Database,p:Form,now:number){
  const {orderId,amountFen,id}=p;
  const order=db.rechargeOrders.find(o=>o.id===orderId);
  check(order?.status==='paid'&&order.payment?.state==='paid'&&order.payment.transactionId&&order.product?.kind!=='key'&&
    typeof id==='string'&&/^[a-zA-Z0-9_-]{6,80}$/.test(id)&&typeof amountFen==='number'&&Number.isSafeInteger(amountFen)&&amountFen>0&&
    p.confirm===true,'请核对已退款凭据、原支付单和金额');
  const rows=db.referralBook?.refunds??[],old=rows.find(r=>r.id===id);
  if(old){
    check(old.orderId===orderId&&old.amountFen===amountFen,'退款凭据已用于不同金额或订单','CONFLICT');return;
  }
  check(rows.filter(r=>r.orderId===orderId).reduce((n,r)=>n+r.amountFen,amountFen)<=order.payment.amountFen,'退款合计超过原实收');
  editBook(db,now).refunds.push({id,orderId:order.id,userId:order.userId,workspaceId:order.workspaceId,amountFen,createdAt:stamp(now)});
}

// Compute cumulative commissions per immutable source, then deduct all amounts
// already invoiced for that source. A late refund becomes a new negative line.
export function project(db:Database,asOf:number){
  const book=db.referralBook;
  const lines=new Map<string,SalesLine[]>(),previous=new Map<string,{cents:number;base:number}>();
  let reviewCount=0;
  if(!book)return {lines,reviewCount};
  for(const bill of book.statements)for(const line of bill.lines){
    const key=JSON.stringify([bill.userId,bill.workspaceId,line.source]);
    const sum=previous.get(key)??{cents:0,base:0};
    sum.cents+=line.cents;sum.base+=line.baseCents;previous.set(key,sum);
  }
  function add(userId:string,workspaceId:string,l:SalesLine){
    const old=previous.get(JSON.stringify([userId,workspaceId,l.source]));
    const cents=l.cents-(old?.cents??0);
    if(!cents)return;
    const group=lines.get(userId)??[];
    group.push({...l,cents,baseCents:l.baseCents-(old?.base??0)});lines.set(userId,group);
  }
  const sellers=new Map(book.sellers.map(s=>[s.userId,s]));
  for(const order of book.orders){
    if(!order.sellerId||!order.releasedAt||Date.parse(order.releasedAt)>asOf)continue;
    const seller=sellers.get(order.sellerId);
    if(!seller||seller.workspaceId!==order.workspaceId){reviewCount++;continue;}
    const last=order.events.filter(e=>Date.parse(e.at)<=asOf).at(-1);
    if(!last||last.status==='refunding'){reviewCount++;continue;}
    for(const [i,unit] of order.units.entries()){
      const net=invoiceable(unit,asOf);
      const adj=unit.adjustments.filter(a=>Date.parse(a.at)<=asOf).at(-1);
      add(seller.userId,seller.workspaceId,{source:'hardware/'+order.orderNo+'/'+(i+1),kind:'hardware',
        cents:Math.floor((net*order.rateBps+5000)/10000),baseCents:net,rateBps:order.rateBps,at:adj?.at??order.releasedAt});
    }
  }
  const eligible=book.bindings.filter(b=>{
    const n=b.source.lastIndexOf('/'),ord=book.orders.find(o=>o.orderNo===b.source.slice(0,n));
    const unit=ord?.units[Number(b.source.slice(n+1))-1];
    if(!ord||!unit||unit.activation?.userId!==b.userId||unit.activation.workspaceId!==b.workspaceId||
      ord.sellerId!==b.sellerId||sellers.get(b.sellerId)?.workspaceId!==ord.workspaceId||
      ord.events.filter(e=>Date.parse(e.at)<=asOf).at(-1)?.status==='refunding'||!invoiceable(unit,asOf)){
      reviewCount++;return false;
    }
    return !!ord.releasedAt&&Date.parse(ord.releasedAt)<=asOf;
  });
  if(eligible.length){
    const energy=referralConsumption(db,eligible,asOf,book.refunds);
    reviewCount+=energy.reviewCount;
    for(const e of energy.lines){
      const seller=sellers.get(e.sellerId);
      if(!seller||seller.userId===e.userId){reviewCount++;continue;}
      add(e.sellerId,seller.workspaceId,{source:e.kind+'/'+e.sourceId,kind:e.kind,cents:e.amountFen,
        baseCents:e.baseFen,rateBps:1000,at:e.at});
    }
  }
  return {lines,reviewCount};
}
// Between the 1st and the 5th, keep the unissued prior month distinct from
// the new month's estimate. Never append simulated lines to the real book.
export function openStatements(db:Database,now:number){
  const b=db.referralBook;
  const draft:(Pick<Statement,'month'|'userId'|'workspaceId'|'lines'> & {status:'estimated'})[]=[];
  if(!b)return draft;
  const copy={...b,statements:b.statements.slice()};
  let month=b.closedThrough?nextMonth(b.closedThrough):localMonth(Date.parse(b.createdAt));
  for(let i=0;month<=localMonth(now)&&i<25;i++,month=nextMonth(month)){
    const cutoff=Math.min(now,start(nextMonth(month))-1);
    const {lines}=project({...db,referralBook:copy},cutoff);
    for(const seller of b.sellers){
      const items=lines.get(seller.userId);if(!items?.length)continue;
      const base={userId:seller.userId,workspaceId:seller.workspaceId,month,lines:items};
      draft.push({...base,status:'estimated'});
      copy.statements.push({...base,status:'issued',issuedAt:stamp(now),history:[]});
    }
  }
  return draft.reverse();
}
export function dueMonth(db:Database,now:number){
  const book=db.referralBook;if(!book)return;
  const month=book.closedThrough?nextMonth(book.closedThrough):localMonth(Date.parse(book.createdAt));
  if(start(nextMonth(month))+4*86400000<=now)return month;
}
export function closeDue(db:Database,now:number){
  let count=0;
  for(let month=dueMonth(db,now);month&&count<24;month=dueMonth(db,now)){
    const {lines}=project(db,start(nextMonth(month))-1);
    const book=editBook(db,now);
    for(const seller of book.sellers){
      const items=lines.get(seller.userId);if(!items?.length)continue;
      check(!book.statements.some(s=>s.userId===seller.userId&&s.month===month),'该账期已出账','CONFLICT');
      const held=!seller.active||!sellerOwner(db,seller)||totals(items).totalCents<=0;
      book.statements.push({userId:seller.userId,workspaceId:seller.workspaceId,month,lines:items,
        issuedAt:stamp(now),status:held?'held':'issued',history:[]});
    }
    book.closedThrough=month;count++;
  }
  return count;
}
// Reconcile outstanding reversals before recording an external payment.
// Net all unpaid months together if even one negative adjustment is open.
export function settlementBatch(db:Database,s:Statement){
  const open=db.referralBook!.statements.filter(t=>t.userId===s.userId&&t.workspaceId===s.workspaceId&&t.status!=='paid');
  const batch=open.some(t=>totals(t.lines).totalCents<0)?open:[s];
  return {batch,netCents:batch.reduce((n,t)=>n+totals(t.lines).totalCents,0)};
}
export function reviewStatement(db:Database,p:Form,actor:string,now:number){
  const {month,userId,status,receipt}=p;
  const book=db.referralBook;
  const s=book?.statements.find(b=>b.month===month&&b.userId===userId);
  check(book&&s,'账单不存在');
  if(status===s.status&&status==='paid'&&s.receipt===receipt)return;
  check(s.status!=='paid'&&(status==='held'||status==='reviewed'||status==='paid'&&s.status==='reviewed'),'请按顺序核对账单，已到账账单不可改写','CONFLICT');
  const {batch,netCents}=settlementBatch(db,s);
  if(status!=='held'){
    const seller=book.sellers.find(t=>t.userId===s.userId&&t.workspaceId===s.workspaceId);
    check(seller?.active&&sellerOwner(db,s)&&netCents>=0,'请核对销售资格与应付金额');
    check(!book.orders.some(o=>o.sellerId===s.userId&&o.status==='refunding'),'有退款正在处理中，请先核对退款','CONFLICT');
    check(batch.length===1||p.netCents===netCents&&p.months===batch.map(t=>t.month).join(','),'请确认跨月冲减后的账期及净额','CONFLICT');
    check(!project(db,now).lines.get(s.userId)?.some(l=>l.cents<0),'有未出账退款，请先核对冲减','CONFLICT');
  }
  if(status==='paid'){
    check(batch.every(t=>t.status==='reviewed'),'请先核对涉及冲减的所有月份','CONFLICT');
    check(typeof receipt==='string'&&/^[a-zA-Z0-9_-]{6,80}$/.test(receipt)&&p.confirm===true,'请填入已核实的外部到账回执号');
    check(!book.statements.some(t=>t.receipt===receipt),'付款回执已使用','CONFLICT');for(const t of batch)t.receipt=receipt;
  }
  editBook(db,now);
  for(const t of status==='paid'?batch:[s]){
    t.status=status;t.history.push({action:status,at:stamp(now),actor});
  }
}
export function publicStatement(s:Statement){
  return {month:s.month,status:s.status,...totals(s.lines)};
}
