import { useEffect, useRef, useState } from 'react';
import {confirmAction} from './ConfirmAction';
import { Check, ChevronDown, ChevronRight, FileText, Folder, MessageCircle, Settings2 } from 'lucide-react';
import type { api as Api } from './oneApi';
import './document-destination.css';
import {parseNotionPageLink} from './notionPageLink';
import {notionDeliveryAvailable,notionVerificationPresentation,type NotionReceiptView} from './taskRecovery';
import {verifySelectedNotionPage} from './notionPageRecovery';
import {useLocalDeviceReadiness} from './useLocalDeviceReadiness';
import {localReadinessStatus} from './localDeviceReadiness';
export type DocumentDestination = 'chat' | 'local' | 'notion';
export function NotionReceiptNotice({ api, taskId, receipt, sourceJobId, expectedUpdatedAt, reviewWorkflow=false, onRefresh }: { api: typeof Api; taskId: string; receipt?: NotionReceiptView; sourceJobId?:string; expectedUpdatedAt?:string; reviewWorkflow?:boolean; onRefresh: () => Promise<unknown> }) {
  const [busy,setBusy]=useState(false),[notice,setNotice]=useState(''),[pageUrl,setPageUrl]=useState('');
  const requestScope=`${taskId}:${sourceJobId??''}:${expectedUpdatedAt??''}`,current=useRef(requestScope),inFlight=useRef(false),selection=useRef<{fingerprint:string;id:string}|undefined>(undefined);
  current.current=requestScope;
  useEffect(()=>{current.current=requestScope;setNotice('');setPageUrl('');setBusy(false);inFlight.current=false;selection.current=undefined;return()=>{current.current='';};},[requestScope]);
  const titleIssue=receipt?.integrity?.title==='different'||receipt?.integrity?.title==='unavailable';
  const integrityIssue=receipt?.integrity?.state==='missing'||receipt?.integrity?.state==='inconclusive';
  if (!receipt || (receipt.state === 'verified'||receipt.integrity?.state==='covered')&&!reviewWorkflow&&!titleIssue&&!integrityIssue) return null;
  const status=notionVerificationPresentation(receipt,reviewWorkflow);
  const canProvidePage=receipt.recoveryInput==='page_url'&&!status.active&&Boolean(sourceJobId&&expectedUpdatedAt);
  async function verifyPage(){
    if(inFlight.current||!sourceJobId||!expectedUpdatedAt)return;
    const owned=requestScope,parsed=parseNotionPageLink(pageUrl);
    if(parsed.error){setNotice(parsed.error);return;}
    const fingerprint=`${owned}:${parsed.pageId}`;
    if(selection.current?.fingerprint!==fingerprint)selection.current={fingerprint,id:crypto.randomUUID()};
    inFlight.current=true;setBusy(true);setNotice('');
    try{
      const result=await verifySelectedNotionPage(api,taskId,{sourceJobId,expectedUpdatedAt,pageUrl,selectionId:selection.current.id});
      if(current.current!==owned)return;
      setNotice(result.state==='verified'?'原稿内容已在这页中检查齐全，任务会按实际进展更新。':'正在读取这页的保存结果。');
      await onRefresh();
    }catch(e){if(current.current===owned)setNotice(e instanceof Error?e.message:'这次没能完成读取，原稿保留，没有新建或改写。');}
    finally{if(current.current===owned){inFlight.current=false;setBusy(false);}}
  }
  async function verifyReceipt(){
    if(inFlight.current)return;
    const owned=requestScope;
    inFlight.current=true;setBusy(true);setNotice('');
    try{
      const result=await api<{state?:string}>(`/api/coordinator/tasks/${encodeURIComponent(taskId)}/notion/verify`,{method:'POST'});
      if(current.current!==owned)return;
      setNotice(result.state==='verified'?'原稿内容已在 Notion 中检查齐全。':result.state==='delivered'?'文章已保存，检查结果已更新。':'正在读取保存结果，确认后会在这里更新。');
      await onRefresh();
    }catch(e){if(current.current===owned)setNotice(e instanceof Error?e.message:'这次读取没成功，文章没有重写。可以稍后再核对一次。');}
    finally{if(current.current===owned){inFlight.current=false;setBusy(false);}}
  }
  return <section className="notion-writing-settings" aria-label="Notion 保存进展" aria-busy={status.active||busy}><p role="status">{status.message}</p>{receipt.url ? <a href={receipt.url} target="_blank" rel="noreferrer">{notionDeliveryAvailable(receipt)?'打开文章 ↗':'打开原页面核对 ↗'}</a> : !status.active&&!canProvidePage?<p>已保留原保存记录，当前没有可打开的页面入口。</p>:null}
    {canProvidePage?<div className="notion-original-page-recovery"><label>已保存的原页链接<input type="text" inputMode="url" aria-label="已保存的 Notion 原页链接" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={pageUrl} disabled={busy} onChange={e=>{setPageUrl(e.target.value);setNotice('');}} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();void verifyPage();}}} placeholder="粘贴这次已保存页面的链接"/></label><button type="button" disabled={busy||!pageUrl.trim()} onClick={()=>void verifyPage()}>{busy?'正在核对这页…':'核对这页（不重写）'}</button></div>:null}
    {status.canVerify ? <button type="button" disabled={busy} onClick={()=>void verifyReceipt()}>{busy?'正在检查…':reviewWorkflow?'核对任务进度（不重写）':notionDeliveryAvailable(receipt)?'检查内容完整性':'再核对一次（不重写）'}</button> : null}
    {notice ? <p role="status">{notice}</p> : null}</section>;
}
type WritingSettings = { connected: boolean; writeAuthorized: boolean; ready: boolean; parentId: string; referenceIds: string[] };
const url = (id: string) => id ? `https://www.notion.so/${id}` : '';

