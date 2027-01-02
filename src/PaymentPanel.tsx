import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight } from "lucide-react";
import type { api as apiType } from "./oneApi";
import { MembershipPanel } from "./MembershipPanel";
import { SettingsDialog } from "./SettingsControls";
import { PriceNotices } from "./PriceNotices";
import { CacheUsageDetails } from "./CacheUsageDetails";
import {PaymentCheckout,useOrderState,type CheckoutIntent} from './PaymentCheckout';
import {orderDate,orderLabel,orderLabels,type Order} from './paymentState';
const date = (s: string) => new Date(s).toLocaleString("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" });

export function PaymentPanel({ api, userId, refreshRevision = 0, showPriceDetails = true, onPaid }: { api: typeof apiType; userId: string; refreshRevision?: number; rate: number; balance?: number; reserved?: number; showPriceDetails?: boolean; onPaid: () => Promise<void> }) {
  const [pricesOpen, setPricesOpen] = useState(false), [revision, setRevision] = useState(0);
  const [pending,setPending]=useState<Order[]>([]);
  const [checkout,setCheckout]=useState<CheckoutIntent>();
  const [kind, setKind] = useState("usage");
  const [historyRevision,reloadHistory]=useState(0);
  const history=useRef<HTMLElement>(null);
  const refresh = useCallback(async () => { try{await onPaid();}finally{setRevision(n=>n+1);} }, [onPaid]);
  function orders(){
    setCheckout(undefined);setKind('orders');reloadHistory(n=>n+1);
    requestAnimationFrame(()=>history.current?.scrollIntoView({block:'nearest'}));
  }
  return <div className="power-dashboard">
    {kind==='usage'&&pending.length?<section className="payment-open-orders" aria-label="待确认订单">
      <h4>待确认订单</h4>{pending.map(order=><OrderAction key={order.id} order={order} onResume={order=>setCheckout({order})}/>)}
    </section>:null}
    <MembershipPanel api={api} revision={revision+refreshRevision} onChanged={refresh} onTopUp={()=>setCheckout({topUp:true})} onPurchase={(product,timing)=>setCheckout({product,timing})} />

    {showPriceDetails ? <button type="button" className="power-price-link" onClick={() => setPricesOpen(true)}>查看计费详情<ChevronRight size={14} /></button> : null}
    <section ref={history} className="power-history"><div className="settings-tabs" aria-label="账单类型">{[["usage", "使用记录"], ["orders", "支付记录"], ["ledger", "额度变动"]].map(([id, label]) => <button type="button" key={id} aria-pressed={kind === id} onClick={() => setKind(id)}>{label}</button>)}</div>{showPriceDetails?<details className="billing-explanation"><summary>计费说明与价格通知</summary><PriceNotices key={userId} api={api} userId={userId}/><p>使用记录查看每次消耗；额度变动查看赠送、扣除和调整。</p><button type="button" onClick={()=>setPricesOpen(true)}>查看计费详情</button></details>:null}<BillingHistory key={kind+historyRevision} api={api} kind={kind} onPending={setPending} revision={revision+refreshRevision} onResume={order=>setCheckout({order})} /></section>
    {checkout?<PaymentCheckout api={api} intent={checkout} onPaid={refresh} onOrders={orders} onClose={changed=>{
      setCheckout(undefined);if(changed)setRevision(n=>n+1);
    }}/>:null}
    {pricesOpen ? <SettingsDialog title="当前计费价格" onClose={() => setPricesOpen(false)}><CurrentPrices api={api} /></SettingsDialog> : null}
  </div>;
}

