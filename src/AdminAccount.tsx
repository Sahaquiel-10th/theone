import {useEffect,useRef,useState,type ReactNode} from 'react';
import {ChevronDown,ChevronUp,Gift} from 'lucide-react';
import type {adminWallet,personalLedger} from '../server/adminPowerControls';
import type {adminUserUsageDetail} from '../server/adminUsage';
import {AdminPowerControls,powerAmount} from './AdminPowerControls';
import {accountScope,formatOneNumber,type OneAccount} from './oneNumber';
import {adminRead} from './adminRead';

type Api=<T>(url:string,options?:RequestInit)=>Promise<T>;
export type AccountWallet=ReturnType<typeof adminWallet>;
type Usage=NonNullable<ReturnType<typeof adminUserUsageDetail>>;
type Ledger=ReturnType<typeof personalLedger>;
export type AccountSummary={
  userId:string;workspaceId:string;wallet:AccountWallet;lastUsedAt?:string;
  today:{chargedMicros:number};sevenDays:{chargedMicros:number};total:{chargedMicros:number;reviewCalls?:number};
};
type Tab='usage'|'ledger'|'gift'|'account';
export type AccountOpen={scope:string;tab:Tab};
const tabs={usage:'用量明细',ledger:'电力流水',gift:'赠送电力',account:'设备与账号'};
const ledgerNames={gift:'赠送',usage:'消耗',adjustment:'调整',recharge:'充值',refund:'退款'};
const tier=(value:string)=>value==='premium'?'高级会员':'普通会员';
const time=(iso:string)=>new Date(iso).toLocaleString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hour12:false});

export function walletLabel(wallet?:AccountWallet){
  if(!wallet||wallet.kind==='unavailable')return '额度待核对';
  if(wallet.kind==='company')return '企业结算';
  return wallet.current?tier(wallet.current.tier):wallet.next?'会员待生效':wallet.expired?'会员已到期':'未开通会员';
}
export function AccountNumbers({wallet}:{wallet:Extract<AccountWallet,{kind:'personal'}>}){
  return <div className="account-numbers">
    <span>实际可用<strong>{powerAmount(wallet.availableMicros)}</strong></span>
    <span>本期剩余<strong>{wallet.current?powerAmount(wallet.current.remainingMicros)+' / '+powerAmount(wallet.current.grantedMicros):'—'}</strong></span>
    <span>永久电力<strong>{powerAmount(wallet.balanceMicros)}</strong></span>
    <span>其中预占<strong>{powerAmount(wallet.heldMicros)}</strong></span>
  </div>;
}

/** Mount a separate page for each account, range and page number. Even a slow
 * response cannot appear beneath a different target or an incompatible filter. */
