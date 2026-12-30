import {ConversationTurns,indexConversationTurns,type ConversationTurn} from '../ConversationTurn';
import type {TaskFollowUp} from '../taskFollowUp';
import {newlySettledTurns} from '../conversationRuns';
import {useFollowLatest} from '../useFollowLatest';
import type {Message,Task} from './dispatchPreviewState';
import {Lightbulb} from 'lucide-react';
import {MessageMarkdown, ImagePreview, hasInlineImage} from '../MessageMarkdown';
import {ResponseProgress} from '../ResponseProgress';
import {privateImageUrl} from '../coordinatorMessage';
import {Fragment,useEffect,useRef,useState,type ReactNode} from 'react';
import {MessageSources} from '../MessageSources';
import {MessageAttachments} from '../MessageAttachments';
import {conversationTaskReport,messageTaskIds} from '../conversationClarity';
import {OneMessageAvatar} from '../OneMessageAvatar';
import {conversationTimeline,type ConversationInlineEntry} from '../conversationTimeline';

/** The server can return one media receipt for several branches. Never borrow
 * attachments from another report, previous retry or an unloaded question. */
function allMediaDelivered(message:Message,linked:string[],items:{taskId:string}[],current?:ConversationTurn[]){
 if(!current||linked.length!==items.length||linked.length!==current.length)return false;
 const ids=new Set(items.map(item=>item.taskId));
 if(ids.size!==linked.length||!linked.every(id=>ids.has(id)&&current.filter(t=>t.taskId===id).length===1))return false;
 if(message.imageUrl&&(!privateImageUrl(message.imageUrl)||!current.some(t=>t.deliveredImageUrl===message.imageUrl)))return false;
 const files=new Set(current.flatMap(t=>t.deliveredFileIds??[]));
 return (message.files??[]).every(file=>!!file.id&&files.has(file.id)&&(!file.status||file.status==='ready')&&!file.parseError);
}

