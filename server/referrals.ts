import {randomBytes,createHash} from 'node:crypto';
import type {Database,User} from './types.js';
import {uid} from './security.js';
import {activationTrust} from './oneActivationTrust.js';

type Owner = {userId:string;workspaceId:string};
type Seller = Owner & {code:string;rateBps:number;active:boolean;createdAt:string;rates:{at:string;bps:number;active:boolean}[]};
type Attribution = Owner & {sellerId:string;boundAt:string;source:string};
type Unit = {cents:number;serial?:string;retired?:string[];activation?:Owner & {at:string};assignedAt?:string;
  adjustments:{at:string;cents:number;reference:string}[]};
export type SaleStatus='paid'|'shipped'|'delivered'|'refunding'|'refunded';
export type Sale = {orderNo:string;buyerHash:string;sellerId?:string;workspaceId:string;rateBps:number;
  units:Unit[];orderOnly?:true;syncRevision?:number;paidAt:string;status:SaleStatus;events:{status:SaleStatus;at:string}[];releasedAt?:string;channel:'shop'|'manual'};
export type SalesRefund=Owner & {id:string;orderId:string;amountFen:number;createdAt:string};
export type SalesLine={source:string;kind:'hardware'|'principal'|'membership';cents:number;baseCents:number;at:string;rateBps:number};
export type Statement=Owner & {month:string;lines:SalesLine[];status:'issued'|'held'|'reviewed'|'paid';issuedAt:string;receipt?:string;history:{at:string;action:string;actor:string}[]};
export type ReferralBook={
  version:1;revision:number;createdAt:string;sellers:Seller[];bindings:Attribution[];orders:Sale[];
  refunds:SalesRefund[];statements:Statement[];closedThrough?:string;
};
export type Form = Record<string,unknown>;
export class SalesError extends Error {
  constructor(readonly code:'INVALID_REQUEST'|'INVALID_CODE'|'NOT_LINKED'|'CONFLICT'|'UNAUTHORIZED'|'UNAVAILABLE',message:string){
    super(message);
  }
}
export function check(ok:unknown,message='请核对输入',code:SalesError['code']='INVALID_REQUEST'):asserts ok{
  if(!ok)throw new SalesError(code,message);
}
export const stamp=(now:number)=>new Date(now).toISOString();
export function editBook(db:Database,now:number){
  const book=db.referralBook??={version:1,revision:0,createdAt:stamp(now),sellers:[],orders:[],bindings:[],statements:[],refunds:[]};
  book.revision++;return book;
}
export function personal(db:Database,u:User|undefined,workspaceId:string|undefined=u?.defaultWorkspaceId){
  if(u?.enabled && u.defaultWorkspaceId===workspaceId &&
    db.workspaces.some(w=>w.id===workspaceId&&w.status==='active'&&w.kind!=='company')&&
    db.workspaceMembers.some(m=>m.workspaceId===workspaceId&&m.userId===u.id&&m.role==='owner'&&m.status!=='disabled'))return u;
}
export function linkedUser(db:Database,subject:string){
  const users=db.users.filter(u=>u.wechatBinding?.subjectHash===subject);
  const u=users.length===1?users[0]:undefined;
  return u?.wechatBinding?.workspaceId===u?.defaultWorkspaceId?personal(db,u):undefined;
}
export function sellerOwner(db:Database,s:Owner){
  return personal(db,db.users.find(u=>u.id===s.userId),s.workspaceId);
}
export function registerSeller(db:Database,u:User,now:number){
  check(personal(db,u)&&u.oneNumber&&!u.analyticsExcluded,'请先绑定有效的个人 ONE 账号','NOT_LINKED');
  const old=db.referralBook?.sellers.find(s=>s.userId===u.id);
  if(old){
    check(old.workspaceId===u.defaultWorkspaceId,'账号空间已变化','CONFLICT');
    return old;
  }
  const book=editBook(db,now);
  let code:string;
  do{code='R'+randomBytes(5).toString('hex').toUpperCase();}while(book.sellers.some(s=>s.code===code));
  const seller:Seller={code,workspaceId:u.defaultWorkspaceId,userId:u.id,active:true,createdAt:stamp(now),
    rateBps:500,rates:[{bps:500,at:stamp(now),active:true}]};
  book.sellers.push(seller);
  return seller;
}
export function configureSeller(db:Database,input:Form,now:number){
  const {oneNumber,rateBps,active}=input;
  const u=db.users.find(u=>u.oneNumber===oneNumber);
  check(typeof oneNumber==='string'&&/^[1-9]\d{8}$/.test(oneNumber)&&u,'请核对个人 ONE 号');
  check(typeof rateBps==='number'&&Number.isInteger(rateBps)&&rateBps>=0&&rateBps<=3000&&typeof active==='boolean','硬件比例最高 30%，保留两位小数');
  const seller=registerSeller(db,u,now);
  if(seller.active===active&&seller.rateBps===rateBps)return;
  editBook(db,now);
  seller.rates.push({at:stamp(now),bps:rateBps,active});seller.active=active;seller.rateBps=rateBps;
}
export function resolveSeller(db:Database,subject:string,code:unknown){
  const s=db.referralBook?.sellers.find(s=>s.code===code);
  const u=s&&sellerOwner(db,s);
  check(s?.active&&u&&!u.analyticsExcluded&&u.wechatBinding?.workspaceId===s.workspaceId,'推荐码无效或已停用','INVALID_CODE');
  return {code:s.code,rateBps:s.rateBps,self:subject===u.wechatBinding.subjectHash};
}
export function invoiceable(unit:Unit,asOf=Infinity){
  return unit.cents-unit.adjustments.filter(a=>Date.parse(a.at)<=asOf).reduce((n,a)=>n+a.cents,0);
}
const orderPattern=/^[A-Z0-9][A-Z0-9_-]{5,63}$/;
const validCents=(x:unknown):x is number=>typeof x==='number'&&Number.isSafeInteger(x)&&x>0&&x<=10000000;
export function recordSale(db:Database,buyerHash:string,p:Form,now:number,channel:Sale['channel']='shop'){
  const {orderNo,code,rateBps,unitCents,paidAt,status,refundCents,syncRevision}=p;
  const maxUnits=channel==='shop'?999:100;
  check(syncRevision===undefined||typeof syncRevision==='number'&&Number.isSafeInteger(syncRevision)&&syncRevision>0&&syncRevision<=now+60000);
  check(typeof orderNo==='string'&&orderPattern.test(orderNo)&&typeof code==='string'&&
    typeof rateBps==='number'&&Number.isInteger(rateBps)&&rateBps>=0&&rateBps<=3000&&
    Array.isArray(unitCents)&&unitCents.length>0&&unitCents.length<=maxUnits&&unitCents.every(validCents)&&
    typeof paidAt==='string'&&Number.isFinite(Date.parse(paidAt))&&Date.parse(paidAt)<=now+60000&&
    (status==='paid'||status==='shipped'||status==='delivered'||status==='refunding'||status==='refunded'),
    '请核对订单号、付款时间和每件实收金额');
  const amountRefunded=refundCents??unitCents.map(n=>status==='refunded'?n:0);
  check(Array.isArray(amountRefunded)&&amountRefunded.length===unitCents.length&&
    amountRefunded.every((n,i)=>Number.isSafeInteger(n)&&n>=0&&n<=unitCents[i]&&(status!=='refunded'||n===unitCents[i])),'退款必须对应原订单件号');
  const seller=db.referralBook?.sellers.find(s=>s.code===code);
  const when=stamp(Date.parse(paidAt)), at=stamp(now);
  let row=db.referralBook?.orders.find(o=>o.orderNo===orderNo);
  if(!row){
    if(code){
      const u=seller&&sellerOwner(db,seller);
      // Only accept a rate actually issued to this code. The shop snapshots the
      // rate server-side at checkout, so later rate changes never rewrite it.
      check(seller&&u&&u.wechatBinding?.workspaceId===seller.workspaceId&&u.wechatBinding.subjectHash!==buyerHash&&
        seller.rates.some(r=>r.active&&r.bps===rateBps&&Date.parse(r.at)<=Date.parse(when)+60000)&&
        Date.parse(seller.createdAt)<=Date.parse(when)+60000,'请核对销售来源与成交费率','INVALID_CODE');
    }else check(rateBps===0,'直销订单没有现金佣金');
    row={orderNo,channel,syncRevision,buyerHash,workspaceId:seller?.workspaceId??'platform:one-sales',
      sellerId:seller?.userId,rateBps,paidAt:when,status,events:[{status,at}],units:unitCents.map(cents=>({cents,adjustments:[]}))};
    editBook(db,now).orders.push(row);
  }else{
    check(row.channel===channel&&row.buyerHash===buyerHash&&row.sellerId===seller?.userId&&(!code||!!seller)&&row.rateBps===rateBps&&
      row.paidAt===when&&row.units.length===unitCents.length&&row.units.every((u,i)=>u.cents===unitCents[i]),'已有订单信息不一致','CONFLICT');
    if(row.syncRevision!==undefined&&(!syncRevision||syncRevision<=row.syncRevision))return row;
    if(syncRevision){editBook(db,now);row.syncRevision=syncRevision;}
    const rank={paid:1,shipped:2,delivered:3,refunding:4,refunded:5};
    if(rank[status]>rank[row.status]||(syncRevision&&row.status==='refunding'&&status!=='refunding')){
      editBook(db,now);row.events.push({status,at});row.status=status;
    }
  }
  for(const [i,unit] of row.units.entries()){
    const delta=amountRefunded[i]-(unit.cents-invoiceable(unit));
    if(delta>0){
      editBook(db,now);
      unit.adjustments.push({at,cents:delta,reference:'shop:'+amountRefunded[i]});
    }
  }
  return row;
}
export function orderByNo(db:Database,orderNo:unknown){
  const order=db.referralBook?.orders.find(o=>o.orderNo===orderNo);
  check(order,'订单尚未同步，请核对订单号');return order;
}
function unitFor(db:Database,p:Form){
  const order=orderByNo(db,p.orderNo);
  check(typeof p.item==='number'&&Number.isInteger(p.item)&&p.item>=1&&p.item<=order.units.length,'请核对订单件号');
  return {order,unit:order.units[p.item-1]};
}
export function assignSerial(db:Database,p:Form,now:number,grants:readonly {serial:string}[]=activationTrust.grants){
  const {order,unit}=unitFor(db,p);
  check(!order.orderOnly,'这笔购买已按订单核对，无需关联设备','CONFLICT');
  const serial=typeof p.serial==='string'?p.serial.trim().toUpperCase():'';
  check(grants.some(g=>g.serial===serial),'库存里没有这个设备序列号');
  check(!order.status.startsWith('refund')&&invoiceable(unit)>0,'请先处理退款或争议订单','CONFLICT');
  if(unit.serial===serial)return;
  check(!unit.activation&&(!unit.serial||p.previous===unit.serial),'已激活设备不可覆盖，请核对原序列号','CONFLICT');
  check(!db.oneKeyDevices.some(d=>d.serialNumber.trim().toUpperCase()===serial)&&
    !db.referralBook?.orders.some(o=>o.units.some(u=>u.serial===serial||u.retired?.includes(serial))),
    '这个设备已使用或已分配','CONFLICT');
  editBook(db,now);
  if(unit.serial)(unit.retired??=[]).push(unit.serial);
  unit.serial=serial;unit.assignedAt=stamp(now);
}
// Never silently unbind a sold device or disable an existing account.
export function activationReserved(db:Database,serial:string){
  return db.referralBook?.orders.some(o=>o.units.some(u=>u.retired?.includes(serial)||
    u.serial===serial&&!u.activation&&(o.status.startsWith('refund')||invoiceable(u)===0)))??false;
}
export function recordReferralActivation(db:Database,serial:string,u:User,at:string){
  const state=db.referralBook;if(!state)return;
  const order=state.orders.find(o=>o.units.some(unit=>unit.serial===serial));
  if(!order)return;
  const idx=order.units.findIndex(unit=>unit.serial===serial),unit=order.units[idx];
  if(unit.activation||order.status.startsWith('refund')||!invoiceable(unit))return;
  editBook(db,Date.parse(at));
  unit.activation={userId:u.id,workspaceId:u.defaultWorkspaceId,at};
  const seller=state.sellers.find(s=>s.userId===order.sellerId&&s.workspaceId===order.workspaceId);
  if(!seller?.active||!sellerOwner(db,seller)||seller.userId===u.id||u.analyticsExcluded||u.role==='admin'||
    state.bindings.some(b=>b.userId===u.id))return;
  state.bindings.push({userId:u.id,workspaceId:u.defaultWorkspaceId,sellerId:seller.userId,boundAt:at,source:order.orderNo+'/'+(idx+1)});
}
export function auditSales(db:Database,actor:User,action:string,now:number,reference?:string){
  db.auditLogs.push({id:uid('aud'),actorUserId:actor.id,workspaceId:actor.defaultWorkspaceId,action:'admin.sales.'+action,
    targetType:'one_sales',targetId:reference,createdAt:stamp(now)});
}