export function DocumentDestinationPicker({ api, menuItem=false, projectCodex=false, hideLocal=false, value, onChange, localDisabled, localDisabledHint, onSettings, onLocalSettings }: {
  api: typeof Api; menuItem?:boolean; projectCodex?:boolean; hideLocal?:boolean; value: DocumentDestination; onChange: (value: DocumentDestination) => void; localDisabled: boolean; localDisabledHint?:string; onSettings: () => void; onLocalSettings?:()=>void;
}) {
  const [writing, setWriting] = useState<WritingSettings>(), [checking, setChecking] = useState(true);
  const local=useLocalDeviceReadiness(api),localReady=local.canRequestExecution;
  const localStatus=localReadinessStatus(local.value,local.status==='checking'||local.status==='idle',local.error);
  const [open, setOpen] = useState(false);
  const [above, setAbove] = useState(true);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') { setOpen(false); trigger.current?.focus(); } };
    document.addEventListener('pointerdown', outside); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', outside); document.removeEventListener('keydown', escape); };
  }, [open]);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      const [n] = await Promise.allSettled([api<WritingSettings>('/api/knowledge/connections/notion/writing')]);
      if (!alive) return;
      setWriting(n.status === 'fulfilled' ? n.value : undefined);
      setChecking(false);
    };
    void load(); window.addEventListener('focus', load); window.addEventListener('one-writing-settings', load);
    return () => { alive = false; window.removeEventListener('focus', load); window.removeEventListener('one-writing-settings', load); };
  }, [api]);
  const invalid = value === 'notion' ? !writing?.ready : value === 'local' ? !localReady || localDisabled : false;
  const options = [
    { id: 'chat' as const, label: projectCodex?'项目内':'对话中', description: projectCodex?'在项目文件夹里工作，结果发回这段对话':'在这里回复，不保存为文档', Icon: MessageCircle, disabled: false },
    { id: 'local' as const, label: '本地文件', description: localDisabled&&localDisabledHint ? localDisabledHint : !localReady ? localStatus.description : localDisabled ? '暂时无法处理文件' : local.value?.folder.state==='unselected' ? '第一次处理本地文件时，再选择工作文件夹' : '保存到选好的文件夹', Icon: Folder, disabled: !localReady || localDisabled },
    ...(writing?.connected ? [{ id: 'notion' as const, label: 'Notion', description: !writing.writeAuthorized ? '需开启草稿写入' : !writing.ready ? '先选一次保存位置' : '新建草稿，续改同一篇', Icon: FileText, disabled: !writing.ready }] : []),
  ];
  if(menuItem)return <button type="button" disabled={checking} onClick={()=>writing?.ready?onChange('notion'):onSettings()}>
    <FileText size={16}/>{writing?.ready?'保存到 Notion':'设置 Notion 保存位置'}
  </button>;
  const selected = options.find(option => option.id === value);
  const SelectedIcon = selected?.Icon || MessageCircle;
  return <div className="document-destination" ref={container}>
    <button ref={trigger} className={`destination-trigger ${value !== 'chat' ? 'is-selected' : ''}`} type="button" aria-label={`输出位置：${selected?.label || 'Notion'}`} aria-expanded={open} onClick={() => { setAbove((trigger.current?.getBoundingClientRect().top || 0) > 300); setOpen(previous => !previous); }}>
      <SelectedIcon size={14} aria-hidden="true" /><span>{selected?.label || 'Notion'}</span><ChevronDown size={12} aria-hidden="true" />
    </button>
    {(value==='local'||!checking) && invalid ? <span className="destination-warning" role="status">{value==='local'?(localDisabled&&localDisabledHint?localDisabledHint:localStatus.description):'保存位置不可用，请重新选择'}</span> : null}
    {open ? <div className={`destination-menu ${above ? '' : 'opens-below'}`} aria-label="选择输出位置">
      <p className="destination-menu-title">这条消息的结果放在哪里？</p>
      {options.filter(v=>!hideLocal||v.id!=='local').map(({ id, label, description, Icon, disabled }) => <button type="button" className="destination-option" key={id} disabled={disabled} aria-pressed={value === id} onClick={() => { onChange(id); setOpen(false); trigger.current?.focus(); }}>
        <Icon size={17} aria-hidden="true" /><span><strong>{label}</strong><small>{description}</small></span>{value === id ? <Check size={15} aria-hidden="true" /> : null}
      </button>)}
      {!hideLocal&&(!localReady||localDisabled)&&onLocalSettings?<button type="button" className="destination-settings" onClick={()=>{setOpen(false);trigger.current?.focus();onLocalSettings();}}><Folder size={14} aria-hidden="true"/><span>检查电脑设置</span><ChevronRight size={13} aria-hidden="true"/></button>:null}
      <button type="button" className="destination-settings" onClick={() => { setOpen(false); trigger.current?.focus(); onSettings(); }}><Settings2 size={14} aria-hidden="true" /><span>{writing?.connected && !writing.ready ? '设置 Notion 保存位置' : '管理连接与保存位置'}</span><ChevronRight size={13} aria-hidden="true" /></button>
    </div> : null}
  </div>;
}

