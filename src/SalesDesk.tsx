import {useEffect,useState,type FormEvent} from 'react';
import {Copy,RefreshCw,Ticket} from 'lucide-react';
import {SettingsDialog,Pagination} from './SettingsControls';
import type {api as Api} from './oneApi';
import type {salesReport,ownReport} from '../server/referralRoutes';

type Report=ReturnType<typeof salesReport>;
type Mine=ReturnType<typeof ownReport>;
type Props={api:typeof Api};
type Save=(p:Record<string,unknown>,message:string)=>Promise<boolean>;
const cash=(fen:number)=>'¥'+(fen/100).toLocaleString('zh-CN',{minimumFractionDigits:2,maximumFractionDigits:2});
const pct=(bps:number)=>String(bps/100)+'%';
const when=(iso?:string)=>iso?new Date(Date.parse(iso)+28800000).toISOString().slice(0,16).replace('T',' '):'—';
const message=(e:unknown)=>e instanceof Error?e.message:'加载失败，请重试';
const labels:Record<string,string>={estimated:'试算中',issued:'待核对',held:'已暂缓',reviewed:'已核对',paid:'已到账'};
const delivery={paid:'已付款',shipped:'已发货',delivered:'已签收',refunding:'退款中',refunded:'已退款'};
const kinds={hardware:'硬件',membership:'付费会员',principal:'充值本金'};
const endpoint='/api/admin/referrals';
const amount=(v:FormDataEntryValue|null)=>typeof v==='string'&&/^\d+(\.\d{1,2})?$/.test(v)?Math.round(Number(v)*100):-1;
export function MySales({api}:Props){
  const [open,setOpen]=useState(false),[data,setData]=useState<Mine>(),[notice,setNotice]=useState('');
  useEffect(()=>{
    if(!open)return;
    const c=new AbortController();setData(undefined);setNotice('');
    api<Mine>('/api/me/referrals',{method:'POST',signal:c.signal}).then(d=>{if(!c.signal.aborted)setData(d);})
      .catch(e=>{if(!c.signal.aborted)setNotice(message(e));});
    return ()=>c.abort();
  },[open,api]);
  return <>
    <button type="button" onClick={()=>setOpen(true)}><Ticket size={16}/>我的推荐</button>
    {open&&<SettingsDialog title="我的推荐" onClose={()=>setOpen(false)}>
      <div className="one-sales">
        {notice&&<p role="status">{notice}</p>}
        {!data&&!notice&&<p>正在核对推荐记录…</p>}
        {data&&<>
          {data.active?<div className="sales-ticket"><span>推荐码</span><strong>{data.code}</strong><button onClick={async()=>{
            try{await navigator.clipboard.writeText(data.code);setNotice('已复制推荐码');}catch{setNotice('请选中推荐码手动复制');}
          }}><Copy size={15}/>复制</button></div>:<p>推荐码已停用，原有账单仍可查看。</p>}
          <p>硬件推荐比例 {pct(data.rateBps)}，符合条件的付费消耗按 10% 试算。每月 5 日汇总上月已确认的记录。</p>
          <h3>累计佣金（含试算）　{cash(data.totalCents)}</h3>
          <div className="sales-scroll"><table><thead><tr><th>账期</th><th>硬件</th><th>消耗</th><th>合计</th><th>进度</th></tr></thead>
            <tbody>{data.bills.map(b=><tr key={b.month+b.status}><td>{b.month}</td><td>{cash(b.hardwareCents)}</td><td>{cash(b.powerCents)}</td><td>{cash(b.totalCents)}</td><td>{labels[b.status]}</td></tr>)}</tbody></table></div>
          {!data.bills.length&&<p>暂无账单。订单完成签收和售后核对后，佣金会出现在这里。</p>}
        </>}
      </div>
    </SettingsDialog>}
  </>;
}