// Offline sales never write to, or infer prices for, the payment channel.
// An authenticated operator must verify the original buyer and payment.
export function manualSale(db:Database,p:Form,now:number){
  const {orderNo,buyerReference,code,paidAt,unitCents}=p;
  check(p.confirm===true&&typeof orderNo==='string'&&/^OFF-[A-Z0-9_-]{4,48}$/.test(orderNo)&&
    typeof buyerReference==='string'&&/^[A-Z0-9_-]{4,48}$/.test(buyerReference)&&typeof code==='string'&&
    typeof paidAt==='string'&&Number.isFinite(Date.parse(paidAt))&&Date.parse(paidAt)<=now+60000,
    '请核对线下收款凭据、时间与购买人编号');
  check(!db.referralBook?.orders.some(o=>o.orderNo===orderNo),'该笔线下收款已登记','CONFLICT');
  const seller=code?db.referralBook?.sellers.find(s=>s.code===code):undefined;
  const owner=seller&&sellerOwner(db,seller);
  check(!code||(seller?.active&&owner?.wechatBinding&&owner.oneNumber!==buyerReference&&!owner.analyticsExcluded),
    '请核对销售是否已绑定微信、可推荐且与购买人不同');
  const atSale=seller?.rates.filter(r=>Date.parse(r.at)<=Date.parse(paidAt)+1000).at(-1);
  check(!code||atSale?.active,'付款时未找到有效推荐资格');
  const buyerHash=createHash('sha256').update('ONE-OFFLINE-BUYER/'+buyerReference).digest('hex');
  recordSale(db,buyerHash,{orderNo,code,paidAt,unitCents,rateBps:atSale?.bps??0,status:'paid'},now,'manual');
}
// Preserve the old fulfilment checks on partially allocated legacy orders.
// A commercial receipt for new stock never assigns the recipient of a gift.
export function confirmDeliveryMode(o:Sale,p:Form) {
  const standalone=!o.units.some(u=>u.serial || u.activation || u.retired?.length);
  if(standalone) {
    check(o.orderOnly || p.orderOnly===true,'请确认本单无需关联设备');
    o.orderOnly=true;
  } else {
    check(!o.orderOnly && !p.orderOnly && o.units.every(u=>!invoiceable(u)||u.serial),'请核对旧批次已配号的订单件数');
  }
}
export function confirmOffline(db:Database,p:Form,now:number){
  const o=orderByNo(db,p.orderNo);
  check(o.channel==='manual'&&o.status==='paid'&&p.confirm===true,'请核对线下设备交付');
  confirmDeliveryMode(o,p);
  editBook(db,now);o.status='delivered';o.events.push({at:stamp(now),status:'delivered'});
}
export function refundOffline(db:Database,p:Form,now:number){
  const {order,unit}=unitFor(db,p),{reference,cents}=p;
  check(order.channel==='manual'&&p.confirm===true&&typeof reference==='string'&&/^[A-Z0-9_-]{6,64}$/.test(reference)&&validCents(cents),'请核对线下退款单、件号和金额');
  const old=db.referralBook?.orders.flatMap(o=>o.units).flatMap(u=>u.adjustments).find(a=>a.reference===reference);
  if(old){check(unit.adjustments.includes(old)&&old.cents===cents,'此退款凭据已用于其他记录','CONFLICT');return;}
  check(cents<=invoiceable(unit),'退款超过该件剩余实付');
  editBook(db,now);unit.adjustments.push({at:stamp(now),cents,reference});
  if(order.units.every(u=>!invoiceable(u))){order.status='refunded';order.events.push({status:'refunded',at:stamp(now)});}
}
