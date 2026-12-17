import {useEffect, useRef, useState} from 'react';
import {FileText, FolderOpen, RefreshCw, Trash2, X} from 'lucide-react';
import type {api} from './oneApi';
import type {AttachmentSummary} from '../server/types';
import './draft-files.css';

type DraftFile = AttachmentSummary & {createdAt:string};
type Space = {limitBytes:number; usedBytes:number; draftBytes:number; processing:number; files:DraftFile[]};
type Props = {
  request:typeof api;
  inDraft:(id:string)=>'here'|'other'|undefined;
  onAdd:(file:AttachmentSummary)=>string|undefined;
  onClose:()=>void;
  onSpace:(available:number)=>void;
  retryUpload?:()=>void;
};

function size(bytes:number) {
  const unit=bytes>=1024**3?3:bytes>=1024**2?2:bytes>=1024?1:0;
  return Number((bytes/1024**unit).toFixed(2))+' '+['B','KB','MB','GB'][unit];
}

export function DraftFilesButton({open}:{open:()=>void}) {
  return <button type="button" className="draft-files-trigger" title="未发送文件" aria-label="未发送文件" aria-haspopup="dialog" onClick={open}>
    <FolderOpen size={16} aria-hidden="true"/><span>未发送</span>
  </button>;
}

