import type {buildDirectory} from '../projectDirectory';
import {executionNeedsReview} from '../executionReview';
import {localWorkView,projectWorkNotice} from './localWork';

type Job=Parameters<typeof localWorkView>[0];
type Notice=Parameters<typeof projectWorkNotice>[0];
type Waiting=Parameters<typeof localWorkView>[1];
type Operation={operationId:string;name:string;status:string};
type Transfer={id:string;running:boolean;queued:number;state?:string;reconciling?:boolean;localPrepared?:boolean;updatedAt:string};
type Receipt={id:string;taskId:string;sourceId?:string;state:string;updatedAt?:string;outcome?:string;read?:boolean};
type Status={group:'action'|'working'|'done';label:string;settled?:boolean;executing?:boolean};
export type ActivityRow=Status&{id:string;title:string;project:string;source:'chat'|'skill';receiptId?:string};

type Input={
  scope:{workspaceId:string;userId:string};index:ReturnType<typeof buildDirectory>;
  tasks:Job[];notices:Notice[];visible:string;waiting?:Waiting;unavailable?:boolean;
  transfers?:Transfer[];receipts?:Receipt[];features?:Operation[];openFeature?:string;
};
const action=(label:string,settled=false):Status=>({group:'action',label,settled});
const working=(label:string):Status=>({group:'working',label});
const executing=(label:string):Status=>({...working(label),executing:true});
const done=(label:string):Status=>({group:'done',label,settled:true});

// Only NEW coordinator receipts enter the temporary list. Existing receipts
// are still accessible in their own conversation after signing back in.
export function freshReceipts(previous:Receipt[]|undefined,current:Receipt[],seen:ReadonlySet<string>,visible:string){
  const old=new Set((previous??current).map(r=>r.id));
  return new Set(current.filter(r=>!r.read && r.taskId!==visible && (!old.has(r.id)||seen.has(r.id))).map(r=>r.id));
}

function jobStatus(task:Job, input:Input):Status|undefined{
  const live=['running','queued','selecting_target'].includes(task.status);
  if(input.unavailable&&(live||task.resultDeliveryPending||task.requiresExecutionCheck))return action('连接中断，请核对进度');
  if(task.requiresExecutionCheck)return action('请核对上次的文件改动');
  if(task.resultDeliveryPending)return working(task.status==='cancelled'?'正在确认是否已停止':'正在等电脑发回结果');
  if(task.status==='queued')return working('等待电脑开始');
  if(task.status==='selecting_target')return localWorkView(task).reveal? action('请在电脑上选择文件夹'):working('正在检查文件夹');
  if(task.status==='running'){
    if(!localWorkView(task).reveal)return working('正在连接电脑');
    return executing('正在处理项目文件');
  }
  if(task.status==='completed'&&task.id===input.waiting?.id&&(task.reportRound??0)===input.waiting.round)
    return action('需要你补充信息');
  const n=input.notices.find(n=>n.taskId===task.id&&n.conversationId===task.conversationId);
  if(!n)return;
  const label=projectWorkNotice(n,[task],input.scope,input.visible,input.index.chats.get(task.conversationId),input.waiting);
  if(!label)return;
  if(task.status==='failed'||executionNeedsReview(task)||task.proposal&&!task.proposal.checkedAt)return action(label,true);
  return done(label);
}

function transferStatus(t:Transfer):Status|undefined{
  if(t.reconciling||t.state==='reconciling')return working('正在核对结果');
  if(t.localPrepared||t.state==='prepared_local')return action('请确认是否开始工作');
  if(t.running)return executing('正在处理');
  if(t.queued)return working('等待开始');
}

/** The directory resolves names and links, never free text from a status
 * event. Keep just the current round per conversation, including follow-ups. */
export function workActivity(input:Input):ActivityRow[]{
  const rows=new Map<string,ActivityRow>(),jobs=new Map<string,Job>();
  const put=(id:string,status:Status|undefined,receiptId?:string)=>{
    if(!status||id===input.visible)return;
    const chat=input.index.chats.get(id);
    if(!chat||chat.archived||chat.coordinatorMain||chat.pastTopic)return;
    const project=chat.folderId?input.index.projects.get(chat.folderId):undefined;
    if(chat.folderId&&!project)return;
    rows.set(id,{id,source:'chat',title:chat.title||'未命名对话',project:project?.name||'',...status,receiptId});
  };
  for(const t of input.tasks){
    if(t.workspaceId!==input.scope.workspaceId||t.userId!==input.scope.userId)continue;
    const earlier=jobs.get(t.conversationId);
    if(!earlier||t.updatedAt>earlier.updatedAt||t.updatedAt===earlier.updatedAt&&(t.reportRound??0)>(earlier.reportRound??0))jobs.set(t.conversationId,t);
  }
  for(const t of jobs.values())put(t.conversationId,jobStatus(t,input));
  for(const transfer of input.transfers??[]){
    const found=rows.get(transfer.id);
    if(found&&!found.settled)continue;
    const job=jobs.get(transfer.id);
    // A cached coordinator snapshot may still include the local run just read.
    if(job&&transfer.updatedAt<=job.updatedAt)continue;
    put(transfer.id,transferStatus(transfer));
  }
  for(const r of input.receipts??[]){
    if(r.read||rows.has(r.taskId))continue;
    const job=jobs.get(r.taskId);
    if(job&&(r.sourceId===job.id||!r.updatedAt||r.updatedAt<=job.updatedAt))continue;
    const label=r.outcome||r.state;
    put(r.taskId,label==='needs_input'?action('需要你补充信息',true):
      ['completed','returned','success'].includes(label)?done('查看结果'):
      label==='cancelled'?done('已停止，查看进度'):action('查看进度和下一步',true),r.id);
  }
  const features=new Map<string,ActivityRow>();
  for(const f of input.features??[]){
    if(f.operationId===input.openFeature||features.has(f.operationId))continue;
    const status=f.status==='pending'?executing('正在处理'):f.status==='completed'?done('查看结果'):
      action(f.status==='interrupted'?'已中断，查看进度':'没做完，查看原因',true);
    features.set(f.operationId,{id:f.operationId,source:'skill',title:f.name,project:'Skills',...status});
  }
  return [...rows.values(),...features.values()];
}

// A running project can be represented in both panels. Prefer its conversation
// in Activity, unless its progress is already visible. Never animate a queue.
export function runningEntry(rows:ActivityRow[],localConversation:string|undefined,
  panels:{activityOpen:boolean;localOpen:boolean}){
  const live=rows.filter(row=>row.executing);
  const isLocal=(row:ActivityRow)=>row.source==='chat'&&row.id===localConversation;
  if(!panels.activityOpen&&live.some(row=>!panels.localOpen||!isLocal(row)))return 'activity';
  if(!panels.localOpen&&localConversation&&!live.some(isLocal))return 'local';
}

// A history view can report an old completed Skill. Only a monitored run
// updates the bubble, and reading its result retires it automatically.
export function updateActivityRun<T extends Operation>(old:T[],run:T,viewed?:string):T[]{
  const prior=old.find(r=>r.operationId===run.operationId);
  if(run.status!=='pending'&&!prior||run.status==='pending'&&prior&&prior.status!=='pending')return old;
  if(run.status!=='pending'&&viewed===run.operationId)return old.filter(r=>r.operationId!==run.operationId);
  if(prior?.status===run.status&&prior.name===run.name)return old;
  return [run,...old.filter(r=>r.operationId!==run.operationId)];
}
