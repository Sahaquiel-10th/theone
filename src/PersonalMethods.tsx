import {createContext,forwardRef,useCallback,useContext,useEffect,useImperativeHandle,useMemo,useRef,useState,type ReactNode} from 'react';
import {Bookmark,Check,X} from 'lucide-react';
import {currentApiIdentity,type api as Api} from './oneApi';
import type {MethodCandidate,PersonalMethod} from '../server/personalMethodTypes';
import {methodCandidates,methodIntent,resultSuggestion,type MethodTarget} from './personalMethodActions';
import {MethodLibraryDialog,type MethodOpening} from './MethodLibraryDialog';
import {useMethodChange} from './useMethodChange';
import type {MessageAttachment} from './preview/dispatchPreviewState';

export type MethodCommands={handle:(rawText:string,boundTaskId?:string,target?:MethodTarget)=>boolean};
type Props={
 children:ReactNode;enabled:boolean;api:typeof Api;tasks:{id:string;title:string;updatedAt:string}[];
 draft:string;topic?:string;onDraft:MethodTarget['onDraft'];
};
type Session=MethodCommands&{
 api:typeof Api;generation:number;changed:()=>void;
 show:(options?:{target?:MethodTarget;methodId?:string})=>void;
};
const MethodContext=createContext<Session|null>(null);

/** Scope comes from Studio's authenticated API and the mounted workspace.
 * The picker can only place text in a draft, never submit or resume a task. */
export const PersonalMethods=forwardRef<MethodCommands,Props>(function PersonalMethods(props,ref){
 const [opening,setOpening]=useState<(MethodOpening&{topic?:string})>();
 const [generation,setGeneration]=useState(0);
 const current=useRef(props);current.current=props;
 const changed=useCallback(()=>setGeneration(n=>n+1),[]);
 const open=useCallback((options:{target?:MethodTarget;methodId?:string;intent?:MethodOpening['intent'];sourceId?:string}={})=>{
  const {draft,topic,api,enabled}=current.current;
  if(!enabled)return;
  const target:MethodTarget=options.target??{draft,onDraft:(text,expected)=>{
   const state=current.current;
   if(state.topic!==topic||state.api!==api||!state.enabled||state.draft!==expected)
    return '当前账号、话题或草稿有变化。已保留现有内容，请关掉窗口后重新选择。';
   return state.onDraft(text,expected);
  }};
  setOpening({...options,topic,target});
 },[]);
 const handle=useCallback<MethodCommands['handle']>((text,taskId,target)=>{
  if(!current.current.enabled)return false;
  const intent=methodIntent(text);
  if(!intent)return false;
  open({intent,sourceId:taskId,target});return true;
 },[open]);
 useImperativeHandle(ref,()=>({handle}),[handle]);
 const session=useMemo(()=>props.enabled?{api:props.api,generation,changed,handle,show:open}:null,
  [props.enabled,props.api,generation,changed,handle,open]);
 useEffect(()=>{if(!props.enabled)setOpening(undefined);},[props.enabled]);
 return <MethodContext.Provider value={session}>
  {props.children}
  {opening&&session?<MethodLibraryDialog api={session.api} tasks={props.tasks} opening={opening} changed={changed} close={()=>setOpening(undefined)}/>:null}
 </MethodContext.Provider>;
});

// A project Skills menu lives inside its own composer. Picking a saved
// method there must never write into the assistant draft behind the page.
export const MethodDraftContext=createContext<MethodTarget|undefined>(undefined);
export function MethodsButton({target,beforeOpen}:{target?:MethodTarget;beforeOpen?:()=>void}){
 const session=useContext(MethodContext);
 const currentDraft=useContext(MethodDraftContext);
 if(!session)return null;
 return <button type="button" className="personal-methods-open" aria-haspopup="dialog" onClick={event=>{
  const more=event.currentTarget.closest('details');if(more)more.open=false;
  beforeOpen?.();session.show({target:target??currentDraft});
 }}>{target?'在此对话用做法':'我的做法'}</button>;
}