export function NotionWritingSettings({ api }: { api: typeof Api }) {
  const [settings, setSettings] = useState<WritingSettings>(), [parent, setParent] = useState(''), [refs, setRefs] = useState(''), [busy, setBusy] = useState(false), [notice, setNotice] = useState('');
  useEffect(() => { let alive = true; void api<WritingSettings>('/api/knowledge/connections/notion/writing').then(s => { if (alive) { setSettings(s); setParent(url(s.parentId)); setRefs(s.referenceIds.map(url).join('\n')); } }).catch(() => { if (alive) setNotice('写入设置暂未加载，请重新打开'); }); return () => { alive = false; }; }, [api]);
  async function authorize() {
    if (!await confirmAction({title:'为 Notion 补充写作权限？',message:'接下来会打开 Notion 重新授权。',details:['新增：在你选择的页面下创建草稿，修订由 ONE 创建并绑定到任务的草稿。','不会自动修改其他页面，也不调用 Notion AI。'],confirmLabel:'前往重新授权'})) return;
    setBusy(true); setNotice('');
    try { const r = await api<{ authorizationUrl: string }>('/api/knowledge/connections/notion/oauth/start', { method: 'POST', body: JSON.stringify({ enableWriting: true, confirmed: true }) }); window.location.assign(r.authorizationUrl); }
    catch (e) { setNotice(e instanceof Error ? e.message : '无法打开授权'); setBusy(false); }
  }
  async function save() {
    const parsed=parseNotionPageLink(parent);
    if(parsed.error){setNotice(parsed.error);return;}
    const references=refs.split('\n').map(s=>s.trim()).filter(Boolean);
    if(references.length>5){setNotice('参考文章最多放五篇就好。');return;}
    for(const [index,reference] of references.entries()){
      const parsedReference=parseNotionPageLink(reference);
      if(parsedReference.error){setNotice(`第 ${index+1} 篇参考文章：${parsedReference.error}`);return;}
    }
    setBusy(true); setNotice('正在核对页面访问权限…');
    try {
      const next = await api<WritingSettings>('/api/knowledge/connections/notion/writing', { method: 'PUT', body: JSON.stringify({ parent, references }) });
      setSettings(next); setNotice('保存位置已设置，可以在输入框选择 Notion。'); window.dispatchEvent(new Event('one-writing-settings'));
    } catch (e) { setNotice(e instanceof Error ? e.message : '保存未完成'); }
    finally { setBusy(false); }
  }
  return <section className="notion-writing-settings" aria-label="Notion 写入设置"><header className="notion-writing-heading"><div><h4>保存到 Notion</h4></div>{settings?.writeAuthorized ? <span className="notion-writing-badge"><Check size={12} />已授权</span> : null}</header>
    {!settings ? <p>{notice || '正在读取设置…'}</p> : !settings.writeAuthorized ? <><p>当前可读取知识。开启写入后，ONE 还能创建文章并继续修改自己的草稿。</p><button type="button" className="primary notion-writing-save" disabled={busy} onClick={() => void authorize()}>{busy ? '正在打开授权…' : '开启草稿写入'}<ChevronRight size={14} /></button></> : <>
      <label>保存位置<input aria-label="Notion 草稿保存页面" type="text" inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={parent} onChange={e => {setParent(e.target.value);setNotice('');}} placeholder="粘贴 Notion 页面里的“复制链接”" disabled={busy} aria-describedby="notion-parent-help" /><small id="notion-parent-help">粘贴已授权页面的链接，草稿会保存在该页面下。</small>{parent.trim()&&!parseNotionPageLink(parent).error?<small>链接格式已识别，点下方按钮核对访问权限。</small>:null}</label>
      <details className="notion-link-help"><summary>如何获取页面链接</summary><p>打开想放草稿的普通页面，点击右上角“分享”→“复制链接”。不用发布或公开页面；保存位置会保留。</p></details>
      <details className="notion-reference-settings"><summary>参考我的文章风格{refs.trim() ? <span>已设置</span> : <span>可选</span>}</summary><label>参考文章<textarea aria-label="Notion 参考文章" placeholder="每行粘贴一篇文章链接，最多五篇" rows={3} value={refs} onChange={e => setRefs(e.target.value)} disabled={busy} /><small>写作时参考所选文章。</small></label></details>
      <button type="button" className="primary notion-writing-save" disabled={busy || !parent.trim()} onClick={() => void save()}>{busy ? '正在核对…' : settings.ready ? '保存修改' : '确认保存位置'}</button>
      <details className="notion-permission-details"><summary>权限与费用说明</summary><p>由 ONE 写作，使用 ONE 额度，不调用 Notion AI。只修订该任务绑定的草稿，不删除或移动页面，不修改数据库。</p><p>改变授权或保存位置后，旧任务会暂停。你在 Notion 手工修改过的内容，写入前会重新核对。</p></details>
    </>}
    {settings && notice ? <p role="status">{notice}</p> : null}
  </section>;
}
