import {topUpMicros, TOP_UP_CNY_PER_POWER} from '../server/permanentTopUp';

export type Order = {
  product?: {id:string;label:string;kind:string};
  permanentTopUp?:boolean;
  requestedMicros?:number;
  cnyPerPowerSnapshot?:number;
  id:string;
  status:string;
  amountCny:number;
  createdAt:string;
  expiresAt?:string;
  checkout?:'expired'|'ready'|'unconfirmed';
  membershipActivatedAt?:string;
};
export type PaymentReceipt = { order:Order; reused?:boolean; qrCode?:string|null };

export function quoteTopUp(text:string){
  const parts=/^(\d{1,5})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if(!parts)return;
  const fen=Number(parts[1])*100+Number((parts[2]??'').padEnd(2,'0'));
  if(fen<1||fen>1_000_000)return;
  return {fen,micros:topUpMicros(fen)};
}
export function powerText(micros:number){
  return (micros/1e6).toLocaleString('zh-CN',{maximumFractionDigits:6});
}
export function isTopUpQuote(order:Order,quote:NonNullable<ReturnType<typeof quoteTopUp>>){
  return order.permanentTopUp===true&&!order.product&&order.cnyPerPowerSnapshot===TOP_UP_CNY_PER_POWER
    &&order.amountCny===quote.fen/100&&order.requestedMicros===quote.micros;
}
export function orderLabel(order:Order){
  return order.product?.label??(order.permanentTopUp&&order.requestedMicros?`充值 ${powerText(order.requestedMicros)} 永久电力`:'微信充值');
}

export function orderState(order:Order,now=Date.now()){
  if(order.status==='paid')return 'paid';
  if(order.status==='cancelled')return 'cancelled';
  if(order.status!=='pending')return 'unconfirmed';
  if(order.checkout==='expired'||(order.expiresAt&&Date.parse(order.expiresAt)<=now))return 'expired';
  return order.checkout==='ready'&&order.expiresAt&&Date.parse(order.expiresAt)>now?'ready':'unconfirmed';
}
export const orderLabels={paid:'已支付',cancelled:'已取消',expired:'付款码已过期',ready:'待支付',unconfirmed:'待核对'};
export function orderDate(s:string){
  return new Date(s).toLocaleString('zh-CN',{month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
}
export function usableReceipt(result:PaymentReceipt,expectedId:string){
  if(!expectedId||result?.order?.id!==expectedId||!Number.isFinite(result.order.amountCny))throw new Error('未能核对这笔订单');
  return {...result,qrCode:orderState(result.order)==='ready'&&result.qrCode?.startsWith('data:image/png;base64,')?result.qrCode:null};
}