/** The main conversation keeps the original user turn as the anchor for its replies. */
export function CoordinatorConversation({messages,tasks,topicId,followUps,pending,onOpen,visible=true,progress,onStop,onRestore,completed=false,hasEarlierHistory=false,loadingHistory=false,onLoadHistory,renderAssistantActions,onContinue,renderTaskRecovery,renderPreparation,inlineEntries=[],turns=[]}:{turns?:ConversationTurn[];topicId?:string;followUps?:TaskFollowUp[];inlineEntries?:ConversationInlineEntry[];messages:Message[];tasks:Task[];pending:boolean;onOpen:(id:string)=>void;visible?:boolean;progress?:{phase:string;startedAt:string}|null;onStop?:()=>Promise<void>;onRestore?:(message:Message)=>void;completed?:boolean;hasEarlierHistory?:boolean;loadingHistory?:boolean;onLoadHistory?:()=>Promise<void>;renderAssistantActions?:(message:Message)=>ReactNode;onContinue?:(message:Message)=>void;renderPreparation?:(message:Message)=>ReactNode;renderTaskRecovery?:(taskId:string,messageId?:string)=>{label:string;content:ReactNode}|undefined}) {
 const [retainProgress,setRetainProgress]=useState(pending),lastProgress=useRef(progress);
 if(pending&&progress)lastProgress.current=progress;
 useEffect(()=>{if(pending){setRetainProgress(true);return;}if(!completed){setRetainProgress(false);return;}const timer=setTimeout(()=>setRetainProgress(false),350);return()=>clearTimeout(timer);},[pending,completed]);
 const {scroll,newMessages,onScroll,showStart,showLatest}=useFollowLatest('coordinator',visible);
 const watching=useRef(new Set<string>());
 const [returns,setReturns]=useState<string[]>([]);
 const findReturn=(id:string)=>Array.from(scroll.current?.querySelectorAll<HTMLElement>('[data-one-turn]')??[]).find(row=>row.dataset.oneTurn===id);
 function unseenAbove(ids:string[]){
   const top=scroll.current?.getBoundingClientRect().top;
   return top===undefined?[]:ids.filter(id=>{
     const row=findReturn(id);
     return row&&row.getBoundingClientRect().top<top-24;
   });
 }
 useEffect(()=>{
   const next=newlySettledTurns(watching.current,turns);
   watching.current=next.watching;
   if(!next.settled.length)return;
   // FollowLatest may still adjust the log height. Check visibility after
   // layout and leave the reader's position untouched until they choose.
   requestAnimationFrame(()=>requestAnimationFrame(()=>{
     if(!scroll.current)return;
     const ids=unseenAbove(next.settled);
     if(ids.length)setReturns(last=>[...new Set([...last,...ids])]);
   }));
 },[turns]);
 const jumpToReturn=()=>{
   const target=findReturn(returns[0]),log=scroll.current;
   if(target&&log){
     showStart();
     log.scrollTop+=target.getBoundingClientRect().top-log.getBoundingClientRect().top-12;
   }
   setReturns(returns.slice(1));
 };
 const {byInput,replaced,handoffs,reports}=indexConversationTurns(messages,turns);
 const lastRequest=messages.filter(m=>m.role==='user').at(-1);
 // Tie inline setup strictly to the same refused submission, even for repeated text.
 const prepare=lastRequest?.restoreOperationId&&lastRequest.status==='failed'&&!pending&&renderPreparation?
   messages.find(m=>m.role==='assistant'&&m.localPreparation===lastRequest.restoreOperationId&&(m.topicId??'')===(topicId??'')):undefined;
 const latestAssistantId=messages.filter(message=>message.role==='assistant').at(-1)?.id;
 const currentAction=(taskId:string,messageId:string)=>messageId===latestAssistantId||
   followUps?.some(item=>item.taskId===taskId&&item.reportMessageId===messageId&&item.disposition==='active');
 return <div className="coordinator-conversation" hidden={!visible}>
  <div ref={scroll} className="coordinator-messages" aria-label="与 ONE 的持续对话" role="log" aria-live="polite" onScroll={()=>{onScroll();if(returns.length){const remaining=unseenAbove(returns);if(remaining.length!==returns.length)setReturns(remaining);}}}>
   {hasEarlierHistory&&onLoadHistory?<button className="coordinator-history-button" type="button" disabled={loadingHistory} onClick={async()=>{const node=scroll.current;if(!node)return;const height=node.scrollHeight,top=node.scrollTop;await onLoadHistory();requestAnimationFrame(()=>{node.scrollTop=top+node.scrollHeight-height;});}}>{loadingHistory?'正在翻更早的记录…':'查看更早的聊天记录 ↑'}</button>:null}
   {conversationTimeline(messages,inlineEntries).map(row=>{if(row.kind==='inline')return <Fragment key={`inline:${row.entry.id}`}>{row.entry.content}</Fragment>;const message=row.message;
    if(message.kind==='topic')return <div key={message.id} className="one-topic-marker" role="separator" aria-label="新话题">
      <span>新话题</span><small>之前的聊天仍可回看</small>
    </div>;
    const linkedIds=messageTaskIds(message),hidden=replaced.get(message.id);
    const taskIds=linkedIds.filter(id=>!hidden?.has(id));
    const report=conversationTaskReport(message,typeof window!=='undefined'?window.location.href:undefined);
    const media=!!message.files?.length||!!message.imageUrl;
    const extra=message.sources?.length||message.attachmentWarning||message.knowledgeDiagnostics||message.featureName||
      message.finishReason==='length'||message.finishReason==='filtered'||message.status==='failed';
    // Handoff IDs are limited to acknowledgements by the server. Preserve
    // receipts with any extra information, including direct Notion links.
    if(message.role==='assistant'&&handoffs.has(message.id)&&!taskIds.length&&!media&&!extra)return null;
    const preserve=extra||taskIds.some(id=>!report?.items.some(item=>item.taskId===id))||
      (media&&report&&!allMediaDelivered(message,linkedIds,report.items,reports.get(message.id)));
    const reportItems=report?.items.filter(item=>preserve||item.notionUrl||!hidden?.has(item.taskId));
    if(reportItems?.length===0)return null;
    return <Fragment key={message.id}><article className={`coordinator-message ${message.role}${message.role==='assistant'?' markdown-body':''}${report?' coordinator-system-report':''}`} aria-label={report?'对话进展':message.role==='assistant'?'ONE 的回复':'你的消息'} data-message-kind={message.kind||'conversation'} data-task-return-anchor={message.role==='assistant'&&message.id===latestAssistantId?'':undefined}>
    {message.role==='assistant'?<span className="coordinator-one-avatar" aria-hidden="true"><OneMessageAvatar/></span>:null}
    {message.featureName?<span className="coordinator-feature-label">{message.featureName}</span>:null}{report?<><div className="coordinator-report-items">{reportItems?.map(item=>{const recovery=currentAction(item.taskId,message.id)?renderTaskRecovery?.(item.taskId,message.id):undefined;return <section className="coordinator-report-item" key={item.taskId}><header><h3>{item.title}</h3><span>{recovery?.label||item.status}</span></header>{recovery?.content||<p>{item.summary}</p>}<div className="coordinator-report-actions"><button type="button" className="coordinator-task-link" aria-label={`打开对话：${item.title}`} onClick={()=>onOpen(item.taskId)}>{item.status==='已完成'||item.status==='有新结果'?'查看成果':'打开对话'} <span aria-hidden="true">↗</span></button>{item.notionUrl?<a href={item.notionUrl} target="_blank" rel="noopener noreferrer">打开 Notion ↗</a>:null}</div></section>;})}</div><details className="coordinator-report-details"><summary>完整记录</summary><div className="coordinator-report-full-text"><MessageMarkdown privateImagesOnly codeTools taskLinkIds={linkedIds} suppressTaskLinks>{message.text}</MessageMarkdown></div>{renderAssistantActions?<div className="coordinator-answer-actions">{renderAssistantActions(message)}</div>:null}</details></>:message===prepare?<p>这次还没开始执行，原要求已保留。</p>:message.role==='assistant'?<MessageMarkdown receiptId={message.id} privateImagesOnly codeTools taskLinkIds={linkedIds}>{message.text}</MessageMarkdown>:<p className="coordinator-user-text">{message.text}</p>}
    {privateImageUrl(message.imageUrl)?<>{!hasInlineImage(message.text,message.imageUrl!)?<ImagePreview src={message.imageUrl!} alt="ONE 生成的图片"/>:null}<a className="coordinator-task-link" href={message.imageUrl} download>下载图片</a></>:null}
    <MessageAttachments files={message.files}/>
    {message.role==='assistant'?<MessageSources message={message}/>:null}
    {message.role==='assistant'&&message.finishReason==='length'?<div className="coordinator-completion-notice" role="status"><span>本次回答达到长度上限，尚未写完。</span>{message.id===latestAssistantId&&(message.topicId??'')===(topicId??'')&&onContinue?<button type="button" disabled={pending} onClick={()=>onContinue(message)}>继续生成</button>:null}</div>:message.role==='assistant'&&message.finishReason==='filtered'?<p className="coordinator-completion-notice" role="status">模型服务未完整返回这次回答，请调整问题后再试。</p>:null}
    {message===prepare&&lastRequest?<>{renderPreparation?.(message)}
     {onRestore?<button type="button" className="coordinator-task-link" onClick={()=>onRestore(lastRequest)}>把原要求放回输入框</button>:null}
     {!message.proposalSetup?<details className="coordinator-report-details"><summary>当时的提示</summary><p>{message.text}</p></details>:null}</>:null}
    {message.status==='failed'&&(!prepare||message!==lastRequest)&&onRestore?<button type="button" className="coordinator-task-link" disabled={pending} onClick={()=>onRestore(message)}>放回输入框</button>:null}
    {!report&&message.role==='assistant'&&renderTaskRecovery?taskIds.map(id=>{const recovery=currentAction(id,message.id)?renderTaskRecovery(id,message.id):undefined;return recovery?<section className="coordinator-report-item" aria-label="本轮恢复进展" key={`recovery:${id}`}><header><h3>{tasks.find(task=>task.id===id)?.title||'这次处理'}</h3><span>{recovery.label}</span></header>{recovery.content}</section>:null;}):null}
    {!report?taskIds.map(id=><button key={id} type="button" className="coordinator-task-link" aria-label={`打开对话：${tasks.find(task=>task.id===id)?.title || '打开对话'}`} onClick={()=>onOpen(id)}><Lightbulb size={13}/>{tasks.find(task=>task.id===id)?.title || '打开对话'} <span aria-hidden="true">↗</span></button>):null}
    {message.role==='assistant'&&!report&&renderAssistantActions?<div className="coordinator-answer-actions">{renderAssistantActions(message)}</div>:null}
   </article>
   {message.role==='user'?<ConversationTurns turns={byInput.get(message.id)}/>:null}
   </Fragment>;})}
   {pending||retainProgress?<div data-task-dispatch-anchor="" data-task-progress-anchor=""><ResponseProgress key={(progress||lastProgress.current)?.startedAt} {...(progress||lastProgress.current)} completed={!pending&&completed} onStop={onStop}/></div>:null}
  </div>
  {returns.length?<button className="coordinator-new-message" type="button" onClick={jumpToReturn}>↑ 上面有{returns.length>1?returns.length+' 条':''}新进展</button>:newMessages?<button className="coordinator-new-message"  type="button" onClick={showLatest}>有新消息 ↓</button>:null}
 </div>;
}
