import {useEffect,useState} from 'react';
import type {api as Api} from './oneApi';
import type {productMetrics} from '../server/productMetrics';
import {Pagination,SearchPicker} from './SettingsControls';
import './product-metrics.css';

type Metrics=Omit<ReturnType<typeof productMetrics>,'users'>&{users:{items:ReturnType<typeof productMetrics>['users'];total:number}};
const pct=(n:number|null)=>n===null?'—':(n*100).toFixed(1)+'%';
const power=(n:number)=>n>0&&n<1000?'<0.001':(n/1e6).toLocaleString('zh-CN',{maximumFractionDigits:3});
const states:Record<string,string>={active:'近 7 天活跃',at_risk:'待唤回',dormant:'沉默',never:'尚无完成记录'};
const amount=(n:number)=>'¥'+n.toFixed(2);
const sample=({retained,eligible}:{retained:number;eligible:number})=>retained+' / '+eligible+' 个完整观察样本';
const tabs=['用户与增长','Skills 排行','电力与收款','账号明细'];
const ranks=[['deliveredUsers','交付人数'],['users','使用人数'],['opens','详情打开'],['runs','执行次数'],['chargedMicros','实扣电力'],['repeatRate','7 日复用']] as const;
const sources:Record<string,string>={self_registered:'自主',wechat:'微信',provisioned:'手工'};
function Cards({items}:{items:(string|number)[][]}){
  return <div className="metrics-grid">{items.map(([title,value,hint])=><article key={title}><span>{title}</span><strong>{value}</strong><small>{hint}</small></article>)}</div>;
}