const sections=['订单与分成','推荐人与费率','长期归属','月度账单'] as const;
export function SalesDesk({api}:Props){
  const [tab,setTab]=useState<number>(0),[data,setData]=useState<Report>(),[pending,setPending]=useState(false);
  const [version,setVersion]=useState(0),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [q,setQ]=useState(''),[page,setPage]=useState(1);
  useEffect(()=>{
    const c=new AbortController();setPending(true);setError('');
    api<Report>(endpoint,{signal:c.signal}).then(d=>{if(!c.signal.aborted)setData(d);})
      .catch(e=>{if(!c.signal.aborted){setData(undefined);setError(message(e));}})
      .finally(()=>{if(!c.signal.aborted)setPending(false);});
    return ()=>c.abort();
  },[api,version]);
  async function save(p:Record<string,unknown>,success:string){
    if(!data||pending)return false;
    setPending(true);setNotice('');setError('');
    try{
      await api(endpoint,{method:'POST',body:JSON.stringify({...p,revision:data.revision})});
      setNotice(success);setVersion(v=>v+1);return true;
    }catch(e){setError(message(e));setPending(false);return false;}
  }
  const contains=(...fields:unknown[])=>fields.join(' ').toUpperCase().includes(q.trim().toUpperCase());
  const slice=<T,>(items:T[])=>items.slice((page-1)*10,page*10);
  const orders=data?.orders.filter(o=>contains(o.orderNo,o.seller,...o.units.flatMap(u=>[u.serial,u.oneNumber])))??[];
  const sellers=data?.sellers.filter(s=>contains(s.oneNumber,s.code))??[];
  const bindings=data?.bindings.filter(b=>contains(b.source,b.seller,b.customer))??[];
  const bills=data?[...data.draft,...data.statements].filter(b=>contains(b.month,b.seller,labels[b.status],...b.lines.map(l=>l.source))):[];
  const count=[orders,sellers,bindings,bills][tab].length;
  const units=data?.orders.filter(o=>!o.status.startsWith('refund')).flatMap(o=>o.units.filter(u=>u.netCents))??[];
  return <section className="one-sales">
    <header className="section-toolbar"><h3>销售与月结</h3>
      <button type="button" disabled={pending} onClick={()=>{setNotice('');setVersion(v=>v+1);}}><RefreshCw size={14}/>刷新</button>
    </header>
    {data&&<div className="sales-run">
      <div><strong>{units.length}</strong> 件有效购买</div>
      <div>{data.orders.filter(o=>o.status==='delivered'&&!o.releasedAt).length} 单待核对售后</div>
      <div>{data.orders.filter(o=>o.releasedAt).length} 单已核对</div>
      <div>待核对 {data.reviewCount} 项</div>
    </div>}
    <nav className="settings-tabs sales-tabs" aria-label="销售管理">{sections.map((name,i)=>
      <button key={name} type="button" aria-pressed={tab===i} onClick={()=>{setTab(i);setQ('');setPage(1);setNotice('');}}>{name}</button>)}</nav>
    {error&&<p className="sales-error" role="alert">{error}</p>}
    <div aria-live="polite">{pending?'正在核对数据…':notice}</div>
    {data&&<fieldset disabled={pending}>
      {tab===0&&<OfflineEntry save={save}/>}
      {tab===1&&<SellerForm save={save} sellers={data.sellers}/>}
      {tab===3&&<><p>每月 5 日按北京时间出上月账单。硬件需核实签收及售后，消费按有效净实付试算 10%。核对与登记回执均不会发起付款。</p>
        <details className="quiet-details"><summary>登记会员或充值退款</summary>
          <p>仅登记已实际退还的款项，更新佣金差额。不会退钱或修改用户电力。</p>
          <form className="sales-form" onSubmit={async e=>{
            e.preventDefault();const f=e.currentTarget,v=new FormData(f);
            if(await save({action:'paymentRefund',orderId:v.get('id'),id:v.get('receipt'),amountFen:amount(v.get('fen')),confirm:true},'退款已登记，差额计入待出账记录'))f.reset();
          }}>
            <label>原支付单号<input name="id" required/></label><label>退款回执号<input required minLength={6} name="receipt"/></label>
            <label>实退金额（元）<input name="fen" required type="number" min=".01" step=".01"/></label>
            <label><input type="checkbox" required/> 已核实退款</label><button>登记退款</button>
          </form>
        </details></>}
      <div className="sales-search"><input type="search" value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}
        placeholder={['订单号、ONE 号或设备序列号','ONE 号或推荐码','ONE 号或订单号','账期、ONE 号或业务单号'][tab]} aria-label="搜索销售记录"/><span>{count} 条</span></div>
      {tab===0&&slice(orders).map(o=><OrderRow key={o.orderNo} order={o} inventory={data.inventory} save={save}/>)}
      {tab===1&&slice(sellers).map(s=><article className="sales-record" key={s.code}>
        <div className="sales-row"><b>ONE {s.oneNumber??'账号待核对'}</b><span>{s.code}</span><span>硬件 {pct(s.rateBps)}</span><strong>{!s.active?'已停用':s.linked?'可推荐':'待绑定微信'}</strong></div>
        <div className="sales-meta">长期归属 {s.customers} 人　未出账 {cash(s.totalCents)}　已出账未付 {cash(s.pendingCents)}　已到账 {cash(s.paidCents)}</div>
      </article>)}
      {tab===2&&slice(bindings).map(b=><article key={b.source} className="sales-record">
        <div className="sales-row"><b>用户 {b.customer??'待核对'}</b><strong>推荐人 {b.seller}</strong></div>
        <div className="sales-meta">{when(b.boundAt)}　首次有效来源 {b.source}</div>
      </article>)}
      {tab===3&&slice(bills).map(b=><Bill key={b.userId+b.month+b.status} bill={b} save={save}/>)}
      {!count&&<div className="sales-empty">{q?'没有找到符合条件的记录。':[
        '等待呆猫同步已付款订单。新盘由制作器领号，订单只负责购买和分成。',
        '用已有 ONE 号设置推荐人，用户也可以在「我的推荐」自行生成推荐码。',
        '这里保留旧批次已确认的推荐关系。新盘激活不会改动已有归属。',
        '暂无可结算明细。签收后请在订单与分成中完成售后核对。'
      ][tab]}</div>}
      <Pagination total={count} page={page} onChange={setPage}/>
    </fieldset>}
  </section>;
}


