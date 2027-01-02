import {useCallback,useEffect,useRef,useState} from 'react';
import {Check} from 'lucide-react';
import type {api as apiType} from './oneApi';
import type {MembershipProduct} from '../server/memberships';
import {SettingsDialog} from './SettingsControls';
import {isTopUpQuote,orderDate,orderState,powerText,quoteTopUp,usableReceipt,type Order,type PaymentReceipt} from './paymentState';
import {TOP_UP_CNY_PER_POWER} from '../server/permanentTopUp';
import './payment-checkout.css';

export type CheckoutIntent={product:MembershipProduct;timing:string}|{order:Order}|{topUp:true};

// Hide a code as soon as its window ends, including when returning from the payment app.
export function useOrderState(order?:Order){
  const [,tick]=useState(0);
  useEffect(()=>{
    if(!order?.expiresAt||order.status!=='pending')return;
    const delay=Date.parse(order.expiresAt)-Date.now();
    if(!(delay>0))return;
    const refresh=()=>tick(n=>n+1);
    const timer=window.setTimeout(refresh,delay+10);
    document.addEventListener('visibilitychange',refresh);
    return()=>{window.clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);};
  },[order]);
  return order&&orderState(order);
}

export function PaymentCheckout({api,intent,onPaid,onClose,onOrders}:{
  api:typeof apiType;intent:CheckoutIntent;onPaid:()=>Promise<void>;onClose:(refresh:boolean)=>void;onOrders:()=>void;
}){
  const offer='product' in intent?intent:null,prior='order' in intent?intent.order:null;
  const [amount,setAmount]=useState('');
  const topUp='topUp' in intent;
  const quote=topUp?quoteTopUp(amount):undefined;
  const [payment,setPayment]=useState<PaymentReceipt|null>(prior?{order:prior}:null);
  const order=payment?.order,state=useOrderState(order);
  const [busy,setBusy]=useState(false),[note,setNote]=useState(''),[creationIssue,setCreationIssue]=useState('');
  const inFlight=useRef(false),credited=useRef(false),started=useRef(false),active=useRef(true);
  const userChecking=useRef(false);
  const refresh=useRef(onPaid);refresh.current=onPaid;
  useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);

  const accept=useCallback(async(receipt:PaymentReceipt)=>{
    if(!active.current||credited.current)return;
    setPayment(receipt);
    if(receipt.order.status!=='paid')return;
    credited.current=true;setNote('');
    try{await refresh.current();}
    catch{setNote('已确认支付。额度还没刷新，请重新打开「会员与额度」，无需再次付款。');}
  },[]);
  const check=useCallback(async(target:Order,mode:'resume'|'manual'|'poll'='poll')=>{
    if(credited.current||!active.current)return;
    if(mode==='manual')userChecking.current=true;
    if(mode!=='poll'){setBusy(true);setNote('');}
    if(inFlight.current)return;
    inFlight.current=true;
    try{
      const result=await api<PaymentReceipt>(`/api/me/payments/${encodeURIComponent(target.id)}/check`,{
        method:'POST',body:JSON.stringify({resume:mode!=='poll'&&orderState(target)!=='expired'}),signal:AbortSignal.timeout(20000),
      });
      const receipt=usableReceipt(result,target.id);
      if(receipt.order.amountCny!==target.amountCny||receipt.order.product?.id!==target.product?.id
        ||receipt.order.permanentTopUp!==target.permanentTopUp||receipt.order.requestedMicros!==target.requestedMicros
        ||receipt.order.cnyPerPowerSnapshot!==target.cnyPerPowerSnapshot)throw new Error();
      // A poll can keep an existing image only for a newly verified unpaid order.
      if(mode==='poll'&&orderState(receipt.order)==='ready'&&active.current){
        setPayment(prev=>prev&&prev.order.id===target.id?{...prev,order:receipt.order}:prev);
      }else await accept(receipt);
      if(userChecking.current&&receipt.order.status==='pending'){
        setNote('暂未确认到账。如果已经支付，请稍后再核对，勿重复付款。');
      }
    }catch{
      setPayment(previous=>previous?{...previous,qrCode:null}:previous);
      setNote('暂时无法核对。请检查网络后再试，已付款请勿重复支付。');
    }finally{inFlight.current=false;userChecking.current=false;setBusy(false);}
  },[api,accept]);
  useEffect(()=>{if(prior)void check(prior,orderState(prior)==='ready'?'resume':'manual');},[prior,check]);
  useEffect(()=>{
    if(!order||state!=='ready'||!payment?.qrCode)return;
    const timer=window.setInterval(()=>{if(!document.hidden&&orderState(order)==='ready')void check(order);},5000);
    return()=>window.clearInterval(timer);
  },[order,state,check,payment?.qrCode]);

  async function create(){
    if((!offer&&!quote)||started.current)return;
    started.current=true;setBusy(true);
    try{
      const result=await api<PaymentReceipt>('/api/me/payments/wechat',{
        method:'POST',body:JSON.stringify({operationId:crypto.randomUUID(),...(offer?
          {productId:offer.product.id,version:offer.product.version}:{topUpFen:quote!.fen})}),
        signal:AbortSignal.timeout(22000),
      });
      if(offer ? result?.order?.product?.id!==offer.product.id||Math.round(result.order.amountCny*100)!==offer.product.amountFen
        : !isTopUpQuote(result.order,quote!))throw new Error();
      const receipt=usableReceipt(result,result.order.id);
      await accept(receipt);
      if(result.reused&&result.order.status==='pending')await check(result.order,'resume');
    }catch(error){
      const code=error&&typeof error==='object'&&'code' in error?error.code:'';
      setCreationIssue(code==='OPEN_PAYMENT_LIMIT'?'已有 3 笔订单待确认。请先核对已有订单，或等付款码到期后再购买。':
        code==='RESUME_PAYMENT'?'已有同一笔订单，请从支付记录中继续。':
        code==='OFFER_CHANGED'?'套餐已更新，请关闭窗口后重新选择，核对最新价格。':
        error instanceof Error&&error.message.includes('微信支付尚未配置')?'微信支付暂未开放，请联系管理员。':
        '还没确认订单是否生成。请先查看支付记录，避免重复下单。');
    }finally{setBusy(false);}
  }

  const title=order?.product?.label||offer?.product.label||(topUp||order?.permanentTopUp?'充值永久电力':'微信充值');
  const close=()=>onClose(!!prior||started.current);
  return <SettingsDialog title={title} className="payment-checkout" onClose={close}>
    {!order&&(offer||topUp)?<>{offer?<><p className="membership-checkout-price">¥{(offer.product.amountFen/100).toFixed(2)}</p>
      <p>{offer.timing}</p><p className="settings-caption">{offer.product.kind==='membership'?'按月发放额度，未用完的月额度不累计。':'请核对交付安排。'}单次购买，不会自动续费。</p></>:
      <div className="top-up-amount">
        <label>充值金额（元）<input data-dialog-focus inputMode="decimal" autoComplete="off"
          placeholder="0.01 至 10,000" value={amount} disabled={busy||!!creationIssue}
          aria-invalid={!!amount&&!quote} aria-describedby="top-up-quote" onChange={event=>setAmount(event.target.value)}/></label>
        <div>{[7,35,70].map(yuan=><button key={yuan} type="button" className="secondary"
          disabled={busy||!!creationIssue} aria-pressed={quote?.fen===yuan*100} onClick={()=>setAmount(String(yuan))}>¥{yuan}</button>)}</div>
        <strong id="top-up-quote" aria-live="polite">{quote?`预计到账 ${powerText(quote.micros)} 永久电力`:
          amount?'请输入 0.01 至 10,000 元，最多两位小数。':'输入金额即可查看到账电力。'}</strong>
        <p className="settings-caption">每 {TOP_UP_CNY_PER_POWER} 元充 1 永久电力。微信付款确认后到账，长期有效，优先使用会员月额度。</p>
      </div>}
      {creationIssue?<><p role="alert">{creationIssue}</p><button className="secondary" onClick={onOrders}>查看支付记录</button></>:
        <button type="button" className="primary recharge-pay-button" disabled={busy||(topUp&&!quote)} onClick={()=>void create()}>{busy?'正在准备付款码…':'生成微信付款码'}</button>}</>
    :order&&state==='paid'?<div className="recharge-success">
      <span><Check size={30}/></span><h3 role="status">已支付 ¥{order.amountCny.toFixed(2)}</h3>
      <p>{order.product?.kind==='key'?'等待启动器交付，绑定后可激活会员。':order.product?'购买成功，生效时间可在「会员与额度」查看。':
        order.permanentTopUp&&order.requestedMicros?`${powerText(order.requestedMicros)} 永久电力已到账。`:'充值已入账。'}</p>
      {note?<p role="status">{note}</p>:null}<button type="button" className="primary recharge-pay-button" onClick={close}>完成</button></div>
    :order?<div className="recharge-qr">
      <strong>¥{order.amountCny.toFixed(2)}</strong>
      {order.permanentTopUp&&order.requestedMicros?<p>充值 {powerText(order.requestedMicros)} 永久电力</p>:null}
      {state==='ready'&&payment?.qrCode?<><img src={payment.qrCode} width={208} height={208} alt="微信付款二维码"/>
        <p>用微信扫一扫{prior||payment.reused?' · 沿用原订单':''}<br/><time dateTime={order.expiresAt}>{orderDate(order.expiresAt!)} 前有效</time></p></>:
       <p role="status">{state==='expired'?'付款码已过期。已支付可以继续核对，未支付可回到「会员与额度」重新选择。':state==='cancelled'?'这笔订单已取消。':busy?'正在核对原订单…':note?'已暂停显示付款码。':'付款码暂不可用。请先核对原订单，勿重复下单。'}</p>}
      {state!=='cancelled'?<button type="button" className="secondary" disabled={busy} onClick={()=>void check(order,'manual')}>{busy?'正在核对…':payment?.qrCode&&state==='ready'?'我已支付，核对到账':'重新核对'}</button>:null}
      {note?<p role="status" className="payment-note">{note}</p>:null}
      <p className="settings-caption">订单尾号 {order.id.slice(-6)}<br/>关闭后可在「支付记录」找回</p>
    </div>:null}
  </SettingsDialog>;
}
