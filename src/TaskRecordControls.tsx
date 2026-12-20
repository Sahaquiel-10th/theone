import {useRef,useState} from 'react';
import {Archive,ArrowUpRight,ChevronDown,CornerUpLeft,MessageSquarePlus} from 'lucide-react';
import {confirmAction} from './ConfirmAction';
import {followUpLabel,type TaskFollowUp,type FollowUpChoice} from './taskFollowUp';

export function TopicControl({topicId,busy,hasDraft,onChange}:{
  topicId:string;busy:boolean;hasDraft:boolean;
  onChange:(expected:string,operation:string)=>Promise<void>;
}){
  const [error,setError]=useState('');
  const operation=useRef<string|null>(null),lock=useRef(false);
  async function change(){
    if(busy||lock.current)return;
    lock.current=true;
    try{
      const accepted=await confirmAction({title:'换个话题？',
        message:'接下来不会自动带入之前的聊天、附件和任务成果。向上翻，仍能回看原来的对话。',
        details:['偏好和已连接的账号会保留，之前的任务有进展也会通知你。',
          ...(hasDraft?['未发送的内容会留在输入框里，发送前请检查附件和所选功能。']:[])],
        confirmLabel:error?'重新核对':'开始新话题',cancelLabel:'先不换'});
      if(!accepted)return;
      setError('');
      operation.current??=crypto.randomUUID();
      await onChange(topicId,operation.current);
    }catch(e){setError(e instanceof Error?e.message:'话题暂时没切换，请重新核对。');}
    finally{lock.current=false;}
  }
  return <div className="one-topic-control">
    <button className="one-topic-trigger" type="button" disabled={busy} onClick={()=>void change()}>
      <MessageSquarePlus size={16} aria-hidden="true"/>{busy?'正在切换…':'换个话题'}
    </button>
    {error?<span role="alert">{error}</span>:null}
  </div>;
}

export function FollowUpList({items,onOpen,onChange,archiveFor,shelving=false,searching=false}:{
  shelving?:boolean; searching?:boolean;
  archiveFor:(id:string)=>(()=>Promise<void>)|undefined;
  items:TaskFollowUp[];onOpen:(id:string)=>void;
  onChange:(item:TaskFollowUp,disposition:FollowUpChoice)=>Promise<void>;
}){
  const [busy,setBusy]=useState(''),[error,setError]=useState(''),[last,setLast]=useState<TaskFollowUp>();
  const [receipt,setReceipt]=useState('');
  const lock=useRef(false);
  async function change(item:TaskFollowUp,disposition:FollowUpChoice|'archive'){
    if(lock.current||shelving)return;
    lock.current=true;setBusy(item.id);setError('');setReceipt('');
    try{
      if(disposition==='archive'){
        await archiveFor(item.taskId)?.();
        return;
      }
      await onChange(item,disposition);
      setLast(disposition==='closed'?item:undefined);
      if(disposition!=='closed')setReceipt(disposition==='active'?'已放回任务动态，原任务没有重新执行。':'提醒已收起，可在下方「已收起的提醒」里放回。');
    }catch(e){setError(disposition==='archive'&&e instanceof Error?e.message:'这条跟进还没更新，请打开原任务核对最新进展。');}
    finally{setBusy('');lock.current=false;}
  }
  if(!items.length&&!last&&!error)return null;
  const active=items.filter(item=>item.disposition==='active');
  const shelved=items.filter(item=>item.disposition==='shelved');
  const row=(item:TaskFollowUp)=><div className="one-record-item" key={item.id}>
      <button type="button" onClick={()=>onOpen(item.taskId)}>
        <strong>{item.title}</strong><span>{followUpLabel(item.state)}{item.disposition==='shelved'?' · 已收起':''}</span><ArrowUpRight size={15} aria-hidden="true"/>
      </button>
      <div>
        <button type="button" disabled={!!busy||shelving} onClick={()=>void change(item,item.disposition==='shelved'?'active':'shelved')}>{item.disposition==='shelved'?'放回任务动态':'收起提醒'}</button>
        <button type="button" disabled={!!busy||shelving} title="只结束本轮提醒，已有成果和记录保留" aria-label={`结束跟进：${item.title}`} onClick={()=>void change(item,'closed')}>结束跟进</button>
        {archiveFor(item.taskId)?<button type="button" title="归档" aria-label={`归档：${item.title}`} disabled={!!busy||shelving} onClick={()=>void change(item,'archive')}><Archive size={15} aria-hidden="true"/></button>:null}
      </div>
    </div>;
  return <section className="one-record-follow" aria-label="任务提醒">
    {receipt?<p role="status">{receipt}</p>:null}
    {active.length?<><h4>等你处理 <span>{active.length}</span></h4>{active.map(row)}</>:null}
    {shelved.length?<details className="one-record-shelved" open={searching||undefined}>
      <summary>已收起的提醒 · {shelved.length}<ChevronDown size={15} aria-hidden="true"/></summary>
      {shelved.map(row)}
    </details>:null}
    {last?<p role="status">已结束「{last.title}」本轮提醒，原任务仍保留。<button type="button" disabled={!!busy||shelving} onClick={()=>void change(last,'active')}><CornerUpLeft size={13}/>撤销</button></p>:null}
    {error?<p role="alert">{error}</p>:null}
  </section>;
}