function SellerForm({save,sellers}:{save:Save;sellers:Report['sellers']}){
  const [number,setNumber]=useState('');
  const target=sellers.find(s=>s.oneNumber===number);
  const submit=async(e:FormEvent<HTMLFormElement>)=>{
    e.preventDefault();const v=new FormData(e.currentTarget);
    if(await save({action:'configure',oneNumber:number,rateBps:amount(v.get('rate')),active:v.get('state')==='active'},'设置已保存。已成交订单仍沿用原费率。'))setNumber('');
  };
  return <><p>普通推荐默认 5%，代理最高 30%。新费率只影响新订单。停用后不能再用此码下单，已产生的明细保留。</p>
    <form className="sales-form" onSubmit={submit}>
      <label>销售 ONE 号<input value={number} inputMode="numeric" pattern="[1-9][0-9]{8}" required placeholder="输入 9 位号码"
        onChange={e=>setNumber(e.target.value.replace(/\s/g,''))}/></label>
      <label>硬件比例（%）<input key={'r'+target?.code} name="rate" type="number" min="0" max="30" required defaultValue={(target?.rateBps??500)/100} step=".01"/></label>
      <label>推荐资格<select key={'s'+target?.code} name="state" defaultValue={target?.active===false?'inactive':'active'}>
        <option value="active">启用</option><option value="inactive">停用</option>
      </select></label><button className="primary" type="submit">{target?'更新费率与资格':'创建推荐码'}</button>
    </form></>;
}
function OrderRow({order:o,inventory,save}:{order:Report['orders'][number];inventory:string[];save:Save}){
  const canShip=!o.status.startsWith('refund')&&!o.orderOnly;
  const orderOnly=!o.units.some(u=>u.serial);
  const complete=orderOnly||o.units.every(u=>!u.netCents||u.serial);
  return <article className="sales-record">
    <div className="sales-row"><b>{o.orderNo}</b><strong>{delivery[o.status]}</strong></div>
    <div className="sales-meta">{when(o.paidAt)}　{o.seller==='直销'?'直销':'销售 '+o.seller}　成交费率 {pct(o.rateBps)}</div>
    {orderOnly&&<p>新盘无需配号。设备归属由用户首次微信激活确定。</p>}
    {o.units.map(u=><div className="sales-piece" key={u.item}>
      <span>第 {u.item} 件　{cash(u.netCents)}{u.paidCents!==u.netCents&&<small>　已退 {cash(u.paidCents-u.netCents)}</small>}</span>
      {u.serial?<b>{u.serial}</b>:canShip&&u.netCents>0&&inventory.length>0?<details className="quiet-details"><summary>仅旧批次配号</summary><form className="sales-row" onSubmit={e=>{
        e.preventDefault();void save({action:'assign',orderNo:o.orderNo,item:u.item,serial:new FormData(e.currentTarget).get('serial')},'已配号，请按序列号核对出库。');
      }}>
        <select required name="serial" aria-label={'第'+u.item+'件序列号'} defaultValue=""><option value="">{inventory.length?'选择序列号':'暂无可用库存'}</option>
          {inventory.map(n=><option key={n}>{n}</option>)}</select><button disabled={!inventory.length}>确认配号</button>
      </form></details>:null}
      {u.serial&&!u.activeAt&&canShip&&u.netCents>0&&inventory.length>0&&<details>
        <summary>更换配号</summary>
        <form className="sales-form" onSubmit={e=>{e.preventDefault();void save({action:'assign',orderNo:o.orderNo,item:u.item,previous:u.serial,serial:new FormData(e.currentTarget).get('serial')},'已更换配号，原盘不能再激活');}}>
          <select name="serial" required aria-label="替换设备">{inventory.map(n=><option key={n}>{n}</option>)}</select>
          <label><input type="checkbox" required/> 停用原盘的激活资格</label><button>确认更换</button>
        </form></details>}
      {u.serial&&<small>{u.activeAt?'激活账号 '+(u.oneNumber??'待核对'):'尚未激活'}</small>}
    </div>)}
    {o.channel==='manual'&&o.status==='paid'&&complete&&
      <form className="sales-row" onSubmit={e=>{e.preventDefault();void save({action:'offlineDelivery',orderNo:o.orderNo,orderOnly,confirm:true},'线下签收已登记');}}>
        <label><input type="checkbox" required/> 已核实客户收货</label><button>登记签收</button>
      </form>}
    {o.channel==='manual'&&o.status!=='refunded'&&<details className="quiet-details">
      <summary>登记线下退款</summary>
      <form className="sales-form" onSubmit={async e=>{
        e.preventDefault();const f=e.currentTarget,d=new FormData(f);
        if(await save({action:'offlineRefund',orderNo:o.orderNo,item:Number(d.get('item')),reference:String(d.get('ref')).trim().toUpperCase(),cents:amount(d.get('cents')),confirm:true},'退款凭据已登记'))f.reset();
      }}>
        <label>件号<select name="item">{o.units.filter(u=>u.netCents>0).map(u=><option value={u.item} key={u.item}>第 {u.item} 件</option>)}</select></label>
        <label>退款凭据号<input name="ref" required minLength={6} maxLength={64}/></label>
        <label>已退金额（元）<input name="cents" required type="number" min=".01" step=".01"/></label>
        <label><input type="checkbox" required/> 已核实退款</label><button>登记冲减</button>
      </form>
    </details>}
    {!complete&&canShip&&<p>这笔旧批次订单只配了部分设备，请核对其余件号。</p>}
    {o.releasedAt?<p>售后已核对　{when(o.releasedAt)}</p>:o.status==='delivered'&&complete&&
      <form className="sales-row" onSubmit={e=>{e.preventDefault();void save({action:'release',orderNo:o.orderNo,orderOnly,confirm:true},'已核对，符合条件的佣金已计入试算。');}}>
        <label><input required type="checkbox"/> 已核实签收、退款及售后期</label><button>计入月结</button>
      </form>}
  </article>;
}
function Bill({bill:b,save}:{bill:Report['statements'][number]|Report['draft'][number];save:Save}){
  const net=b.status==='estimated'?{}:{netCents:b.netCents,months:b.months};
  const review=(status:string,receipt?:FormDataEntryValue|null)=>save({...net,action:'review',userId:b.userId,month:b.month,status,receipt,confirm:status==='paid'},'账单已更新');
  return <details className="sales-record">
    <summary><b>{b.month}　{b.seller}</b>　{labels[b.status]}　<strong>{cash(b.totalCents)}</strong>
      <span className="sales-meta">　硬件 {cash(b.hardwareCents)}　消费 {cash(b.powerCents)}</span>
    </summary>
    <div className="sales-scroll"><table><thead><tr><th>发生时间</th><th>来源</th><th>业务单号 / 件号</th><th>净额变化</th><th>比例</th><th>佣金</th></tr></thead>
      <tbody>{b.lines.map(l=><tr key={l.source}><td>{when(l.at)}</td><td>{kinds[l.kind]}</td><td>{l.source.slice(l.source.indexOf('/')+1)}</td>
        <td>{cash(l.baseCents)}</td><td>{pct(l.rateBps)}</td><td>{cash(l.cents)}</td></tr>)}</tbody></table></div>
    {net.months?.includes(',')&&<p>跨月核对　{net.months}，全部核对后合计 {cash(net.netCents!)}。登记到账将同时核销这些账单。</p>}
    {b.status==='paid'?<p>到账回执　{b.receipt}</p>:b.status!=='estimated'&&<div className="sales-row">
      {b.status!=='held'&&<button onClick={()=>void review('held')}>暂缓</button>}
      {b.status!=='reviewed'?<button onClick={()=>void review('reviewed')}>确认核对</button>:
        <form className="sales-form" onSubmit={e=>{e.preventDefault();void review('paid',new FormData(e.currentTarget).get('receipt'));}}>
          <label>外部到账回执<input required name="receipt" minLength={6}/></label><label><input type="checkbox" required/> 已核实到账</label><button>登记到账</button>
        </form>}
    </div>}
  </details>;
}


