import {useState,type ReactNode} from 'react';
import {ChevronRight,Square} from 'lucide-react';
import {runPhase} from './conversationRuns';
import {WorkflowSteps} from './TaskWorkflowProgress';
import {taskWorkflowView,type TaskWorkflowView} from './taskWorkflowView';
import type {timeoutReceipt} from './taskMessagePresentation';

/** One execution associated with a specific user message. The caller provides
 * public phase/tool labels, never raw model output or invocation arguments. */
export type ConversationTurn = {
  id:string;
  inputMessageId:string;
  taskId?:string;
  reportMessageId?:string;
  previousReportMessageIds?:string[];
  handoffMessageId?:string;
  timeoutReceipt?:ReturnType<typeof timeoutReceipt>;
  title?:string;
  state:string;
  workflow?:TaskWorkflowView;
  phase?:string;
  progress?:{completed:string[];pending:string[]};
  retryProgress?:{attempt:number;maxRetries:number;nextRetryAt:string};
  tools?:string[];
  delivered?:boolean;
  deliveredFileIds?:string[];
  deliveredImageUrl?:string;
  result?:ReactNode;
  actions?:ReactNode;
  execution?:ReactNode;
  onStop?:()=>Promise<void>;
};

/** A report can contain multiple independent replies. Only replace a branch
 * when its original request can actually be rendered on this page. */
export function indexConversationTurns(messages:{id?:string;role:string;kind?:string}[],turns:ConversationTurn[]){
  const inputs=new Set(messages.filter(m=>m.role==='user'&&m.kind!=='topic').map(m=>m.id));
  const handoffs=new Set<string>(),reports=new Map<string,ConversationTurn[]>();
  const timeouts=new Map<string,NonNullable<ConversationTurn['timeoutReceipt']>>();
  const byInput=new Map<string,ConversationTurn[]>(),replaced=new Map<string,Set<string>>();
  for(const turn of turns){
    if(!turn.inputMessageId||!inputs.has(turn.inputMessageId))continue;
    const group=byInput.get(turn.inputMessageId)??[];
    group.push(turn);
    byInput.set(turn.inputMessageId,group);
    if(turn.state==='failed'&&turn.actions&&turn.timeoutReceipt)timeouts.set(turn.timeoutReceipt.id,turn.timeoutReceipt);
    if(!turn.taskId)continue;
    if(turn.handoffMessageId)handoffs.add(turn.handoffMessageId);
    if(turn.reportMessageId&&turn.delivered&&turn.result){
      const current=reports.get(turn.reportMessageId)??[];
      current.push(turn);
      reports.set(turn.reportMessageId,current);
    }
    for(const messageId of [turn.reportMessageId,turn.handoffMessageId,...(turn.previousReportMessageIds??[])]){
      if(!messageId)continue;
      const branches=replaced.get(messageId)??new Set<string>();
      branches.add(turn.taskId);
      replaced.set(messageId,branches);
    }
  }
  return {byInput,replaced,handoffs,reports,timeouts};
}

type View=ReturnType<typeof taskWorkflowView>;
function turnStatus(turn:ConversationTurn,view:View,total:number){
  switch(turn.state){
    case 'cancelled':case 'stopped':return '已停止';
    case 'interrupted':return '处理已中断';
    case 'failed':return '这次没做完';
    case 'needs_input':return '等你补充';
    case 'selecting_target':return '等你选择文件夹';
    case 'prepared':case 'prepared_local':return '等你确认';
    case 'paused':return '已暂停';
    case 'partial':return '已有部分结果';
    case 'reconciling':return '正在核对结果';
  }
  if(view?.current)return view.current;
  if(turn.state==='completed'){
    if(!turn.delivered||(!view&&turn.progress?.pending.length))return '结果待核对';
    return total?`已完成 ${view?.completed??total} 步`:'已完成';
  }
  if(turn.state==='queued')return '等待开始';
  if(turn.phase?.trim())return turn.phase.trim();
  return turn.state==='running'?'正在思考':'状态待确认';
}

function TurnRow({turn,branch}:{turn:ConversationTurn;branch?:string}){
  const [stopping,setStopping]=useState(false),[stopFailed,setStopFailed]=useState(false);
  const view=taskWorkflowView(turn.workflow);
  const done=turn.progress?.completed??[],pending=turn.progress?.pending??[];
  const total=view?.total??(done.length+pending.length);
  const tools=[...new Set((turn.tools??[]).map(name=>name.trim()).filter(Boolean))];
  const canStop=!!turn.onStop&&(turn.state==='queued'||turn.state==='running');
  const active=turn.state==='running'||turn.state==='queued'||turn.state==='reconciling';
  const retry=(turn.state==='running'||turn.state==='queued')?turn.retryProgress:undefined;
  const status=canStop&&stopping?'正在停止':retry?'正在自动恢复':turnStatus(turn,view,total);
  const stop=async()=>{
    if(!canStop||stopping)return;
    setStopping(true);setStopFailed(false);
    try{await turn.onStop!();}
    catch{setStopFailed(true);setStopping(false);}
  };
  const summary=<span className="one-turn-summary" role="status">
    {branch?<strong>{branch}</strong>:null}
    <span>{status}</span>
    {tools.length?<span className="one-turn-tools">{tools.join('、')}</span>:null}
  </span>;
  // A plain verified answer is its own confirmation. Avoid adding a separate
  // 'done' line to every ordinary exchange.
  const plain=turn.state==='completed'&&turn.delivered&&!branch&&!tools.length&&!total;
  if(plain&&!turn.result&&!turn.actions&&!turn.execution)return null;
  return <div className="one-turn" data-one-turn={turn.id}>
    {/* A native execution has its own disclosure and stop control. */}
    {!plain&&(!turn.execution||!!branch||!!total||!!retry||canStop||tools.some(t=>t!=='Codex'))?<div className="one-turn-head"  data-active={active||undefined}>
      {total||tools.length||retry?<details className="one-turn-progress">
        <summary><ChevronRight size={14} aria-hidden="true"/>{summary}</summary>
        <div className="one-turn-body">
          {retry?<p>{runPhase(retry)}</p>:null}
          {tools.length?<p>使用的工具 · {tools.join('、')}</p>:null}
          {view?<WorkflowSteps view={view} workflow={turn.workflow}/>:total?<ol>
            {done.map((text,index)=><li key={index}>{text} <span>已完成</span></li>)}
            {pending.map((text,index)=><li key={`pending:${index}`}>{text} <span>待处理</span></li>)}
          </ol>:null}
        </div>
      </details>:summary}
      {canStop?<button type="button" className="one-turn-stop" aria-label={branch?`停止处理${branch}`:'停止本次处理'} disabled={stopping} onClick={stop}><Square size={10} aria-hidden="true"/>停止</button>:null}
    </div>:null}
    {canStop&&stopFailed?<p role="alert">还没确认是否已停止，请检查连接后重试。</p>:null}
    {turn.result}
    {turn.actions}
    {turn.execution}
  </div>;
}

export function ConversationTurns({turns}:{turns?:ConversationTurn[]}){
  return turns?.map((turn,index)=><TurnRow key={turn.id} turn={turn} branch={turns.length>1?turn.title?.trim()||`第 ${index+1} 项`:undefined}/>)??null;
}