function AccountRecords({api,user,tab,filter,page,onPage,activityLabel}:{
  api:Api;user:OneAccount;tab:'ledger'|'usage';filter:string;page:number;onPage:(n:number)=>void;activityLabel:(activity?:string)=>string;
}){
  const [data,setData]=useState<Ledger|Usage>();
  const [error,setError]=useState(''),[retry,setRetry]=useState(0);
  const size=12;
  const path='/api/admin/users/'+encodeURIComponent(user.id)+(tab==='usage'
    ?'/usage?period='+filter+'&offset='+((page-1)*size)+'&limit='+size
    :'/power-ledger?type='+filter+'&page='+page);
  useEffect(()=>{
    let active=true;
    setError('');setData(undefined);
    adminRead(signal=>api<Ledger|Usage>(path,{signal})).then(result=>{
      if(!active)return;
      const valid='user' in result
        ?tab==='usage'&&result.user.id===user.id&&result.user.workspaceId===user.defaultWorkspaceId
        :tab==='ledger'&&result.userId===user.id&&result.workspaceId===user.defaultWorkspaceId;
      if(!valid)throw Error('账号或空间已变化，请刷新账号列表');
      setData(result);
    }).catch(err=>{if(active)setError(err instanceof Error?err.message:'读取失败');});
    return()=>{active=false;};
  },[api,path,user.id,user.defaultWorkspaceId,retry,tab]);
  if(error)return <p role="alert">{error} <button type="button" className="secondary" onClick={()=>setRetry(retry+1)}>重试</button></p>;
  if(!data)return <p role="status">正在读取{tabs[tab]}…</p>;
  const total='usage' in data?data.pagination.total:data.total;
  const current='usage' in data?page:data.page;
  const pages=Math.ceil(total/('usage' in data?data.pagination.limit:data.pageSize));
  return <>
    {!total?<p className="hint">{tab==='usage'?'这段时间没有模型调用。':'没有符合条件的电力流水。'}</p>
    :<div className="account-records">
      {'usage' in data?data.usage.map(call=><div key={call.id}>
        <span>{call.modelName}<small>{activityLabel(call.activity)} · {call.status==='failed'?'失败':call.status==='pending'?'处理中':call.status==='waived'?'已免扣':call.status==='needs_review'||call.source==='unknown'?'待核对':call.source==='estimated'?'估算':'已结算'}</small></span>
        <span>{time(call.createdAt)}<small>{call.totalTokens.toLocaleString('zh-CN')} tokens</small></span>
        <strong>{call.chargedMicros===undefined?'—':powerAmount(call.chargedMicros)+' 电力'}</strong>
      </div>):data.items.map(row=><div key={row.id}>
        <span>{row.restored?'恢复本期额度':row.batch?'批量赠送':ledgerNames[row.type]}{row.remark&&' · '+row.remark}
          <small>{time(row.createdAt)}</small></span>
        <span>永久电力余 {powerAmount(row.balanceAfterMicros)}
          {row.type==='usage'&&!!row.membershipMicros&&<small>本次含会员额度 {powerAmount(row.membershipMicros)}</small>}
          <small>流水号 <bdi>{row.id}</bdi></small></span>
        <strong>{row.amountMicros>0?'+':''}{powerAmount(row.amountMicros)} 电力</strong>
      </div>)}
    </div>}
    {total>0&&<div className="ops-pagination">
      {pages>1&&<button type="button" className="secondary" disabled={current<=1} onClick={()=>onPage(current-1)}>上一页</button>}
      <span>共 {total} 笔{'usage' in data&&data.diagnostics?' · 实扣 '+powerAmount(data.diagnostics.chargedMicros)+' 电力':''}{pages>1?' · 第 '+current+' / '+pages+' 页':''}</span>
      {pages>1&&<button type="button" className="secondary" disabled={current>=pages} onClick={()=>onPage(current+1)}>下一页</button>}
    </div>}
  </>;
}