function SkillRanking({data,change}:{data:Metrics;change:(days:7|30)=>void}){
  const [query,setQuery]=useState(''),[sort,setSort]=useState<typeof ranks[number][0]>('deliveredUsers');
  const {rows,days,power:usage}=data.skills;
  const list=rows.filter(r=>r.name.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>(b[sort]??-1)-(a[sort]??-1));
  const openCount=(n:number)=>data.summary.visitSince===null?'—':n;
  return <>
    <div className="ops-controls">
      <div className="settings-tabs">{([7,30] as const).map(n=><button type="button" key={n} aria-pressed={days===n} onClick={()=>change(n)}>近 {n} 天</button>)}</div>
      <input type="search" aria-label="搜索 Skill" value={query} placeholder="搜索 Skill" onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="排行依据" value={sort} onChange={e=>setSort(e.target.value as typeof sort)}>{ranks.map(([id,label])=><option key={id} value={id}>按{label}排序</option>)}</select>
    </div>
    <div className="ops-strip"><b>{rows.filter(r=>r.runs>0).length} 项有执行记录</b><span>{rows.filter(r=>r.visible>0).length} 项当前已开放</span><span>直接实扣 {power(usage.direct)} 电力</span></div>
    <p className="ops-note">{rows.some(r=>r.runs)?'按功能合并各版本和同一任务的重试。':'所选时段没有可核验的执行记录。'}仅统计普通个人账号。表格可横向滚动查看使用来源与成本。</p>
    <div className="metrics-table-wrap ops-sticky" tabIndex={0} role="region" aria-label="Skills 使用排行">
      <table><thead><tr>{['Skill','交付人数','使用人数','详情打开','执行次数','交付率','7 日复用','实扣电力','单次交付耗电','供应成本¹','可见人数','打开人数','手动选择','主动执行','自动执行','来源未知','交付 / 已结束','观察 / 复用'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{list.map(r=><tr key={r.id}>
        <td>{r.name}<small>{r.versions.length?' · '+r.versions.map(v=>'v'+v).join(' / '):r.visible?'':' · 未开放'}</small></td>
        <td><b>{r.deliveredUsers}</b></td><td>{r.users}</td><td>{openCount(r.opens)}</td><td>{r.runs}</td>
        <td>{pct(r.rate)}</td><td>{pct(r.repeatRate)}</td><td>{power(r.chargedMicros)}</td><td>{r.deliveries?power(r.chargedMicros/r.deliveries):'—'}</td>
        <td>{r.unknownCost?'待核对':power(r.costMicros)}</td><td>{r.visible}</td><td>{openCount(r.openers)}</td><td>{openCount(r.selections)}</td><td>{r.manual}</td><td>{r.automatic}</td>
        <td>{r.runs-r.manual-r.automatic}</td><td>{r.deliveries} / {r.finished}</td><td>{r.mature} / {r.repeated}</td>
      </tr>)}</tbody></table>
    </div>
    {!list.length?<p className="settings-empty">没有符合条件的 Skill</p>:null}
    <details className="quiet-details"><summary>排行、复用与计费规则</summary>
      <p>可见人数按当前开放范围计算。详情打开和手动选择仅统计开始采集后的动作。选择后没有执行的任务不计入使用。旧任务缺少选择记录时，保留来源未知。</p>
      <p>每项 Skill 按实际执行的任务统计，交付率取完成交付数除以已结束任务数。同一任务可以使用多项 Skill，跨行人数和任务数不能相加。</p>
      <p>7 日复用观察截至昨天已满 7 天、首次有交付的最近 {days} 天用户群。首次交付后第 1 至 7 个自然日，再次交付该功能算复用。样本为空显示横线。</p>
      <p>¹ 成本按电力计量。单次交付耗电取该功能直接实扣除以交付次数，包含已计费的重试。无明确归属、共用调用的电力单列，避免重复计入。</p>
    </details>
  </>;
}

function Overview({data}:{data:Metrics}){
  const s=data.summary, peak=Math.max(1,...data.daily.map(d=>Math.max(d.activeUsers,d.visits??0)));
  return <>
    <Cards items={[
      ['今日有效活跃',s.dau,'近 7 天 '+s.wau+' 人 · 近 30 天 '+s.mau+' 人'],
      ['近 30 天访问次数',s.visits30??'—',s.visitSince?'访问 '+s.visitors30+' 人 · Key 登录 '+s.logins30+' 次':'等待首次采集 · Key 登录 '+s.logins30+' 次'],
      ['近 30 天新增',s.newAccounts30,'近 7 天新增 '+s.newAccounts7+' 人'],
      ['近 30 天实扣电力',power(s.consumedMicros30),s.unknownCost30?s.unknownCost30+' 笔成本待核对':'供应成本 '+power(s.costMicros30)+' 电力']
    ]}/>
    <div className="ops-chart"><div className="ops-strip"><b>近 30 天趋势</b><span>● 有效活跃人数</span><span>○ 访问次数</span></div>
      <div className="ops-bars" role="img" aria-label="最近 30 天活跃人数和访问次数，详细数据见每日明细">{data.daily.map(r=><div key={r.date} title={r.date+'　活跃 '+r.activeUsers+' 人，访问 '+(r.visits??'未采集')}>
        <i style={{height:(r.activeUsers/peak*100)+'%'}}/><i style={{height:((r.visits??0)/peak*100)+'%'}}/>
      </div>)}</div>
      <div className="ops-axis"><span>{data.daily[0]?.date}</span><span>{s.visitSince?'访问数据始于 '+s.visitSince:'尚无工作台访问记录'}</span><span>今天</span></div>
    </div>
    <details className="quiet-details"><summary>每日明细</summary><div className="metrics-table-wrap"><table><thead><tr>{['日期','有效活跃','工作台访问','新增账号','微信开通','首次扫码','会员到账','充值到账'].map(h=><th key={h}>{h}</th>)}</tr></thead>
      <tbody>{data.daily.slice().reverse().map(d=><tr key={d.date}><td>{d.date}</td><td>{d.activeUsers}</td><td>{d.visits??'—'}</td><td>{d.newAccounts}</td><td>{d.wechat}</td><td>{d.firstActivation}</td><td>{amount(d.membershipCny)}</td><td>{amount(d.rechargeCny)}</td></tr>)}</tbody></table></div></details>
    <h4>激活与留存</h4>
    <Cards items={[
      ['累计账号',s.accounts,'微信 '+s.wechat+' · 自主 '+s.selfRegistered+' · 手工 '+s.provisioned],
      ['累计扫码激活设备',s.activatedDevices,s.activatedUsers+' 人 · 近 30 天新增 '+s.activatedDevices30+' 台'],
      ['扫码后 24 小时内交付',pct(s.delivery24.rate),sample(s.delivery24)],
      ['累计完成过任务',s.activated,pct(s.accounts?s.activated/s.accounts:null)+' · '+s.neverActivated+' 人尚无完成记录'],
      ['扫码次日留存',pct(s.activationD1.rate),sample(s.activationD1)],
      ['扫码第 7 日留存',pct(s.activationD7.rate),sample(s.activationD7)],
      ['建号次日 / 第 7 日',pct(s.d1.rate)+' / '+pct(s.d7.rate),'完整观察样本 '+s.d1.eligible+' / '+s.d7.eligible+' 人'],
      ['待唤回 / 沉默',s.atRisk+' / '+s.dormant,'近 30 天活跃且低余额 '+s.lowBalance+' 人'],
      ['日活 / 月活',pct(s.stickiness),'匿名分享完成 '+s.anonymousQuestions30+' 次，另计']
    ]}/>
  </>;
}

function PowerPanel({data}:{data:Metrics}){
  const s=data.summary,p=data.skills.power;
  return <>
    <h4>ONE 微信到账 · 近 30 天</h4>
    <Cards items={[
      ['付费会员',amount(s.membershipCny30),s.membershipBuyers30+' 人购买'],
      ['Key 订单',amount(s.keyCny30),'不含呆猫商城销售汇总'],
      ['电力充值',amount(s.rechargeCny30),s.payingUsers30+' 人到账'],
      ['累计充值 / 复购人数',s.payingUsersEver+' / '+s.repeatPayers,'复购按至少两笔到账充值统计']
    ]}/>
    <h4>电力去向 · 近 {data.skills.days} 天</h4>
    <div className="ops-strip"><b>实扣 {power(p.total)}</b><span>已匹配流水 {power(p.matched)}</span><span>待核对 {power(p.disputed)}</span></div>
    <div className="metrics-table-wrap"><table><thead><tr><th>用途</th><th>实扣电力</th><th>占比</th></tr></thead><tbody>
      {([['Skill 直接调用',p.direct],['共用调度',p.shared],['其他任务与公开问答',p.other],['未能归属',p.unassigned]] as const).map(([label,n])=><tr key={label}><td>{label}</td><td>{power(n)}</td><td>{pct(p.total?n/p.total:null)}</td></tr>)}
    </tbody></table></div>
    <div className="ops-strip"><b>按对应任务查看</b><span>已交付 {power(p.delivered)}</span><span>未交付或调度中 {power(p.unfinished)}</span><span>无直接任务回执 {power(p.unlinked)}</span></div>
    <p className="ops-note">按成功调用的实扣记录归类，逐笔核对付款方与扣费流水。缺少匹配流水或金额不符的实扣单列待核对。电力、到账金额和销售佣金分别计算。</p>
  </>;
}

export function ProductMetricsPanel({api,accounts}:{api:typeof Api;accounts:{id:string;username:string;role:string;analyticsExcluded?:boolean}[]}){
  const [tab,setTab]=useState(0),[days,setDays]=useState<7|30>(30);
  const [overrides,setOverrides]=useState<Record<string,boolean>>({});
  const [data,setData]=useState<Metrics>(),[q,setQ]=useState(''),[filter,setFilter]=useState('all'),[page,setPage]=useState(1),[refresh,setRefresh]=useState(0),[error,setError]=useState(''),[selected,setSelected]=useState(''),[excluded,setExcluded]=useState(false),[busy,setBusy]=useState(false);
  useEffect(()=>{const c=new AbortController();void api<Metrics>(`/api/admin/product-metrics?days=${days}&page=${page}&q=${encodeURIComponent(q)}&filter=${filter}`,{signal:c.signal}).then(d=>{if(c.signal.aborted)return;setData(d);setError('');}).catch(e=>{if(!c.signal.aborted)setError(e.message);});return()=>c.abort();},[api,page,q,filter,refresh,days]);
  async function save(){setBusy(true);try{await api('/api/admin/product-metrics/exclusions',{method:'POST',body:JSON.stringify({userId:selected,excluded})});setOverrides(old=>({...old,[selected]:excluded}));setRefresh(n=>n+1);}catch(e){setError(e instanceof Error?e.message:'未能保存');}finally{setBusy(false);}}
  return <section className="product-metrics">
    <header className="section-toolbar"><h3>经营概览</h3><div><button type="button" onClick={()=>setRefresh(n=>n+1)}>刷新统计</button><a className="secondary" href="/api/admin/product-metrics/export">导出近 30 天</a></div></header>
    <div className="settings-tabs ops-tabs">{tabs.map((t,i)=><button type="button" key={t} aria-pressed={tab===i} onClick={()=>setTab(i)}>{t}</button>)}</div>
    {error?<p role="alert">{error}</p>:null}
    {!data?(!error?<p role="status">正在读取统计…</p>:null):<>
      {tab===0?<Overview data={data}/>:null}
      {tab===1?<SkillRanking data={data} change={setDays}/>:null}
      {tab===2?<><div className="settings-tabs">{([7,30] as const).map(n=><button type="button" key={n} aria-pressed={days===n} onClick={()=>setDays(n)}>近 {n} 天电力</button>)}</div><PowerPanel data={data}/></>:null}
      {tab===3?<>
      <p className="ops-note">近 30 天的工作台访问、Key 登录与实扣电力按个人账号聚合。最近完成按已交付任务统计。</p><div className="metrics-filters"><input type="search" aria-label="搜索统计账号" placeholder="搜索账号" value={q} onChange={e=>{setQ(e.target.value);setPage(1);}}/><div className="settings-tabs">{[['all','全部'],['low-balance','低余额'],['at_risk','待唤回'],['dormant','沉默'],['never','尚无完成'],['paid','已充值']].map(([id,name])=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>{setFilter(id);setPage(1);}}>{name}</button>)}</div></div>
      <div className="metrics-table-wrap"><table><thead><tr><th>账号</th><th>状态</th><th>来源</th><th>近 7 天活跃</th><th>最近完成</th><th>访问次数</th><th>Key 登录</th><th>实扣电力</th><th>可用电力</th><th>到账充值</th></tr></thead><tbody>{data.users.items.map(u=><tr key={u.id}><td>{u.username}{!u.enabled?<small> · 已停用</small>:null}</td><td>{states[u.state]}{u.lowBalance?<small> · 低余额</small>:null}</td><td>{sources[u.origin]}</td><td>{u.activeDays7} 天</td><td>{u.lastActiveDay??'—'}</td><td>{u.visits30??'—'}</td><td>{u.logins30}</td><td>{power(u.chargedMicros30)}</td><td>{power(u.availableMicros)}</td><td>{u.rechargeCount} 次 · ¥{u.rechargeCny.toFixed(2)}</td></tr>)}</tbody></table></div>{!data.users.total?<p className="settings-empty">没有符合条件的账号</p>:null}{data.users.total>20?<Pagination size={20} page={page} total={data.users.total} onChange={setPage}/>:null}
      </>:null}
      <details className="quiet-details"><summary>统计口径 · 已排除 {data.summary.excludedAccounts} 人 · 截至 {new Date(data.asOf).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'})}</summary>{Object.entries(data.definitions).map(([k,v])=><p key={k}>{v}</p>)}</details>
    </>}
    <details className="quiet-details"><summary>测试账号统计范围</summary><SearchPicker label="账号" value={selected} options={accounts.filter(a=>a.role!=='admin').map(a=>({value:a.id,label:a.username}))} onChange={id=>{setSelected(id);setExcluded(overrides[id]??data?.excludedUserIds.includes(id)??accounts.find(a=>a.id===id)?.analyticsExcluded??false);}}/><label className="sharing-check"><input type="checkbox" checked={excluded} onChange={e=>setExcluded(e.target.checked)}/>排除这个测试账号（不删除数据）</label><button type="button" disabled={busy||!selected||!data} onClick={()=>void save()}>保存统计范围</button></details>
  </section>;
}