function CurrentPrices({ api }: { api: typeof apiType }) {
  const [prices, setPrices] = useState<any[] | null>(null), [query, setQuery] = useState(""), [page, setPage] = useState(1), [error, setError] = useState("");
  useEffect(() => { const abort = new AbortController(); api<{ prices: any[] }>("/api/pricing", { signal: abort.signal }).then(r => setPrices(r.prices)).catch(() => { if (!abort.signal.aborted) setError("暂时无法加载价格"); }); return () => abort.abort(); }, [api]);
  const filtered = (prices || []).filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase()));
  return <><p className="settings-caption">以下为实际费率，已包含优惠或服务费。计量单位由模型计算，不等于字数；每次实际消耗请查看账单。</p><input className="settings-search-input" aria-label="搜索模型价格" type="search" placeholder="搜索模型" value={query} onChange={e => { setQuery(e.target.value); setPage(1); }} /><div className="price-list">{filtered.slice((page - 1) * 6, page * 6).map(p => <article key={p.id}><strong>{p.name}</strong><span>{p.pricing?.label || "当前价格"}</span>{p.pricing?.longContext ? <small>≤ {p.pricing.longContext.thresholdInputTokens.toLocaleString()} 输入计量单位</small> : null}<p>{p.image !== undefined ? `${p.image} 额度 / 次` : `输入 ${p.input} / 输出 ${p.output} 电力 / 百万计量单位`}</p>{p.cachePrices ? <details><summary>缓存价格</summary><p>缓存读取 {p.cachePrices.read} / 基础写入 {p.cachePrices.write} / 1 小时写入 {p.cachePrices.write1h} 电力 / 百万计量单位</p></details> : null}{p.pricing?.longContext ? <details><summary>&gt; {p.pricing.longContext.thresholdInputTokens.toLocaleString()} 输入计量单位</summary><p>输入 {p.pricing.longContext.referenceInput * p.pricing.multiplier} / 输出 {p.pricing.longContext.referenceOutput * p.pricing.multiplier} 电力 / 百万计量单位</p>{p.pricing.longContext.referenceCache ? <p>缓存读取 {p.pricing.longContext.referenceCache.read * p.pricing.multiplier} / 基础写入 {p.pricing.longContext.referenceCache.write * p.pricing.multiplier} / 1 小时写入 {p.pricing.longContext.referenceCache.write1h * p.pricing.multiplier} 电力 / 百万计量单位</p> : null}<p>输入含缓存，超过阈值后整次调用采用此档；历史账单保留原价格。</p></details> : null}</article>)}</div>{error || !prices || !filtered.length ? <p className="settings-empty">{error || (!prices ? "正在加载…" : "暂无匹配模型")}</p> : null}<Pagination page={page} total={filtered.length} size={6} onChange={setPage} /></>;
}
function Pagination({ page, total, size, onChange }: { page: number; total: number; size: number; onChange: (page: number) => void }) {
  if(total<=size)return null;
  return <div className="settings-pagination"><button type="button" disabled={page <= 1} onClick={() => onChange(page - 1)}>上一页</button><span>{page} / {Math.max(1, Math.ceil(total / size))}</span><button type="button" disabled={page * size >= total} onClick={() => onChange(page + 1)}>下一页</button></div>;
}
function OrderAction({order,onResume}:{order:Order;onResume:(order:Order)=>void}){
  const state=useOrderState(order)!;
  return <div className="payment-order-action">
    <div><strong>{orderLabel(order)} · ¥{order.amountCny.toFixed(2)}</strong>
      <small>{state==='ready'?`${orderDate(order.expiresAt!)} 前有效`:orderLabels[state]} · 尾号 {order.id.slice(-6)}</small>
    </div>
    <button className="secondary" type="button" onClick={()=>onResume(order)}>{state==='ready'?'继续支付':'核对支付'}</button>
  </div>;
}

function OrderRow({order,onResume}:{order:Order;onResume:(order:Order)=>void}){
  const state=useOrderState(order)!;
  return <div className="billing-row payment-history-row">
    {order.status==='pending'?<OrderAction order={order} onResume={onResume}/>:null}
    <details>
      <summary>{order.status!=='pending'?<strong>{orderLabel(order)} · ¥{order.amountCny.toFixed(2)}</strong>:null}
        <small>{date(order.createdAt)} · {order.status==='pending'?'订单详情':orderLabels[state]}{order.membershipActivatedAt?' · 已激活':''}</small><ChevronRight size={15}/>
      </summary>
      <div className="billing-row-detail">
        {state==='expired'?<p>过期仅指付款码失效。如果已经付款，请核对这笔订单，无需再付。</p>:null}
        <p className="billing-order-id">编号 {order.id}</p>
      </div>
    </details>
  </div>;
}

function BillingHistory({api,kind,revision,onResume,onPending}:{
  api:typeof apiType;kind:string;revision:number;onPending:(orders:Order[])=>void;onResume:(order:Order)=>void;
}){
  const [page,setPage]=useState(1),[error,setError]=useState(""),[reload,setReload]=useState(0);
  type History={items:any[];total:number;pageSize:number;pendingOrders?:Order[]};
  const [data,setData]=useState<History|null>(null);
  useEffect(()=>{
    const abort=new AbortController();setData(null);setError("");
    api<History>(`/api/me/billing/history?kind=${kind}&page=${page}`,{signal:abort.signal,cache:'no-store'})
      .then(value=>{if(!abort.signal.aborted){setData(value);onPending(value.pendingOrders??[]);}})
      .catch(e=>{if(!abort.signal.aborted){onPending([]);setError(e.message);}});
    return()=>abort.abort();
  },[api,kind,page,revision,reload,onPending]);
  const statuses:Record<string,string>={pending:"处理中",success:"已完成",failed:"未完成",needs_review:"待核对",waived:"未扣费",paid:"已支付",cancelled:"已取消"};
  return <div className="billing-history">
    {error?<div className="settings-inline-error" role="status">{error} <button className="secondary" type="button" onClick={()=>setReload(n=>n+1)}>重新读取</button></div>:null}
    {!data?<p className="settings-empty">{error?"账单暂不可用":"正在加载…"}</p>:
      !data.items.length?<p className="settings-empty">{kind==="usage"?"还没有消耗记录":kind==="orders"?"还没有支付记录":"还没有额度流水"}</p>:
      data.items.map(row=>kind==='orders'?<OrderRow key={row.id} order={row} onResume={onResume}/>:<details className="billing-row" key={row.id}>
        <summary><span><strong>{row.title||row.modelNameSnapshot||"模型调用"}</strong>
          <small>{date(row.createdAt)}{row.status?` · ${statuses[row.status]||"已结算"}`:""}</small></span>
          <span className="billing-row-amount">{((row.amountMicros??row.chargedMicros??0)/1e6).toLocaleString("zh-CN",{maximumFractionDigits:6})} 电力<ChevronRight size={15}/></span>
        </summary>
        <div className="billing-row-detail">{kind==="usage"?<CacheUsageDetails row={row}/>:null}<p className="billing-order-id">编号 {row.id}</p></div>
      </details>)}
    {data?<Pagination page={page} total={data.total} size={data.pageSize} onChange={setPage}/>:null}
  </div>;
}