export function AdminAccount({user,actorId,summary,api,reload,open,onOpen,activityLabel,identityHint,children}:{
  user:OneAccount&{role:string;wallet?:AccountWallet};actorId:string;summary?:AccountSummary;api:Api;reload:()=>Promise<void>;
  open?:AccountOpen;onOpen:(value?:AccountOpen)=>void;activityLabel:(activity?:string)=>string;identityHint?:ReactNode;children:ReactNode;
}){
  const [period,setPeriod]=useState('7d'),[kind,setKind]=useState('all'),[page,setPage]=useState(1);
  const scope=accountScope(user);
  const expanded=open?.scope===scope;
  const row=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!expanded)return;
    // A row near the bottom of the scrollable work layer would otherwise
    // reveal its controls below the fold, leaving only the chevron changed.
    const bounds=row.current?.getBoundingClientRect();
    if(bounds&&bounds.bottom>window.innerHeight-40)row.current?.scrollIntoView({block:'start'});
  },[expanded]);
  const scoped=summary?.userId===user.id&&summary.workspaceId===user.defaultWorkspaceId?summary:undefined;
  const wallet=user.wallet??scoped?.wallet;
  const personal=wallet?.kind==='personal'&&user.enabled;
  const actual=wallet?.kind==='personal'?powerAmount(wallet.availableMicros):'—';
  const tab=expanded&&(!['ledger','gift'].includes(open.tab)||personal)?open.tab:'usage';
  const select=(next:Tab)=>{setPage(1);onOpen({scope,tab:next});};
  const filter=tab==='usage'?period:kind;
  const name=user.profile?.displayName||user.username;
  const panelId='admin-account-'+user.id;
  return <article className="account-row" ref={row} data-expanded={expanded}>
    <div className="account-row-summary">
      <span className="account-identity"><strong><bdi>{name}</bdi>{user.role==='admin'?' · 管理员':''}{!user.enabled?' · 已停用':''}</strong>
        <small>{formatOneNumber(user.oneNumber)}{user.profile?.displayName&&<>{user.oneNumber?' · ':''}<bdi>{user.username}</bdi></>}</small>{identityHint}
      </span>
      <span><small>{walletLabel(wallet)}</small><strong>可用 {actual}</strong></span>
      <span><small>近 7 天消耗</small><strong>{scoped?powerAmount(scoped.sevenDays.chargedMicros):'—'}</strong></span>
      <span><small>最近使用</small>{scoped?scoped.lastUsedAt?time(scoped.lastUsedAt):'尚未使用':'—'}</span>
      <div className="account-row-actions">
        <button type="button" className="secondary" aria-expanded={expanded} aria-controls={panelId} aria-label={(expanded?'收起':'查看')+name+'的账号详情'} onClick={()=>expanded?onOpen():select('usage')}>{expanded?'收起':'详情'}{expanded?<ChevronUp size={14}/>:<ChevronDown size={14}/>}</button>
        {personal&&<button type="button" className="secondary" aria-label={'给'+name+'赠送电力'} onClick={()=>select('gift')}><Gift size={14}/>赠送</button>}
      </div>
    </div>
    {expanded&&<section className="account-detail-pane" id={panelId} aria-label={name+'的账号详情'}>
      {wallet?.kind==='personal'?<>
        <AccountNumbers wallet={wallet}/>
        {(wallet.current||wallet.next)&&<p className="hint">
          {wallet.current&&'本期截至 '+time(wallet.current.endsAt)}
          {wallet.next&&' 下一期 '+tier(wallet.next.tier)+' 于 '+time(wallet.next.startsAt)+' 生效'}
        </p>}
      </>:<p className="hint">{wallet?.kind==='company'?'本账号由企业统一结算。此处仅展示本人用量，企业额度请在「企业」管理。':'个人额度暂不可用，请刷新核对账号和所属空间。'}</p>}
      <div className="account-tabs" role="group" aria-label="账号操作">
        {(['usage','ledger','gift','account'] as const).filter(k=>personal||k==='account'||k==='usage').map(k=>
          <button key={k} type="button" aria-pressed={tab===k} onClick={()=>select(k)}>{tabs[k]}</button>)}
      </div>
      {tab==='account'?<div className="account-manage">{children}</div>
      :tab==='gift'?<AdminPowerControls actorId={actorId} recipient={user} users={[user]} api={api} reload={reload}
        onLedger={receipt=>{setKind(receipt.kind==='gift'?'gift':'adjustment');select('ledger');}}/>
      :<>
        <div className="account-range">
          {tab==='usage'?<>
            <select aria-label="用量时间范围" value={period} onChange={e=>{setPage(1);setPeriod(e.target.value);}}>
              <option value="7d">近 7 天</option><option value="30d">近 30 天</option><option value="all">全部时间</option>
            </select>
            {scoped&&<span>今日 {powerAmount(scoped.today.chargedMicros)} · 累计 {powerAmount(scoped.total.chargedMicros)} 电力{scoped.total.reviewCalls?' · '+scoped.total.reviewCalls+' 笔待核对':''}</span>}
          </>:<select aria-label="流水类型" value={kind} onChange={e=>{setPage(1);setKind(e.target.value);}}>
            <option value="all">全部流水</option>
            {Object.entries(ledgerNames).map(([key,label])=><option value={key} key={key}>{label}</option>)}
          </select>}
        </div>
        <AccountRecords key={[tab,filter,page].join('-')} api={api} user={user} tab={tab} filter={filter} page={page} onPage={setPage} activityLabel={activityLabel}/>
      </>}
    </section>}
  </article>;
}