export function DraftFiles({request,inDraft,onAdd,onClose,onSpace,retryUpload}:Props) {
  const latestAdd=useRef(onAdd);
  latestAdd.current=onAdd;
  const dialog=useRef<HTMLDialogElement>(null);
  const status=useRef<HTMLDivElement>(null);
  const [space,setSpace]=useState<Space>();
  const [review,setReview]=useState<DraftFile>();
  const [busy,setBusy]=useState(true);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [limit,setLimit]=useState(20);
  const [sortLarge,setSortLarge]=useState(false);
  const [unknown,setUnknown]=useState<DraftFile>();
  const live=useRef(false);
  const locked=useRef(false);
  const read=async()=>{
    const value=await request<Space>('/api/attachments',{cache:'no-store',signal:AbortSignal.timeout(12000)});
    if(!Array.isArray(value?.files)||!(value.limitBytes>0))throw Error();
    return value;
  };
  useEffect(()=>{
    if(space&&!unknown&&!error)onSpace(space.limitBytes-space.usedBytes);
  },[space,unknown,error]);

  async function refresh(){
    if(locked.current)return;
    locked.current=true;
    setError(''); setBusy(true); setNotice('');
    try{
      const latest=await read();
      setSpace(latest);
      if(unknown){
        setNotice(latest.files.some(item=>item.id===unknown.id)
          ? '这份文件仍在未发送列表中。请确认是否还要删除。'
          : '这份文件已不在未发送列表中，空间用量已更新。');
        setUnknown(undefined);
      }
    }catch{setError('暂时读不到文件列表。请检查网络，再刷新核对。');}
    finally{setBusy(false);locked.current=false;}
  }
  useEffect(()=>{
    live.current=true;
    const el=dialog.current!;
    el.showModal();
    void refresh();
    return ()=>{live.current=false;el.close();};
  },[]);
  function announceProblem(message:string) {
    setError(message);
    requestAnimationFrame(()=>status.current?.scrollIntoView({block:'nearest'}));
  }
  async function add(file:DraftFile) {
    if(locked.current)return;
    if(inDraft(file.id)==='here'){onClose();return;}
    locked.current=true;
    setBusy(true);setError('');setNotice('');
    try{
      const latest=await read();
      if(!live.current)return;
      setSpace(latest);
      const current=latest.files.find(f=>f.id===file.id);
      if(!current || current.status!=='ready'){
        announceProblem('文件状态已变化，请在更新后的列表里重新选择。');
        return;
      }
      const issue=latestAdd.current(current);
      if(issue)announceProblem(issue);
    }catch{announceProblem('还没能核对这份文件。请刷新后再添加，草稿会保留。');}
    finally{setBusy(false);locked.current=false;}
  }
  async function remove(file:DraftFile){
    if(locked.current || inDraft(file.id))return;
    locked.current=true;
    setBusy(true);setError('');setNotice('');
    try {
      const result=await request<{ok:boolean;removedBytes:number}>('/api/attachments/'+encodeURIComponent(file.id)+'?mode=draft',
        {method:'DELETE',signal:AbortSignal.timeout(15000)});
      if(result?.ok!==true||result.removedBytes!==file.size)throw Error();
      setSpace(old=>old&&({...old,files:old.files.filter(item=>item.id!==file.id),
        usedBytes:old.usedBytes-file.size,draftBytes:old.draftBytes-file.size}));
      setNotice('已删除「'+file.originalName+'」，释放了 '+size(file.size)+'。');
    }catch{
      setUnknown(file);
      setError('删除结果还没确认，请先刷新核对。不会自动重复删除。');
    }finally{
      setReview(undefined);setBusy(false);locked.current=false;
      requestAnimationFrame(()=>status.current?.scrollIntoView({block:'nearest'}));
    }
  }
  const files=space && (sortLarge?[...space.files].sort((a,b)=>b.size-a.size):space.files);
  const disabled=busy||!!unknown;
  return <dialog className="draft-files" ref={dialog} aria-labelledby="draft-files-title"
    onCancel={event=>{event.preventDefault();if(review){if(!busy)setReview(undefined);}else onClose();}}>
    <header>
      <h2 id="draft-files-title">未发送文件</h2>
      <button type="button" disabled={busy||!!review} aria-label="刷新文件列表" onClick={()=>void refresh()}><RefreshCw size={16}/></button>
      <button type="button" disabled={busy&&!!review} aria-label="关闭未发送文件" onClick={onClose}><X size={19}/></button>
    </header>
    {review?<section className="draft-files-review">
      <h3>删除「{review.originalName}」？</h3>
      <p>将释放 {size(review.size)}。其他页面草稿里的这份文件也会失效，删除后无法恢复。</p>
      <div><button autoFocus type="button" disabled={busy} onClick={()=>setReview(undefined)}>保留文件</button>
        <button type="button" disabled={disabled||!!inDraft(review.id)} className="draft-files-confirm" onClick={()=>void remove(review)}>{busy?'正在删除…':'确认删除'}</button></div>
    </section>:<section>
      {space && <>
        <div className="draft-files-summary">
          <strong>{size(space.draftBytes)}</strong> 未发送
          <span>附件共用 {size(space.usedBytes)} / {size(space.limitBytes)}</span>
        </div>
        <div className="draft-files-meter" aria-hidden="true"><i style={{width:Math.min(100,(space.usedBytes-space.draftBytes)*100/space.limitBytes)+'%'}}/><b style={{width:Math.min(100,space.draftBytes*100/space.limitBytes)+'%'}}/></div>
        <p>可放回当前草稿，确认后再发送。移出草稿不会删除文件。</p>
        {space.processing>0&&<p>还有 {space.processing} 份正在上传或处理，稍后刷新查看。未传完的文件将在上传开始 24 小时后清理。</p>}
      </>}
      <div ref={status} role="status" aria-live="polite" className="draft-files-status">
        {error||notice||(busy?'正在核对文件…':'')}
        {retryUpload&&!error&&!disabled&&space&&<button type="button" className="draft-files-retry" onClick={retryUpload}>继续上传</button>}
        {error&&<button type="button" disabled={busy} onClick={()=>void refresh()}>刷新核对</button>}
      </div>
      {space&&!space.files.length&&!busy&&!error&&<p className="draft-files-empty">{space.processing?'等待文件处理完成。':space.usedBytes?'没有未发送文件。其他附件请到原对话或工作台查看。':'暂时没有未发送文件。'}</p>}
      {files&&files.length>1&&<div className="draft-files-sort">
        <span>{files.length} 份文件</span>
        <button type="button" disabled={disabled} aria-pressed={sortLarge} onClick={()=>setSortLarge(value=>!value)}>{sortLarge?'按时间查看':'大文件优先'}</button>
      </div>}
      <ul>{files?.slice(0,limit).map(file=>{
        const draft=inDraft(file.id);
        return <li key={file.id}>
          <FileText size={18} aria-hidden="true"/>
          <div><strong>{file.originalName}</strong>
            <small>{size(file.size)} · {new Date(file.createdAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}
              {draft==='here'?' · 当前草稿':draft==='other'?' · 其他草稿':''}{file.status==='failed'?' · 解析失败':''}</small>
          </div>
          {draft!=='other'&&(file.status==='ready'||draft==='here')&&<button type="button" disabled={disabled} onClick={()=>void add(file)}>{draft?'回到草稿':'放入草稿'}</button>}
          {!draft&&<button type="button" disabled={disabled} aria-label={'删除 '+file.originalName} onClick={()=>setReview(file)}><Trash2 size={16}/></button>}
        </li>;
      })}</ul>
      {files&&files.length>limit&&<button type="button" onClick={()=>setLimit(n=>n+20)}>查看更多文件</button>}
    </section>}
  </dialog>;
}