function OfflineEntry({save}:{save:Save}){
  const [amounts,setAmounts]=useState('');
  const pieces=amounts.trim().split(/[，,、\s]+/).filter(Boolean).map(amount);
  const valid=!!pieces.length&&pieces.length<=100&&pieces.every(n=>n>0&&n<=10000000);
  return <details className="quiet-details">
    <summary>登记已收款的线下订单</summary>
    <p>仅用于商城外已核实的收款。呆猫订单由系统同步，请勿重复登记。购买人填内部编号，无需姓名或手机号。本页只记销售业绩，不发起收款，不改变线上二购资格。</p>
    <form className="sales-form" onSubmit={async e=>{
      e.preventDefault();const f=e.currentTarget,d=new FormData(f);
      const read=(k:string)=>String(d.get(k)??'').trim().toUpperCase();
      if(valid&&await save({action:'manual',orderNo:'OFF-'+read('order'),buyerReference:read('buyer'),code:read('code'),paidAt:read('paid')+'+08:00',unitCents:pieces,confirm:true},'线下收款已登记。客户收货后，请登记签收。')){
        f.reset();setAmounts('');
      }
    }}>
      <label>收款凭据号<input required name="order" pattern="[a-zA-Z0-9_\-]{4,48}" placeholder="英文或数字，至少 4 位"/></label>
      <label>购买人编号<input required name="buyer" pattern="[a-zA-Z0-9_\-]{4,48}" placeholder="内部编号，至少 4 位"/></label>
      <label>付款时间（北京）<input type="datetime-local" name="paid" step="1" required/></label>
      <label>推荐码<input name="code" placeholder="直销留空" pattern="[Rr][A-Fa-f0-9]{10}"/></label>
      <label>逐件净实收（元）<input required placeholder="如 399，379.05" value={amounts} onChange={e=>setAmounts(e.target.value)}/></label>
      <strong>{valid?pieces.length+' 件，合计 '+cash(pieces.reduce((a,n)=>a+n,0)):'请按件输入金额，逗号分隔'}</strong>
      <label><input type="checkbox" required/> 已核对收款和来源，自购不填本人码</label>
      <button className="primary" disabled={!valid}>登记线下单</button>
    </form>
  </details>;
}
