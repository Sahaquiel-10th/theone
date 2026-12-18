import {useLayoutEffect, useRef, useState, type ReactNode} from 'react';
import {ArrowRight, ArrowUpRight, BookMarked, Check, ChevronDown, ClipboardList, Download, FileText, Globe2, Mail, MessageSquareText, Plus, RotateCcw, Send, Store, X} from 'lucide-react';
import {candidates, evidenceDate, type Candidate, type MarketId, type ProductId} from './tradeEvidence';
import {comparison, currency, demoWatch, markets, outreach, parseWatch, products, publicResearch, watchText, type Selection, type Watch} from './tradeDesk';
import {extractInquiry, salesReply, type SalesLanguage} from './tradeDialogue';
import {TradeReport, reportHtml} from './TradeReport';
import './trade.css';

const tabs = ['市场追踪','客户开发','海外销售分身'];
const languages = {en:'English', de:'Deutsch', zh:'中文'};
function download(name:string, text:string,html=false) {
  const url=URL.createObjectURL(new Blob(['\uFEFF',text],{type:html?'text/html;charset=utf-8':'text/plain;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;
  link.download=name+(html?'.html':'.txt');
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function Options<T extends string>({value,onChange,labels,title}:{value:T;onChange:(v:T)=>void;labels:Record<T,string>;title:string}) {
  return <label className="td-select"><span>{title}</span><select aria-label={title} value={value} onChange={e=>onChange(e.target.value as T)}>
    {Object.entries<string>(labels).map(([id,name])=><option key={id} value={id}>{name}</option>)}
  </select><ChevronDown aria-hidden size={14}/></label>;
}
function Sheet({title,close,children}:{title:string;close:()=>void;children:ReactNode}) {
  const ref=useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{ref.current?.showModal();},[]);
  return <dialog className="td-sheet" aria-label={title} ref={ref} onClose={close} onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation();}}>
    <div className="td-row"><h3>{title}</h3><button className="td-icon" aria-label="关闭" onClick={close}><X size={18}/></button></div>
    {children}
  </dialog>;
}
function Evidence({lead,product}:{lead:Candidate;product:ProductId}) {
  return <a href={lead.catalog[product].url} target="_blank" rel="noopener noreferrer">{lead.name} · 查看原页 <ArrowUpRight size={14}/></a>;
}
function PriceChart({watch,period,market}:{watch:Watch;period:number;market:MarketId}) {
  const rounds=watch.rounds.slice(Math.max(0,period-7),period+1);
  const ceiling=Math.ceil(Math.max(...rounds.flatMap(r=>r.prices))*1.1);
  const x=(i:number)=>60+(i*540)/(rounds.length-1);
  const y=(p:number)=>165-p/ceiling*142;
  return <svg className="td-plot" viewBox="0 0 642 202" role="img" aria-label={`最近 ${rounds.length} 期价格走势，数值见下方对照表`}>
    {[0,1,2,3].map(i=><g key={i}>
      <text x="48" y={y(i*ceiling/3)+4} textAnchor="end">{currency(market)}{Math.round(i*ceiling/3)}</text>
      <path d={`M60 ${y(i*ceiling/3)} H604`} stroke="var(--industry-line)" strokeDasharray={i?'3 4':undefined}/>
    </g>)}
    {rounds.map((r,i)=><text key={r.date} x={x(i)} y="191" textAnchor="middle">{r.date.slice(5).replace('-','/')}</text>)}
    {watch.labels.map((label,index)=><g key={label} stroke={`var(--series-${index})`}>
      <polyline points={rounds.map((r,i)=>[x(i),y(r.prices[index])].join(',')).join(' ')} fill="none" strokeWidth="2.6" strokeLinejoin="round"/>
      {rounds.map((r,i)=><circle key={r.date} cx={x(i)} cy={y(r.prices[index])} r={i===rounds.length-1?5:3.5} fill="var(--industry-card)" strokeWidth="2.5">
        <title>{r.date} · {label} · {currency(market)}{r.prices[index]}</title>
      </circle>)}
    </g>)}
  </svg>;
}

type MarketState={watch: Watch;period:number};
function PricePanel({selection,state,update,next}:{selection:Selection;state:MarketState;update:(v:MarketState)=>void;next:()=>void}) {
  const {market,product}=selection, item=products[product], sign=currency(market);
  const {watch,period}=state;
  const {latest,previous,changes,headline,advice}=comparison(watch,period);
  const [sheet,open]=useState<'prices'|'brief'>();
  const [input,edit]=useState(''), [error,warn]=useState('');
  const preview=useRef<HTMLDivElement>(null);
  const switchWatch=(value:Watch)=>{update({watch:value,period:value.rounds.length-1});open(undefined);};
  return <div className="td-grid">
    <section className="td-card">
      <div className="td-row"><h3>同款价格追踪</h3>
        <button className="td-btn" onClick={()=>{edit(watch.sample?'':watchText(watch));warn('');open('prices');}}><Plus size={15}/>{watch.sample?'录入价格':'更新价格'}</button>
      </div>
      <div className="td-row td-dim">
        <span>{watch.sample?'模拟价格':'手动录入'} · {market==='uk'?'英镑':'欧元'} · {watch.rounds.length} 期</span>
        {!watch.sample&&<button className="td-link" onClick={()=>download(markets[market]+item.name+'-价格表',watchText(watch))}><Download size={15}/>导出价格表</button>}
        <Options title="对比至" labels={Object.fromEntries(watch.rounds.slice(1).map((r,i)=>[String(i+1),r.date]))} value={String(period)} onChange={value=>update({watch,period:Number(value)})}/>
      </div>
      <PriceChart watch={watch} period={period} market={market}/>
      <table className="td-prices"><thead><tr><th>跟踪型号</th><th>{previous.date.slice(5)}</th><th>{latest.date.slice(5)}</th><th>较上期</th></tr></thead>
        <tbody>{changes.map((row,i)=><tr key={row.name}><th><i style={{background:`var(--series-${i})`}}/>{row.name}</th><td>{sign}{row.before}</td><td>{sign}{row.price}</td><td>{row.trend}</td></tr>)}</tbody>
      </table>
    </section>
    <aside className="td-card td-stack">
      <div className="td-row"><h3>本期变化</h3><button className="td-link" onClick={()=>open('brief')}><FileText size={15}/>生成简报</button></div>
      <strong className="td-headline">{headline}</strong><p>{advice}</p>
      <div className="td-separator"><h4>下一步怎么谈</h4><p>{item.angle}</p></div>
      <div className="td-sources"><h4>同类商品在哪卖</h4><small>官网陈列 · {evidenceDate} 查阅 · 与价格样本独立</small>
        {candidates[market].map(lead=><a key={lead.name} href={lead.catalog[product].url} target="_blank" rel="noopener noreferrer">{lead.name} <ArrowUpRight size={13}/></a>)}
      </div>
      <button className="td-btn td-primary" onClick={next}>调查这些渠道 <ArrowRight size={16}/></button>
    </aside>
    {sheet==='prices'&&<Sheet title={`录入${markets[market]}价格 · ${item.name}`} close={()=>open(undefined)}>
      <p>从表格粘贴 3 个固定型号的含税零售价（{sign}），每期一行。按日期升序，至少两期。仅本页暂存，刷新后清除。</p>
      <textarea rows={8} value={input} maxLength={9000} aria-label="价格表" placeholder={'日期,型号 A,型号 B,型号 C\n2026-12-01,35,49,75\n2026-12-08,35,42,79'} onChange={e=>{edit(e.target.value);warn('');}}/>
      {error&&<p className="td-error" role="alert">{error}</p>}
      <div className="td-row"><button className="td-link" disabled={!!input.trim()} onClick={()=>edit(watchText(demoWatch(selection)).split('\n')[0]+'\n')}>填入示例表头</button>
      <button className="td-btn td-primary" onClick={()=>{try{switchWatch(parseWatch(input));}catch(e){warn((e as Error).message);}}}>更新对比</button></div>
    </Sheet>}
    {sheet==='brief'&&<Sheet title="市场简报" close={()=>open(undefined)}>
      <div className="td-report" ref={preview}><TradeReport selection={selection} watch={watch} period={period}/></div>
      <button className="td-btn td-primary" onClick={()=>{
        const article=preview.current?.querySelector('article');
        if(article)download(`${markets[market]}-${item.name}-市场简报-${latest.date}`,reportHtml(article),true);
      }}><Download size={15}/>下载可打印简报</button>
    </Sheet>}
  </div>;
}

type LeadState={selected:number;shortlist:string[]};
function LeadsPanel({selection,state,update,next}:{selection:Selection;state:LeadState;update:(v:LeadState)=>void;next:()=>void}) {
  const {market,product}=selection, item=products[product], all=candidates[market];
  const {selected,shortlist}=state, lead=all[selected], saved=shortlist.includes(lead.name);
  const [only,setOnly]=useState(false),[draft,compose]=useState<string>();
  const report=all.filter(c=>shortlist.includes(c.name)).map(c=>[c.name,c.channel,c.catalog[product].fact,c.catalog[product].url,c.contact].filter(Boolean).join('\n')).join('\n\n');
  const filtered=only?all.filter(c=>shortlist.includes(c.name)):all;
  function toggle(){
    const list=saved?shortlist.filter(n=>n!==lead.name):[...shortlist,lead.name];
    update({selected:only&&list.length?all.findIndex(c=>list.includes(c.name)):selected,shortlist:list});
    if(!list.length)setOnly(false);
  }
  return <div className="td-grid td-leads">
    <section className="td-card">
      <div className="td-row"><h3>候选渠道</h3><button className="td-link" disabled={!shortlist.length} aria-pressed={only} onClick={()=>{
        if(!only)update({...state,selected:all.findIndex(c=>shortlist.includes(c.name))});
        setOnly(!only);
      }}><BookMarked size={15}/>{only?'查看全部':`跟进名单 · ${shortlist.length}`}</button></div>
      <p className="td-dim">按当地品类词查店铺，核对官网商品页，再确认采购入口。</p>
      {filtered.map(c=><button key={c.name} className="td-candidate" aria-pressed={c===lead} onClick={()=>update({...state,selected:all.indexOf(c)})}>
        <span><b>{c.name}</b><small>{c.channel}{shortlist.includes(c.name)?' · 已加入跟进':''}</small></span>
        {c===lead?<Check size={17}/>:<ArrowRight size={17}/>}
      </button>)}
      {shortlist.length>0&&<button className="td-link" onClick={()=>download(markets[market]+'-'+item.name+'-跟进名单',`${markets[market]} · ${item.name} · 官网查阅于 ${evidenceDate}\n仅为同品类渠道，采购意向均待核实。\n\n${report}`)}><Download size={15}/>下载跟进名单</button>}
    </section>
    <section className="td-card td-stack">
      <div className="td-row"><h3>{lead.name}</h3><button className="td-btn" onClick={toggle}>{saved?<Check size={16}/>:<Plus size={16}/>}{saved?'移出跟进':'加入跟进'}</button></div>
      <div><h4>已核实 · 同类商品陈列</h4><p>{lead.catalog[product].fact}</p>
        <Evidence lead={lead} product={product}/> <small>{evidenceDate}</small></div>
      <div className="td-separator"><h4>待核实 · 谁负责采购</h4>
        <p>确认是否由第三方商家供货、是否接受新供应商，以及采购负责人。公开上架不能证明有采购需求。</p>
        {lead.contact&&<a href={lead.contact} target="_blank" rel="noopener noreferrer">合作与入驻说明 <ArrowUpRight size={14}/></a>}
      </div>
      <div><h4>建议切入点</h4><p>{item.question}</p></div>
      <div className="td-actions"><button className="td-btn" onClick={()=>compose(outreach(selection,lead))}><Mail size={16}/>拟{market==='uk'?'英文':'德文'}开发信</button>
        <button className="td-btn td-primary" onClick={next}>模拟接待买家 <ArrowRight size={16}/></button></div>
    </section>
    {draft!==undefined&&<Sheet title={`致 ${lead.name} · 开发信草稿`} close={()=>compose(undefined)}>
      <p>使用示例产品参数，仅供编辑下载，不会发送。</p>
      <textarea aria-label="开发信草稿" rows={12} value={draft} maxLength={6000} onChange={e=>compose(e.target.value)}/>
      <button className="td-btn td-primary" disabled={!draft.trim()} onClick={()=>download(lead.name+'-开发信草稿',draft)}><Download size={15}/>下载草稿</button>
    </Sheet>}
  </div>;
}

type SalesState={lang:SalesLanguage;turns:{input:string;reply:string}[];input:string};
function SalesPanel({selection,state,update}:{selection:Selection;state:SalesState;update:(v:SalesState)=>void}) {
  const {market,product}=selection, item=products[product];
  const {lang,turns,input}=state;
  const scroll=useRef<HTMLDivElement>(null);
  const [review,setReview]=useState<string>();
  useLayoutEffect(()=>{const el=scroll.current;if(el)el.scrollTop=el.scrollHeight;},[turns]);
  const destination=market==='uk'?'London':'Hamburg';
  const prompts={
    en:['Can I order 500 units with our logo?',`Please quote to ${destination}.`,'What is the lead time?','Do you have samples?'],
    de:['Sind 500 Stück mit unserem Logo möglich?',`Was kostet der Versand nach ${destination}?`,'Wie lange ist die Lieferzeit?','Gibt es Muster?'],
    zh:['500 台可以贴牌吗？',`运到${market==='uk'?'伦敦':'汉堡'}多少钱？`,'多久交货？','可以寄样吗？']
  }[lang];
  const inquiry=extractInquiry(turns.map(t=>t.input));
  const fields=[
    ['意向型号',item.model+' · '+item.name],['采购量',inquiry.quantity?`${inquiry.quantity} 台`:'待询问'],
    ['目的地',inquiry.destination||'待询问'],['关注事项',inquiry.needs.join('、')||'待询问'],['联系邮箱',inquiry.email||'未提供'],
  ];
  const action=!inquiry.quantity?'确认试单量和年度采购量。':inquiry.quantity<item.moq?'低于标准起订量，先核实能否试单。':!inquiry.destination?'询问收货城市或目的港。':'核对包装、运费和可排产日期后再回复。';
  function send(value:string,fromPrompt=false) {
    if(!value.trim())return;
    update({...state,input:fromPrompt?input:'',turns:[...turns,{input:value.trim(),reply:salesReply(value,lang,item)}]});
  }
  return <div className="td-grid">
    <section className="td-card td-chat">
      <div className="td-row"><h3>买家试聊</h3><Options title="回复语言" labels={languages} value={lang} onChange={value=>update({...state,lang:value})}/></div>
      <p className="td-dim">本地模拟 · 使用示例参数，不发布、不外发。请勿填写真实联系方式。</p>
      <div ref={scroll} className="td-transcript" role="log" aria-label="试聊记录">
        <p>{{en:`Hello! I can help with the ${item.en.toLowerCase()} ${item.model}. What would you like to know?`,de:`Guten Tag! Welche Fragen haben Sie zum Modell ${item.model} (${item.de})?`,zh:`你好，想了解${item.name} ${item.model} 的规格、起订量还是交期？`}[lang]}</p>
        {turns.map((turn,i)=><div key={i}><p className="td-buyer">{turn.input}</p><p>{turn.reply}</p></div>)}
      </div>
      <div className="td-prompts">{prompts.map((value,i)=><button key={value} title={value} onClick={()=>send(value,true)}>{['试问贴牌','询问运费','询问交期','索取样品'][i]}</button>)}</div>
      <form onSubmit={e=>{e.preventDefault();send(input);}}>
        <input aria-label="买家问题" maxLength={500} value={input} placeholder="扮演买家提问，或点击上方示例" onChange={e=>update({...state,input:e.target.value})}/>
        <button className="td-icon" type="submit" disabled={!input.trim()} aria-label="发送试聊问题"><Send size={17}/></button>
      </form>
    </section>
    <aside className="td-card td-stack">
      <div className="td-row"><h3>询盘摘要</h3><small>模拟买家 · 待复核</small></div>
      <dl>{fields.map(([name,value])=><div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>
      <div><h4>下一步</h4><p aria-live="polite">{action}</p></div>
      <small>产品资料 · {item.spec} · {item.moq} 台起订 · 参考生产周期 {item.leadDays} 天</small>
      <button className="td-btn td-primary" disabled={!turns.length} onClick={()=>setReview([...fields.map(row=>row.join('　')),'','跟进建议',action].join('\n'))}>
        <ClipboardList size={16}/>核对询盘单
      </button>
    </aside>
    {review!==undefined&&<Sheet title="核对询盘单" close={()=>setReview(undefined)}>
      <p>模拟买家 · 可修改提取结果，下载后交由业务员核对。</p>
      <textarea aria-label="询盘内容" rows={10} value={review} maxLength={3000} onChange={e=>setReview(e.target.value)}/>
      <button className="td-btn td-primary" disabled={!review.trim()} onClick={()=>download(item.model+'-模拟询盘','ONE · 模拟询盘 · 未提交\n'+review)}><Download size={15}/>下载模拟询盘</button>
    </Sheet>}
  </div>;
}

type DeskState={tracking:MarketState;leads:LeadState;sales:SalesState};
function start(selection:Selection):DeskState {
  const watch=demoWatch(selection);
  return {tracking:{watch,period:watch.rounds.length-1},leads:{selected:0,shortlist:[]},sales:{lang:selection.market==='uk'?'en':'de',turns:[],input:''}};
}
const productNames={air:products.air.name,heater:products.heater.name,kettle:products.kettle.name};
type Research = (draft:string)=>void|string;
export function TradeWorkspace({onResearch}:{onResearch?:Research}) {
  const [query,prepare]=useState<string>(),[problem,problemText]=useState('');
  const [tab,show]=useState(0),[reset,askReset]=useState(false);
  const [selection,select]=useState<Selection>({market:'uk',product:'air'});
  const [desks,setDesks]=useState<Record<string,DeskState>>({});
  const {market,product}=selection,key=market+'/'+product;
  const current=desks[key]??start(selection);
  const change=(patch:Partial<DeskState>)=>setDesks(old=>({...old,[key]:{...current,...patch}}));
  const heading=useRef<HTMLDivElement>(null);
  const go=(index:number)=>{
    show(index);
    const shell=heading.current?.closest('.industry-page-shell');
    if(shell)shell.scrollTo({top:0});
    else heading.current?.scrollIntoView({block:'start'});
  };
  return <div ref={heading} className="one-trade">
    <header className="td-row td-header">
      <div className="td-row"><h2>外贸工作台</h2><small className="td-tag">体验版</small></div>
      <div className="td-actions">
        <Options title="产品" value={product} labels={productNames} onChange={value=>select({...selection,product:value})}/>
        <Options title="市场" value={market} labels={markets} onChange={value=>select({...selection,market:value})}/>
        {onResearch&&tab!==2&&<button className="td-btn" onClick={()=>{
          problemText('');prepare(publicResearch(selection,tab===1?candidates[market][current.leads.selected]:undefined));
        }}><Globe2 size={15}/>去 ONE 联网核实</button>}
        <button className="td-icon" title="重置演示" aria-label="重置演示" onClick={()=>askReset(true)}><RotateCcw size={16}/></button>
      </div>
    </header>
    <nav aria-label="外贸流程" className="td-steps">{[Globe2,Store,MessageSquareText].map((Icon,i)=>
      <button key={tabs[i]} aria-pressed={tab===i} onClick={()=>go(i)}><Icon size={17}/>{tabs[i]}</button>)}</nav>
    <div key={key}>
      {tab===0&&<PricePanel selection={selection} state={current.tracking} update={tracking=>change({tracking})} next={()=>go(1)}/>}
      {tab===1&&<LeadsPanel selection={selection} state={current.leads} update={leads=>change({leads})} next={()=>go(2)}/>}
      {tab===2&&<SalesPanel selection={selection} state={current.sales} update={sales=>change({sales})}/>}
    </div>
    <footer>本页资料仅在当前会话中保留，刷新后清除。公开渠道为查阅快照，未启动实时监测。</footer>
    {query&&onResearch&&<Sheet title="联网核实" close={()=>prepare(undefined)}>
      <p>只把下方公开问题带到主对话。发送后才开始查询，结果在主对话中查看。</p>
      <div className="td-report">{query}</div>
      {problem&&<p role="alert">{problem}</p>}
      <button className="td-btn td-primary" onClick={()=>{
        const error=onResearch(query);
        if(error)problemText(error);else prepare(undefined);
      }}>放入主对话草稿 <ArrowRight size={15}/></button>
    </Sheet>}
    {reset&&<Sheet title="重置演示？" close={()=>askReset(false)}>
      <p>所有产品和市场的手填价格、跟进名单和试聊记录都会清除。已下载的文件不受影响。</p>
      <div className="td-actions"><button className="td-btn" onClick={()=>askReset(false)}>取消</button>
      <button className="td-btn td-primary" onClick={()=>{setDesks({});select({market:'uk',product:'air'});go(0);askReset(false);}}>清除并重置</button></div>
    </Sheet>}
  </div>;
}