function SaveControl({candidate,session,position}:{candidate:MethodCandidate;session:Session;position?:number}){
 const change=useMethodChange(session.api,session.changed);
 const [receipt,setReceipt]=useState<{value:PersonalMethod;undo?:boolean}>();
 const record=receipt&&receipt.value.revision>=(candidate.method?.revision??0)?receipt.value:candidate.method;
 const name=candidate.part?candidate.name:'';
 const label=position?`${position}. ${name}`:name;
 const [confirmRestore,setConfirmRestore]=useState(false);
 function write(){
  if(record)return;
  void change.apply({type:'save',candidate},r=>{
   if('method' in r)setReceipt({value:r.method,undo:r.created});
  });
 }
 function revise(action:'delete'|'restore'){
  if(!record)return;
  void change.apply({type:action,item:record},r=>{
   if('method' in r){setReceipt({value:r.method});setConfirmRestore(false);}
  });
 }
 return <div className="method-result-actions">
  {change.pending?<span role="status">{change.pending}</span>:change.recheck?
   <button type="button" onClick={change.recheck}>核对保存状态</button>:
   record?.deletedAt?confirmRestore?<>
    <span>恢复「{record.name}」到我的做法？</span>
    <button type="button" onClick={()=>revise('restore')}>确认恢复</button>
    <button type="button" onClick={()=>setConfirmRestore(false)}>取消</button>
   </>:<>
    {receipt?.value.deletedAt?<span role="status">已从我的做法移除</span>:null}
    <button type="button" onClick={()=>setConfirmRestore(true)}>恢复{label}做法</button>
   </>:record?<>
    <span role="status" data-method-saved={receipt?.undo && receipt.value.revision===record.revision || undefined}><Check size={14} aria-hidden="true"/>{label?label+' · ':''}已存到我的做法</span>
    <button type="button" onClick={()=>session.show({methodId:record.id})}>查看</button>
    {receipt?.undo&&receipt.value.revision===record.revision?<button type="button" onClick={()=>revise('delete')}>撤销</button>:null}
   </>:<button type="button" title="私有保存步骤和验收要求，不会重新执行" onClick={write}>
    <Bookmark size={14} aria-hidden="true"/>{label?`保存「${label}」做法`:'保存做法'}
   </button>}
  {change.error&&!change.pending?<span role="alert">{change.error}</span>:null}
 </div>;
}

function Suggestion({candidate,target,files}:{candidate:MethodCandidate;target:MethodTarget;files:MessageAttachment[]}){
 const suggestion=resultSuggestion(candidate,files);
 const {workspaceId,userId}=currentApiIdentity();
 const key='one-method-hint:'+JSON.stringify([workspaceId,userId,candidate.version]);
 const [hidden,setHidden]=useState(()=>{try{return sessionStorage.getItem(key)==='dismissed';}catch{return false;}});
 const [notice,setNotice]=useState('');
 useEffect(()=>setNotice(''),[target.draft]);
 if(!suggestion||hidden)return null;
 function dismiss(){
  setHidden(true);
  try{sessionStorage.setItem(key,'dismissed');}catch{/* The current view still hides it in private browsing. */}
 }
 return <div className="method-next">
  {notice?<span role="status">{notice}</span>:<button type="button" title="只放入草稿" onClick={()=>{
   if(target.draft.trim()){setNotice('草稿已有内容，已保留。处理后可以再选。');return;}
   const reason=target.onDraft(suggestion.text,'');
   if(reason){setNotice(reason);return;}
   dismiss();
  }}>{suggestion.label} · 放入草稿</button>}
  <button type="button" aria-label="关闭这条建议" onClick={dismiss}><X size={14} aria-hidden="true"/></button>
 </div>;
}

type TaskWithResults={id:string;updatedAt?:string;messagesLoaded?:boolean;messages:{id?:string;role:string;attachments?:MessageAttachment[]}[]};
type Results={taskId:string;items:MethodCandidate[];failed?:boolean};

/** Only a server-verified version can show a save action. Candidate identity
 * never comes from the label, filename, author, order, or completion status. */
export function useResultMethods(task?:TaskWithResults,target?:MethodTarget,canSuggest=false){
 const session=useContext(MethodContext);
 const [results,setResults]=useState<Results>();
 const [reload,setReload]=useState(0);
 const taskId=task?.id,available=task?.messagesLoaded!==false;
 const messages=task?.messages??[];
 const last=messages.at(-1);
 // Avoid a secondary read for ordinary conversations, logs and text-only
 // replies. This is a read optimization; the server still decides eligibility.
 const lastResultId=messages.filter(m=>m.role==='assistant'&&(m.id?.startsWith('execution_proposal_')||m.attachments?.length)).at(-1)?.id;
 const call=session?.api;
 useEffect(()=>{
  if(!call||!available||!taskId||!lastResultId)return;
  let current=true;
  void methodCandidates(call,taskId).then(items=>{
   if(current)setResults({taskId,items});
  }).catch(()=>{if(current)setResults(old=>({taskId,items:old?.taskId===taskId?old.items:[],failed:true}));});
  return()=>{current=false;};
 },[taskId,call,session?.generation,lastResultId,task?.updatedAt,available,reload]);

 function render(messageId?:string){
  if(!session||!taskId||!messageId||!lastResultId||results?.taskId!==taskId||!available)return null;
  const candidates=results.items.filter(c=>c.messageId===messageId);
  const suggest=canSuggest&&last?.id===messageId&&candidates.length===1&&!results.failed;
  if(!candidates.length&&!(results.failed&&lastResultId===messageId))return null;
  return <div className="method-result">
   {candidates.map((c,index)=><SaveControl key={c.version} session={session} candidate={c} position={candidates.length>1?index+1:undefined}/>)}
   {suggest&&target&&last?.attachments?.length?<Suggestion candidate={candidates[0]} key={candidates[0].version} target={target} files={last.attachments}/>:null}
   {results.failed&&lastResultId===messageId?<div className="method-result-actions" role="status">
    <span>暂时无法核对做法。</span><button type="button" onClick={()=>setReload(v=>v+1)}>重新查看</button>
   </div>:null}
  </div>;
 }
 return {render,handle:session?.handle};
}
