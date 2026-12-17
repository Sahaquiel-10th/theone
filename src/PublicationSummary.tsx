import type {RefObject} from 'react';
import type {PublicationList,PublicationRow,PublicationUsage,ShareSlot} from './sharingWorkspaceState';
import './publication-summary.css';

const power=(n:number)=>(n/1e6).toLocaleString('zh-CN',{maximumFractionDigits:6});
const expired=(row:ShareSlot)=>Date.parse(row.expiresAt)<=Date.now();

export function ShareSlots({value,panel,busy,onClose}:{
  value:NonNullable<PublicationList['shareSlots']>;
  panel:RefObject<HTMLDetailsElement|null>;
  busy:boolean;
  onClose:(slot:ShareSlot,source:HTMLButtonElement)=>void;
}){
  const remaining=Math.max(0,value.limit-value.items.length),ended=value.items.filter(expired).length;
  return <details className="avatar-share-slots" ref={panel}>
    <summary>
      <span>分享名额 <b>{value.items.length} / {value.limit}</b></span>
      <span>{remaining?`还可开放 ${remaining} 个`:'已用完'}{ended?` · ${ended} 个到期未关闭`:''}</span>
      <span className="avatar-share-action"><span>查看名额</span><span>收起</span></span>
    </summary>
    <p>到期后访客不能再使用，关闭分享才会腾出名额。关闭后配置和历史都保留。</p>
    {value.items.length?<ul>{value.items.map(row=><li key={row.id}>
      <div><b>{row.name}</b><span>{expired(row)?'已到期，仍占用名额':new Date(row.expiresAt).toLocaleDateString()+' 到期'}</span></div>
      <button type="button" disabled={busy} onClick={e=>onClose(row,e.currentTarget)} aria-label={`关闭分享 · ${row.name}`}>关闭分享</button>
    </li>)}</ul>:null}
  </details>;
}

export function SessionLimitNotice({owner,busy,onCopy}:{
  owner:PublicationRow;busy:boolean;onCopy:(source:HTMLButtonElement)=>void;
}){
  if(owner.deletedAt||!owner.sessionLimit||owner.sessions===undefined||owner.sessions<owner.sessionLimit)return null;
  return <div className="avatar-limit-notice">
    <strong>已开满 {owner.sessionLimit} 段会话</strong>
    <p>到期、更新或重开都不会重置。可复制配置，核对后再分享新链接。原会话、服务资格和账单留在这里。</p>
    <button type="button" disabled={busy} onClick={e=>onCopy(e.currentTarget)}>复制为新分身</button>
  </div>;
}

export function UsageLine({owner}:{owner:PublicationRow}){
  if(owner.syncPending)return <div className="avatar-usage-line"><p className="sharing-owner-usage">配置已确认，详细用量待同步。</p></div>;
  const {publisherPaid,visitorPaid}=owner;
  const verified=owner.unverified===0&&publisherPaid!==undefined&&visitorPaid!==undefined;
  return <div className="avatar-usage-line">
    <p className="sharing-owner-usage">
      基础用量 {power(owner.spent)} 电力
      {verified?<span><span> · 你承担 {power(publisherPaid)}</span><span> · 访客承担 {power(visitorPaid)}</span></span>:<span> · 费用分摊待核对</span>}
      {owner.held?<span> · 预留 {power(owner.held)}</span>:null}
    </p>
    {owner.sessions!==undefined&&owner.sessionLimit&&owner.status!=='draft'?
      <p className="sharing-owner-usage">累计会话 {owner.sessions} / {owner.sessionLimit} · 还可新开 {Math.max(0,owner.sessionLimit-owner.sessions)} 段</p>:null}
  </div>;
}

export function UsageSummary({summary}:{summary:PublicationUsage}){
  const left=Math.max(0,summary.sessionLimit-summary.sessions);
  return <section className="avatar-usage-summary" aria-label="累计用量与会话">
    <h4>累计电力</h4>
    <dl>
      <div><dt>基础用量</dt><dd>{power(summary.spent)}</dd></div>
      <div><dt>你承担</dt><dd>{summary.unverified?'待核对':power(summary.publisherPaid)}</dd></div>
      <div><dt>访客承担</dt><dd>{summary.unverified?'待核对':power(summary.visitorPaid)}</dd></div>
    </dl>
    {summary.unverified?<p role="status">有 {summary.unverified} 笔尚未核对清楚。稍后请刷新用量，如仍未确认，请联系管理员。</p>:
      <p>基础用量按问答和工具用量统计。双方承担的电力已按实际扣费核对，访客支付中可能含加价。</p>}
    {summary.held?<p>另有 {power(summary.held)} 电力正在预留，尚未计入已扣费用。</p>:null}
    <h4>累计会话 {summary.sessions} / {summary.sessionLimit}</h4>
    <p>{left?`还可新开 ${left} 段。`:'已用完。返回分身列表，复制为新分身后可另行开放。'}会话到期、更新分身或重新开放都不会恢复名额。API 授权也占用会话。</p>
    <p>每段最多提问 {summary.questionLimit} 次，已用满 {summary.fullSessions} 段。{left?'访客可先保存成果，再开启新会话。':'需要继续提问的访客可先保存成果，等你提供新链接。'}</p>
  </section>;
}
