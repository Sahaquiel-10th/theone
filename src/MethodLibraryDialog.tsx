import {useEffect,useRef,useState} from 'react';
import {ArrowLeft,Check,ChevronRight,Search} from 'lucide-react';
import {METHOD_KINDS,METHOD_STYLES,type MethodCandidate,type MethodKind,type MethodStyle,type PersonalMethod,type PersonalMethodLibrary} from '../server/personalMethodTypes';
import {SettingsDialog} from './SettingsControls';
import {coordinatorInputFeedback} from './coordinatorInput';
import {matchingMethods,methodCandidates,methodDraft,readLibrary,type MethodIntent,type MethodTarget} from './personalMethodActions';
import {useMethodChange} from './useMethodChange';
import type {api as Api} from './oneApi';

type SourceTask={id:string;title:string;updatedAt:string};
export type MethodOpening={
 target:MethodTarget; intent?:MethodIntent; sourceId?:string; methodId?:string;
};
type Screen='list'|'detail'|'edit'|'preferences'|'styles'|'trash'|'delete'|'restore'|'source'|'choose';
type Props={opening:MethodOpening;api:typeof Api;tasks:SourceTask[];close:()=>void;changed:()=>void};
const date=(stamp:string)=>new Date(stamp).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
const styles=Object.keys(METHOD_STYLES) as MethodStyle[];
const kinds=Object.keys(METHOD_KINDS) as MethodKind[];
const copy:Record<Screen,string>={list:'我的做法',detail:'查看做法',edit:'编辑做法',delete:'删除做法',restore:'恢复做法',trash:'已删除的做法',preferences:'同类偏好',styles:'设置同类偏好',source:'指的是哪件事？',choose:'选择要保留的内容'};

