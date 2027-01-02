import { useEffect, useRef, useState } from 'react';
import type { api as apiType } from './oneApi';
import type { MembershipCatalog, MembershipProduct } from '../server/memberships';
import { TOP_UP_CNY_PER_POWER } from '../server/permanentTopUp';
import './membership.css';
import { Pagination, SettingsDialog } from './SettingsControls';
import { InfoHint } from './InfoHint';
import { allowanceRules, monthlyAllowanceComparison, purchaseAction, purchaseTiming } from './noviceUx';
type Summary={topUpCnyPerPower?:number;keyGifts?:{startsAt:string;endsAt:string}[];permanentPowerMicros:number;withdrawablePowerMicros:number;withdrawalsEnabled:false;welcomeGift?:{months:number;startsAt:string}|null;enabled:boolean;annualDiscountPercent:number;products:MembershipProduct[];active:{tier:string;remainingPercent:number;resetsAt:string}|null;purchasedBalanceCny:number;pendingKeys:{id:string;label:string;ready:boolean}[];scheduled:{tier:string;startsAt:string;endsAt:string}[]};
export function MembershipPanel({api,revision,onPurchase,onTopUp,onChanged}:{api:typeof apiType;revision:number;onPurchase:(p:MembershipProduct,timing:string)=>void;onTopUp:()=>void;onChanged:()=>Promise<void>}) {
  const [data,setData]=useState<Summary|null>(null),[error,setError]=useState(''),[annual,setAnnual]=useState(false);
  const [plansOpen,setPlansOpen]=useState(false);
  useEffect(()=>{const c=new AbortController();api<Summary>('/api/me/membership',{signal:c.signal}).then(setData).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[api,revision]);
  async function activate(id:string){setError('');try{await api('/api/me/membership/activate',{method:'POST',body:JSON.stringify({orderId:id})});await onChanged();}catch(e){setError(e instanceof Error?e.message:'激活失败');}}
  if(!data)return <p role="status">{error || '正在读取会员状态…'}</p>;
  const endDates=[...(data.active?[data.active.resetsAt]:[]),...data.scheduled.map(p=>p.endsAt)];
  const membershipUntil=endDates.length?new Date(Math.max(...endDates.map(Date.parse))).toLocaleDateString('zh-CN'):'';
  function choose(p:MembershipProduct){setPlansOpen(false);onPurchase(p,purchaseTiming(p,data?.active?.tier));}
  return <section className="membership-panel"><div className="membership-heading"><strong>{data.active?(data.active.tier==='premium'?'高级会员':'普通会员'):'尚未开通会员'}</strong>{data.enabled?<button type="button" className="primary membership-manage" onClick={()=>setPlansOpen(true)}>{data.active?'续费或升级':'查看会员套餐'}</button>:null}</div>
    {data.active?<><div className="membership-remaining"><strong>{data.active.remainingPercent}%</strong><span>本期额度剩余 <InfoHint label="额度使用规则">{allowanceRules}</InfoHint></span></div><progress className={data.active.tier} aria-label="本期会员额度剩余" max={100} value={data.active.remainingPercent}/><div className="membership-dates"><span>本期到期：{new Date(data.active.resetsAt).toLocaleString('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})}{data.scheduled.some(p=>Date.parse(p.startsAt)===Date.parse(data.active!.resetsAt))?' · 届时重置':' · 同档续费到期后生效'}</span><span>会员有效至：{membershipUntil}</span></div></>:<p>当前没有生效的套餐额度，永久电力仍可使用。</p>}
    <section className="membership-permanent"><div><span>永久电力 <InfoHint label="永久电力说明">套餐额度优先使用，用完后扣永久电力。可提现电力是永久电力中的独立来源；充值和赠送不自动变为可提现收益。</InfoHint></span><strong>{((data.permanentPowerMicros??0)/1e6).toLocaleString('zh-CN',{maximumFractionDigits:6})}<small>电力</small></strong></div><div><span>其中可提现</span><strong>{((data.withdrawablePowerMicros??0)/1e6).toLocaleString('zh-CN',{maximumFractionDigits:6})}<small>电力</small></strong></div><p>长期有效 · 可用于消费<span>提现暂未开通</span></p></section>
    {data.topUpCnyPerPower===TOP_UP_CNY_PER_POWER?<div className="permanent-top-up">
      <span>每 {data.topUpCnyPerPower} 元充 1 永久电力，月额度用完后再扣。</span>
      <button type="button" className="primary membership-manage" onClick={onTopUp}>充值电力</button>
    </div>:null}
    {data.welcomeGift?<details className="membership-gift"><summary>已赠送 {data.welcomeGift.months} 个月普通会员</summary><p>{new Date(data.welcomeGift.startsAt).toLocaleDateString('zh-CN')} 起生效，赠送时长已计入会员安排。</p></details>:null}
    {data.keyGifts?.length?<details className="membership-gift">
      <summary>ONE Key 已赠送 {data.keyGifts.length} 个月普通会员</summary>
      <p>已计入会员安排，无需手动领取。</p>
      {data.keyGifts.map(g=><p key={g.startsAt}>{new Date(g.startsAt).toLocaleDateString('zh-CN')} 至 {new Date(g.endsAt).toLocaleDateString('zh-CN')}</p>)}
    </details>:null}
    {data.pendingKeys.map(o=><p key={o.id}>{o.label} · {o.ready?<button onClick={()=>void activate(o.id)}>激活会员</button>:'等待启动器交付'}</p>)}
    {data.scheduled.length?<details><summary>查看后续会员安排</summary>{data.scheduled.map((p,i)=><p key={i}>{p.tier==='premium'?'高级会员':'普通会员'}：{new Date(p.startsAt).toLocaleDateString('zh-CN')} — {new Date(p.endsAt).toLocaleDateString('zh-CN')}</p>)}</details>:null}
    {plansOpen?<SettingsDialog title="选择会员套餐" onClose={()=>setPlansOpen(false)}><div className="membership-panel membership-picker"><div className="settings-tabs"><button type="button" aria-pressed={!annual} onClick={()=>setAnnual(false)}>月付</button><button type="button" aria-pressed={annual} onClick={()=>setAnnual(true)}>年付{data.annualDiscountPercent?` · ${Number(((100-data.annualDiscountPercent)/10).toFixed(2))} 折`:''}</button></div><div className="membership-plans">{data.products.filter(p=>p.kind==='membership'&&p.months===(annual?12:1)).map(p=><article key={p.id} className={p.tier}><strong>{p.tier==='premium'?'高级会员':'普通会员'}</strong><b>¥{(p.amountFen/100).toFixed(2)}<small> / {annual?'年':'月'}</small></b><p className="membership-plan-value">{monthlyAllowanceComparison(p,data.products)}</p><p>{p.tier==='premium'?'适合高频使用、较长任务':'适合日常问答与轻量工作'}</p><p>{annual?'按月更新，共 12 次':'每月更新'} · 所有任务共用额度</p><button type="button" className="primary" onClick={()=>choose(p)}>{purchaseAction(p,data.active?.tier)}</button></article>)}</div><p className="settings-caption">月额度不累计；实际消耗取决于所用模型、资料量和任务内容。选择套餐不会立即扣款。</p><details><summary>另需购买 ONE Key？</summary><p>已有启动器无需再次购买。新购套餐在交付并绑定后激活附赠会员。</p>{data.products.filter(p=>p.kind==='key').map(p=><p key={p.id}>{p.label} · ¥{(p.amountFen/100).toFixed(2)} <button type="button" onClick={()=>choose(p)}>查看购买</button></p>)}</details></div></SettingsDialog>:null}
    {error?<p role="status" className="settings-inline-error">{error}</p>:null}
  </section>;
}
export function MembershipAdminPanel({api,users}:{api:typeof apiType;users:{id:string;username:string;defaultWorkspaceId:string}[]}) {
  const [data,setData]=useState<{config:MembershipCatalog;products:MembershipProduct[];orders:any[];rollout?:{giftedUsers:number;activatedAt:string}|null;accounts?:any[]}|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const [accountQuery, setAccountQuery] = useState("");
  const [accountPage, setAccountPage] = useState(1);
  const [orderQuery, setOrderQuery] = useState("");
  const [orderPage, setOrderPage] = useState(1);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [saleUser,setSaleUser]=useState(''),[saleProduct,setSaleProduct]=useState('standard-key'),[receipt,setReceipt]=useState('');
  const saleOperation=useRef<string|null>(null);
  const [deviceIds,setDeviceIds]=useState<Record<string,string>>({});
  async function load(){setData(await api('/api/admin/membership'));}
  useEffect(()=>{void load().catch(e=>setError(e.message));},[api]);
  async function save(){if(!data)return;setBusy(true);setError('');setMessage('');try{await api('/api/admin/membership',{method:'PUT',body:JSON.stringify(data.config)});await load();setMessage('会员配置已保存，新订单使用新配置，已购套餐保留快照。');}catch(e){setError(e instanceof Error?e.message:'保存失败');}finally{setBusy(false);}}
  async function fulfill(id:string){setBusy(true);setError('');try{await api(`/api/admin/membership/orders/${encodeURIComponent(id)}/fulfill`,{method:'POST',body:JSON.stringify({deviceId:deviceIds[id]})});await load();}catch(e){setError(e instanceof Error?e.message:'交付失败');}finally{setBusy(false);}}
  async function recordSale(){const user=users.find(u=>u.id===saleUser);if(!user)return;setBusy(true);setError('');saleOperation.current??=crypto.randomUUID();try{await api('/api/admin/membership/key-sales',{method:'POST',body:JSON.stringify({operationId:saleOperation.current,userId:user.id,workspaceId:user.defaultWorkspaceId,productId:saleProduct,paymentReference:receipt})});saleOperation.current=null;setReceipt('');await load();setMessage('首购订单已记录；交付启动器后，用户首次登录自动激活附赠会员。');}catch(e){setError(e instanceof Error?e.message:'记录失败');}finally{setBusy(false);}}
  const fields:[keyof MembershipCatalog,string,number][]=[['standardMonthlyFen','普通月付（元）',100],['premiumMonthlyFen','高级月付（元）',100],['standardMonthlyMicros','普通月额度（后台电力）',1e6],['premiumMonthlyMicros','高级月额度（后台电力）',1e6],['annualDiscountBps','年付优惠（% OFF）',100],['standardKeyFen','普通启动器套餐（元）',100],['premiumKeyFen','高级启动器套餐（元）',100],['includedMonths','启动器附赠月数',1]];
  if(!data)return <p>{error||'正在加载会员配置…'}</p>;
  const accounts = (data.accounts ?? []).filter(a => a.username.toLowerCase().includes(accountQuery.trim().toLowerCase()));
  const orders = data.orders.map(order => ({
    ...order, username: users.find(u => u.id === order.userId && u.defaultWorkspaceId === order.workspaceId)?.username
  })).filter(order => (!pendingOnly || (order.product.kind === "key" && order.status === "paid" && !order.fulfilled)) &&
    [order.username, order.userId, order.id, order.product.label, order.fulfilledDeviceId]
      .some(value => value?.toLowerCase().includes(orderQuery.trim().toLowerCase())));
  return <section className="membership-panel">
    <h3>会员与启动器</h3>
    {message && <p role="status">{message}</p>}
    {error && <p role="alert" className="settings-inline-error">{error}</p>}
    <details><summary>套餐配置与价格</summary><p>原有余额保留。会员额度按激活日每月更新，不累计；年付分 12 次发放。个人账号每 7 元可充 1 永久电力，月额度用完后再扣。消耗按模型定价结算。</p>{data.rollout?<p role="status">老用户赠送已执行：{data.rollout.giftedUsers} 人，各 3 个月普通会员。赠送时长接在已购会员之后。</p>:null}<label className="membership-toggle"><input type="checkbox" checked={data.config.enabled} onChange={e=>setData({...data,config:{...data.config,enabled:e.target.checked}})}/>开放会员购买（保存后生效）</label>
    <div className="membership-fields">{fields.map(([k,label,scale])=><label key={k}>{label}<input type="number" min="0" step={scale===100?'0.01':scale===1e6?'0.000001':'1'} value={Number(data.config[k])/scale} onChange={e=>setData({...data,config:{...data.config,[k]:Math.round(Number(e.target.value)*scale)}})}/></label>)}</div>
    <button className="primary" disabled={busy} onClick={()=>void save()}>保存会员配置</button>
    <table><thead><tr><th>套餐</th><th>实付</th><th>月额度</th><th>发放次数</th></tr></thead><tbody>{data.products.map(p=><tr key={p.id}><td>{p.label}</td><td>¥{(p.amountFen/100).toFixed(2)}</td><td>{p.monthlyMicros/1e6}</td><td>{p.months}</td></tr>)}</tbody></table>
    </details>
    <details><summary>记录已收款的启动器首购</summary><p>仅补录已核实收款的线下首购。请核对已有账号和套餐，提交后按当前价格记录，不会再次扣款。</p><label>账号<select value={saleUser} disabled={!!saleOperation.current} onChange={e=>setSaleUser(e.target.value)}><option value="">选择账号</option>{users.map(u=><option key={u.id} value={u.id}>{u.username}</option>)}</select></label><label>首购套餐<select value={saleProduct} disabled={!!saleOperation.current} onChange={e=>setSaleProduct(e.target.value)}>{data.products.filter(p=>p.kind==='key').map(p=><option key={p.id} value={p.id}>{p.label} · ¥{p.amountFen/100}</option>)}</select></label><label>已到账收款凭据<input value={receipt} disabled={!!saleOperation.current} onChange={e=>setReceipt(e.target.value)} placeholder="真实收款订单号或银行流水号"/></label><button disabled={busy||!saleUser||receipt.trim().length<6||!data.config.enabled} onClick={()=>void recordSale()}>记录首购</button>{saleOperation.current?<button disabled={busy} onClick={()=>{saleOperation.current=null;setMessage('重试已取消；再次提交前请核对订单列表是否已入账。');}}>取消重试</button>:null}</details>
    <details open>
      <summary>会员状态 · {data.accounts?.length ?? 0} 人</summary>
      <input type="search" placeholder="搜索会员登录名" aria-label="搜索会员登录名" value={accountQuery}
        onChange={e => { setAccountQuery(e.target.value); setAccountPage(1); }}/>
      {accounts.length ? <table>
        <thead><tr><th>账号</th><th>当前档位</th><th>剩余月额度</th><th>更新日期</th></tr></thead>
        <tbody>{accounts.slice((accountPage - 1) * 10, accountPage * 10).map(a =>
          <tr key={a.workspaceId + ':' + a.userId}>
            <td>{a.username}</td><td>{a.active ? a.active.tier === 'premium' ? '高级会员' : '普通会员' : '已到期 / 待生效'}</td>
            <td>{a.active ? a.active.remainingPercent + '%' : '—'}</td>
            <td>{a.active ? new Date(a.active.resetsAt).toLocaleDateString('zh-CN') : '—'}</td>
          </tr>)}</tbody>
      </table> : <p>{accountQuery ? '没有匹配的会员' : '暂无会员账号'}</p>}
      <Pagination total={accounts.length} page={accountPage} onChange={setAccountPage}/>
    </details>
    <details>
      <summary>套餐订单与交付 · 最近 {data.orders.length} 笔</summary>
      <div className="ops-list-toolbar">
        <label>搜索订单<input type="search" placeholder="账号、订单号、套餐或设备编号" value={orderQuery}
          onChange={e => { setOrderQuery(e.target.value); setOrderPage(1); }}/></label>
        <label>交付状态<select value={pendingOnly ? "pending" : "all"}
          onChange={e => { setPendingOnly(e.target.value === "pending"); setOrderPage(1); }}>
          <option value="all">全部订单</option><option value="pending">已付款待交付</option>
        </select></label>
      </div>
      {!orders.length && <p>{data.orders.length ? '没有匹配的订单' : '暂无套餐订单'}</p>}
      {orders.slice((orderPage - 1) * 10, orderPage * 10).map(o =>
        <article key={o.id}>
          <p><strong>{o.product.label}</strong> · ¥{o.amountCny} · {o.status === 'paid' ? '已支付' : o.status === 'cancelled' ? '已取消' : '待支付'}</p>
          <p>账号 {o.username || o.userId} · 订单 {o.id}</p>
          <small>用户 {o.userId} · 空间 {o.workspaceId}</small>
          {o.product.kind === 'key' && o.status === 'paid' && (o.fulfilled
            ? <p>已交付 {o.fulfilledDeviceId} · {o.membershipActivatedAt ? '会员已激活' : '等待用户激活'}</p>
            : <label>已绑定此账号的设备编号<input value={deviceIds[o.id] ?? ''} onChange={e => setDeviceIds({...deviceIds, [o.id]:e.target.value})}/>
              <button type="button" disabled={busy || !deviceIds[o.id]} onClick={() => void fulfill(o.id)}>确认交付</button></label>)}
        </article>)}
      <Pagination total={orders.length} page={orderPage} onChange={setOrderPage}/>
    </details>
  </section>;
}