export function MethodLibraryDialog({opening,api,tasks,close,changed}:Props){
 const {intent,sourceId,methodId,target}=opening;
 const pick=intent?.action==='pick'?intent:undefined;
 const fromRequest=intent?.action==='remember'||intent?.action==='save';
 const [task,setTask]=useState(sourceId);
 const [screen,setScreen]=useState<Screen>(fromRequest?(task?'choose':'source'):methodId?'detail':'list');
 const [query,setQuery]=useState(pick?.query??'');
 const [selected,setSelected]=useState(methodId);
 const [edits,setEdits]=useState({name:'',instructions:''});
 const [kind,setKind]=useState<MethodKind>('proposal');
 const [checked,setChecked]=useState<MethodStyle[]>([]);
 const [library,setLibrary]=useState<PersonalMethodLibrary>();
 const [candidates,setCandidates]=useState<MethodCandidate[]>();
 const [refresh,setRefresh]=useState(0);
 const [loadingError,setLoadingError]=useState('');
 const [notice,setNotice]=useState('');
 const [finished,setFinished]=useState(false);
 const [generation,setGeneration]=useState(0);
 const [applyError,setApplyError]=useState('');
 const autoPlaced=useRef(false);
 const change=useMethodChange(api,changed);
 const item=library?.methods.find(m=>m.id===selected);
 const preference=library?.preferences.find(p=>p.kind===kind);
 const isTask=!!target.taskId;
 const entry=screen==='source'||screen==='choose';
 const browse=screen==='list'||screen==='preferences'||screen==='trash';
 const title=screen==='choose'&&intent?.action==='save'?'保存哪次做法？':copy[screen];
 const draftText=pick?.request??(fromRequest?'':target.draft);
 const contentRef=useRef<HTMLDivElement>(null);

 function leave(){
  if(screen==='edit'&&item&&(edits.name!==item.name||edits.instructions!==item.instructions)&&!window.confirm('还没有保存本次修改，确定放弃吗？'))return;
  close();
 }
 function move(next:Screen){
  change.clearError();setApplyError('');setNotice('');setScreen(next);setGeneration(v=>v+1);
 }
 function place(text:string){
  const problem=coordinatorInputFeedback(text)||target.onDraft(text,target.draft);
  if(problem){setApplyError(problem);return;}
  close();
 }
 function placeItem(method:PersonalMethod){
  if(method.deletedAt||finished)return;
  place(methodDraft(method,draftText));
 }
 function completed(text:string){
  if(fromRequest&&!finished){
   const reason=target.onDraft('',target.draft);
   if(reason)text+=' 草稿已变化，保留现在的内容。';
   setFinished(true);
  }
  setNotice(text);
 }
 function pickStyles(selectedKind:MethodKind){
  setKind(selectedKind);
  setChecked(library?.preferences.find(p=>p.kind===selectedKind)?.styles??[]);
  move('styles');
 }
 function openDetail(method:PersonalMethod){
  setSelected(method.id);move(method.deletedAt?'restore':'detail');
 }
 function record(method:PersonalMethod){
  setLibrary(old=>old&&({...old,methods:[method,...old.methods.filter(m=>m.id!==method.id)]}));
  setCandidates(old=>old?.map(c=>c.version===method.version?{...c,method}:c));
  setSelected(method.id);
 }
 function saveCandidate(candidate:MethodCandidate){
  if(candidate.method){openDetail(candidate.method);return;}
  void change.apply({type:'save',candidate},result=>{
   if('method' in result){
    record(result.method);
    if(result.method.deletedAt){move('restore');return;}
    move('detail');
    completed('已存到我的做法。只有你能查看，其他任务的偏好保持不变。');
   }
  });
 }
 function reload(){
  if(screen==='edit'&&!window.confirm('重新加载会放弃未保存的修改。确定继续吗？'))return;
  change.clearError();setLoadingError('');setLibrary(undefined);setCandidates(undefined);
  setRefresh(v=>v+1);
  move(fromRequest&&task?'choose':'list');
 }
 useEffect(()=>{
  let active=true;
  setLoadingError('');
  const load=async()=>{
   try{
    const [data,options]=await Promise.all([readLibrary(api),task&&fromRequest?methodCandidates(api,task):undefined]);
    if(!active)return;
    setLibrary(data);setCandidates(options);
    if(methodId&&data.methods.find(m=>m.id===methodId)?.deletedAt)setScreen('restore');
    if(pick?.query&&!autoPlaced.current){
     autoPlaced.current=true;
     const choices=matchingMethods(data.methods,pick.query,true);
     if(choices.length===1)placeItem(choices[0]);
    }
   }catch{if(active)setLoadingError('暂时无法读取做法。原任务和草稿都保留了，请重新加载。');}
  };
  void load();
  return()=>{active=false;};
 },[api,task,refresh]);
 useEffect(()=>{
  if(!generation)return;
  contentRef.current?.closest('dialog')?.scrollTo({top:0});
  contentRef.current?.focus({preventScroll:true});
 },[generation]);

 const items=matchingMethods(library?.methods??[],query,!!pick);
 const deleted=library?.methods.filter(m=>m.deletedAt)??[];
 function card(method:PersonalMethod,removed=false){
  return <li key={method.id} className="method-card">
   <button type="button" className="method-preview" onClick={()=>openDetail(method)}>
    <span><strong>{method.name}</strong>
     <small>{METHOD_KINDS[method.kind]} · {removed?'删除于':'更新于'} {date(method.deletedAt||method.updatedAt)}</small>
     <span className="method-excerpt">{method.instructions}</span>
    </span>
    <ChevronRight size={16} aria-hidden="true"/>
   </button>
   <button type="button" className="method-secondary" onClick={()=>removed||finished?openDetail(method):placeItem(method)}>{removed?'恢复':finished?'查看':'使用'}</button>
  </li>;
 }
 function detail(method:PersonalMethod){
  if(screen==='delete'||screen==='restore')return <>
   <h3>{method.name}</h3>
   <p>{screen==='delete'?'删除后可在「已删除」里恢复。原任务和同类偏好保持不变。':'恢复到「我的做法」后可再次使用，不会重做原任务。'}</p>
   <div className="method-actions">
    <button type="button" className="primary" onClick={()=>void change.apply({type:screen==='delete'?'delete':'restore',item:method},result=>{
     if('method' in result){
      record(result.method);
      if(result.method.deletedAt){move('trash');setNotice('已移到「已删除」，需要时可以恢复。');}
      else{move('detail');completed('已恢复到我的做法。');}
     }
    })}>{screen==='delete'?'确认删除':'确认恢复'}</button>
    <button type="button" onClick={()=>move(screen==='delete'?'detail':'trash')}>取消</button>
   </div>
  </>;
  if(screen==='edit')return <form className="method-editor" onSubmit={event=>{
   event.preventDefault();
   if(!edits.name.trim()||!edits.instructions.trim())return;
   void change.apply({type:'edit',item:method,...edits},result=>{
    if('method' in result){record(result.method);move('detail');setNotice('已保存修改。下次使用时生效。');}
   });
  }}>
   <label>做法名称<input value={edits.name} maxLength={48} required onChange={e=>setEdits({...edits,name:e.target.value})}/></label>
   <label>怎么做<textarea rows={9} maxLength={1800} value={edits.instructions} required onChange={e=>setEdits({...edits,instructions:e.target.value})}/></label>
   <p className="method-muted">只写可复用的步骤和核对要求。客户资料、金额、文件路径和权限留到下次交办时再给。</p>
   <div className="method-actions">
    <button type="submit" className="primary" disabled={!edits.name.trim()||!edits.instructions.trim()}>保存修改</button>
    <button type="button" onClick={()=>move('detail')}>放弃修改</button>
   </div>
  </form>;
  return <>
   <h3>{method.name}</h3>
   <p className="method-muted">{METHOD_KINDS[method.kind]} · 仅自己可见 · {date(method.updatedAt)} 更新</p>
   <p className="method-instructions">{method.instructions}</p>
   <div className="method-actions">
    {!finished?<button type="button" className="primary" onClick={()=>placeItem(method)}>{target.projectChat?'放入当前对话':isTask?'放到此任务的草稿':'放入主对话'}</button>:null}
    <button type="button" onClick={()=>{setEdits({name:method.name,instructions:method.instructions});move('edit');}}>编辑</button>
    <button type="button" onClick={()=>pickStyles(method.kind)}>设置同类偏好</button>
    <button type="button" onClick={()=>move('delete')}>删除</button>
   </div>
  </>;
 }

 function preferences(){
  if(screen==='preferences')return <>
   <p className="method-muted">只在同类工作中使用。你这次的具体要求优先。</p>
   <ul>{kinds.map(value=>{
    const pref=library?.preferences.find(p=>p.kind===value);
    return <li key={value} className="method-card"><button className="method-preview" type="button" onClick={()=>pickStyles(value)}>
     <span><strong>{METHOD_KINDS[value]}</strong><small>{pref?.styles.length?pref.styles.map(style=>METHOD_STYLES[style]).join('、'):'未设置'}</small></span><ChevronRight size={16} aria-hidden="true"/>
    </button></li>;
   })}</ul>
  </>;
  function submit(next:MethodStyle[]){
   void change.apply({type:'preference',kind,revision:preference?.revision??0,styles:next},result=>{
    if('preference' in result){
     setLibrary(old=>old&&({...old,preferences:[result.preference,...old.preferences.filter(p=>p.kind!==kind)]}));
     move('preferences');completed(next.length?`已记住「${METHOD_KINDS[kind]}」偏好，只用于同类工作。`:`已撤回「${METHOD_KINDS[kind]}」偏好。`);
    }
   });
  }
  const different=styles.some(style=>checked.includes(style)!==!!preference?.styles.includes(style));
  return <>
   <h3>以后做「{METHOD_KINDS[kind]}」时</h3>
   <p className="method-muted">只记住勾选的表达习惯。项目资料和操作权限不会随偏好保存。</p>
   <div className="method-checks">{styles.map(value=><label key={value}>
    <input type="checkbox" checked={checked.includes(value)} onChange={e=>setChecked(e.target.checked?[...checked,value]:checked.filter(v=>v!==value))}/>
    {METHOD_STYLES[value]}
   </label>)}</div>
   <div className="method-actions">
    <button type="button" className="primary" disabled={!different} onClick={()=>submit(checked)}>{checked.length?'保存偏好':'撤回偏好'}</button>
    {preference?.styles.length&&checked.length?<button type="button" onClick={()=>submit([])}>撤回这类偏好</button>:null}
    <button type="button" onClick={()=>move(fromRequest&&!finished?'choose':'preferences')}>取消</button>
   </div>
  </>;
 }

 function chooseSource(){
  if(screen==='source')return <>
   <p>请选一件已有成果的任务。这里只读取可用做法，不会重做。</p>
   <ul>{tasks.map(t=><li key={t.id} className="method-card">
    <button type="button" className="method-preview" onClick={()=>{if(task!==t.id){setTask(t.id);setCandidates(undefined);}move('choose');}}>
     <span><strong>{t.title}</strong><small>{date(t.updatedAt)}</small></span><ChevronRight size={16} aria-hidden="true"/>
    </button>
   </li>)}</ul>
   <p className="method-muted">没找到？也可在任务记录中打开原成果，选择「保存做法」。</p>
  </>;
  const selectedTask=tasks.find(t=>t.id===task);
  return <>
   {selectedTask?<h3>{selectedTask.title}</h3>:null}
   {loadingError?null:!candidates?<p role="status">正在核对这件事的成果…</p>:!candidates.length?<p>还没找到可以单独保存的做法。请先在原任务里确认成果是否已经交付。</p>:<>
    <p className="method-muted">{intent?.action==='remember'?'只存这套做法，等你选用时再用。想在同类工作中一直沿用某些习惯，可以单独设置偏好。':'只保留方法和验收要求。原文件、价格和权限不带入下次任务。'}</p>
    <ul>{candidates.map((candidate,index)=><li key={candidate.version} className="method-choice">
     <strong>{candidates.length>1?`${index+1}. `:''}{candidate.method?.name??candidate.name}</strong>
     {candidate.deliveredAt?<small>{date(candidate.deliveredAt)} 交付</small>:null}
     <div className="method-actions">
      <button type="button" className="primary" onClick={()=>saveCandidate(candidate)}>{candidate.method?.deletedAt?'恢复做法':candidate.method?'查看已存做法':'只存这套做法'}</button>
      {intent?.action==='remember'?<button type="button" onClick={()=>pickStyles(candidate.kind)}>设置同类偏好</button>:null}
     </div>
    </li>)}</ul>
   </>}
   {task?<button type="button" onClick={()=>move('source')}>换一件事</button>:null}
  </>;
 }
 return <SettingsDialog className="personal-methods" title={title} onClose={leave}>
  <div ref={contentRef} tabIndex={-1}>
   {change.pending||notice?<p className="method-feedback" role="status">{!change.pending?<Check size={15} aria-hidden="true"/>:null}<span>{change.pending||notice}</span></p>:null}
   {change.error||applyError||loadingError?<p role="alert" className="method-feedback is-problem">
    {change.error||applyError||loadingError}
    {change.recheck?<button type="button" disabled={!!change.pending} onClick={change.recheck}>核对更改</button>:
     loadingError||change.error?<button type="button" onClick={reload}>重新加载</button>:null}
   </p>:null}
   {!library&&!loadingError?<p role="status">正在读取我的做法…</p>:null}
   {library?<fieldset className="method-form" disabled={change.locked}>
    {browse?<nav className="method-tabs" aria-label="我的做法分类">
     <button type="button" aria-pressed={screen==='list'} onClick={()=>move('list')}>我的做法</button>
     <button type="button" aria-pressed={screen==='preferences'} onClick={()=>move('preferences')}>同类偏好</button>
     <button type="button" aria-pressed={screen==='trash'} onClick={()=>move('trash')}>已删除</button>
    </nav>:screen!=='edit'&&!entry?<button type="button" className="method-back" onClick={()=>move(screen==='styles'?'preferences':'list')}><ArrowLeft size={14} aria-hidden="true"/>返回{screen==='styles'?'同类偏好':'我的做法'}</button>:null}
    {screen==='list'?<>
     <label className="method-search"><Search size={15} aria-hidden="true"/><input type="search" aria-label="搜索我的做法" placeholder="按名称或类型查找" value={query} onChange={event=>setQuery(event.target.value)}/></label>
     <p className="method-muted">{draftText.trim()?'这次写好的要求会保留。':''}{target.projectChat?'只填入当前对话的草稿，发送前可以编辑。':isTask?'选用后填入当前任务，沿用该任务的上下文。换客户时请从主对话使用。':'选用后填入主对话，由你补充本次材料后发送。'}</p>
     {items.length?<ul>{items.map(item=>card(item))}</ul>:<>
      <p>{query.trim()?'没有找到匹配的做法。可以换个名称查找。':'还没有做法。等任务交付后，在满意的那版成果旁点「保存做法」。'}</p>
      {pick?.request?<button type="button" className="method-secondary" onClick={()=>place(pick.request)}>只把本次要求放回草稿</button>:null}
     </>}
    </>:entry?chooseSource():screen==='preferences'||screen==='styles'?preferences():screen==='trash'?
     deleted.length?<ul>{deleted.map(item=>card(item,true))}</ul>:<p>没有已删除的做法。</p>:
     item?detail(item):<p>这条做法已经变化。请回到「我的做法」重新查看。</p>}
   </fieldset>:null}
  </div>
 </SettingsDialog>;
}
