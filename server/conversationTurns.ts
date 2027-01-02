import {parseCoordinatorFailure, type CoordinatorFailure} from '../src/coordinatorRecovery.js';
import type {TaskRecovery} from '../src/taskRecovery.js';
import type {ChatOperation} from './chatOperations.js';
import type {WorkRun} from './coordinatorTypes.js';
import {selectedNotionVerification} from './notionVerificationSelection.js';
import {notionVerificationActive} from './taskActivity.js';
import {conversationResultMessage,localConversationDelivery} from './taskResultInbox.js';
import {completedSteps,stepProgress} from './taskSteps.js';
import type {Conversation,Database,Message} from './types.js';
import {availableWorkflowResults,type publicWorkflowProgress} from './workflowPresentation.js';
import {wordCandidate} from './wordReply.js';

type Scope = Pick<Conversation,'workspaceId'|'userId'>;
const own=(item:Scope,s:Scope)=>item.workspaceId===s.workspaceId&&item.userId===s.userId;
type Workflow=ReturnType<typeof publicWorkflowProgress>;

/** One receipt per child run. Never substitute the latest reply. */
export type ConversationRunTurn = {
  taskId:string; originMessageId:string; topicId:string; jobId:string; inputMessageId:string;
  operationId:string; title:string; state:WorkRun['state']; updatedAt:string; canStop:boolean;
  resultMessageId?:string; reportMessageId?:string; handoffMessageId?:string;
  resultMessage?:Message; canExportWord?:boolean; skillNames?:string[]; toolNames?:string[];
  previousReportMessageIds?:string[];
  availableResults?:ReturnType<typeof availableWorkflowResults>;
  resultOutcome?:WorkRun['resultOutcome']; progress?:ReturnType<typeof stepProgress>;
  workflow?:Workflow; failure?:CoordinatorFailure; error?:string; userReport?:string;
  notionReceipt?:import('../src/taskRecovery.js').NotionReceiptView;
  recovery?:TaskRecovery; local?:true; hasAvailableResults?:true; retryProgress?:WorkRun['retryProgress'];
};

export function delegatedOrigin(db:Database,s:Scope,input:Pick<WorkRun,'originConversationId'|'originMessageId'>){
  if(!input.originConversationId||!input.originMessageId)return;
  const main=db.conversations.find(c=>own(c,s)&&c.coordinatorMain&&!c.archived&&c.id===input.originConversationId);
  const user=main?.messages.find(m=>m.id===input.originMessageId&&m.role==='user'&&!m.kind);
  if(main&&user)return {conversationId:main.id,messageId:input.originMessageId,topicId:user.topicId??''};
}

export const localWork=(run:WorkRun|undefined)=>Boolean(run&&(run.executionMode==='local'||run.localExecution||run.state==='prepared'||run.expectedOutput==='local_file'||run.failureCode==='task_local_not_started'));

const reviewedTools=new Map(Object.entries({
  web_search:'联网搜索',knowledge_search:'知识库检索',read_notion_document:'读取 Notion',save_notion_draft:'保存到 Notion',
  docx:'生成 Word',rows:'读取表格',xlsx:'生成 Excel',oneHtml:'制作网页',oneFlowchart:'绘制流程图',
  oneSlides:'制作演示文稿',oneWorkbook:'制作表格',oneDocument:'制作文档',
}));

/** Names come from reviewed tools, never a prompt or configured capability.
 * A recovered result from a different operation does not imply a fresh call. */
export function completedToolNames(op:ChatOperation,workflow:Workflow){
  const run=op.workRun!,names=new Set<string>();
  for(const cp of completedSteps(run.steps??[])){
    if(cp.scopeId!==op.id||cp.operation&&cp.operation.execution!=='succeeded')continue;
    if(!['worker','spreadsheet','word'].includes(cp.namespace)&&!cp.namespace.startsWith('feature:'))continue;
    const name=reviewedTools.get(cp.tool.replace(/^skill_\d+_/,''));
    if(name)names.add(name);
  }
  workflow?.steps.forEach((step,index)=>{
    if(step.execution!=='succeeded'||step.state!=='completed')return;
    const spec=run.workflow?.spec.steps[index],tool=spec?.kind==='tool'?spec.tool:spec?.kind==='notion'?'save_notion_draft':undefined;
    const label=tool&&reviewedTools.get(tool);
    if(label)names.add(label);
  });
  return names.size?[...names]:undefined;
}

/** A paid retry has a new job/input pair. Its material still belongs to that
 * task's last input, while the UI follows the original main-chat message.
 * Resolve only exact, unbroken retry links in creation order. A later
 * independent submission, even with the same text, always starts a new root. */
export function conversationRunRoots(db:Database,s:Scope,taskIds:ReadonlySet<string>){
  const roots=new Map<string,ChatOperation>(),previous=new Map<string,ChatOperation>();
  const users=new Map(db.conversations.filter(c=>taskIds.has(c.id)&&own(c,s)&&!c.coordinatorMain&&!c.archived)
    .map(c=>[c.id,new Set(c.messages.filter(m=>m.id&&m.role==='user'&&!m.kind).map(m=>m.id))]));
  for(const op of db.chatOperations??[]){
    const run=op.workRun,id=op.conversationId;
    if(!id||!run||!own(op,s)||!users.has(id))continue;
    const last=previous.get(id),source=last?.workRun;
    previous.set(id,op);
    if(!users.get(id)!.has(run.inputMessageId))continue;
    if(!run.retryOfOperationId){roots.set(op.id,op);continue;}
    if(!last||!source||run.retryOfOperationId!==last.operationId)continue;
    const exact=run.originConversationId===id&&run.originMessageId===source.inputMessageId;
    const image=run.kind==='image'&&source.kind==='image'&&run.inputMessageId===source.inputMessageId&&
      run.originConversationId===source.originConversationId&&run.originMessageId===source.originMessageId;
    const root=roots.get(last.id);
    if((exact||image)&&root)roots.set(op.id,root);
  }
  return roots;
}

export function canStopConversationJob(task:Conversation,operation:ChatOperation){
  const run=operation.workRun;
  return Boolean(run&&own(operation,task)&&task.id===operation.conversationId&&!task.coordinatorMain&&!task.archived
    &&operation.status==='pending'&&!operation.executionCancelled&&['queued','running'].includes(run.state)
    &&!localWork(run)&&!notionVerificationActive(run)&&!selectedNotionVerification(operation)
    &&run.inputMessageId&&task.messages.some(m=>m.id===run.inputMessageId&&m.role==='user'));
}

/** A short continuation can only refer to an immediately preceding, unique
 * delivery. A newer direct submission or a late briefing from another
 * conversation makes the reference ambiguous. Never select "most recent". */
export function adjacentMainRun(db:Database,s:Scope,main:Conversation){
  if(!own(main,s)||main.archived||!main.coordinatorMain)return;
  let index=main.messages.length-1;
  while(index>=0){
    const m=main.messages[index];
    if(m.role==='user'&&!m.kind&&(m.topicId??'')===(main.topicId??''))break;
    index--;
  }
  const origin=main.messages[index]?.id;
  if(!origin)return;
  const all=(db.chatOperations??[]).filter(o=>own(o,s)&&o.workRun&&o.conversationId);
  const sources=all.filter(o=>o.workRun!.originConversationId===main.id&&o.workRun!.originMessageId===origin&&!o.workRun!.retryOfOperationId);
  if(!sources.length)return;
  if(sources.length!==1)return 'ambiguous';
  const source=sources[0],task=db.conversations.find(c=>own(c,s)&&!c.archived&&!c.coordinatorMain&&c.id===source.conversationId);
  if(!task||(task.topicId??'')!==(main.topicId??''))return 'ambiguous';
  const latest=all.filter(o=>o.conversationId===task.id).at(-1)!;
  const root=conversationRunRoots(db,s,new Set([task.id])).get(latest.id);
  if(root!==source||task.messages.filter(m=>m.role==='user').at(-1)?.id!==latest.workRun!.inputMessageId)return 'ambiguous';
  const after=new Set(main.messages.slice(index+1).filter(m=>m.role==='assistant'&&(m.topicId??'')===(main.topicId??'')).map(m=>m.id));
  if(db.chatOperations?.some(o=>own(o,s)&&o.conversationId===main.id&&o.requestId==='result_notice'&&
    o.assistantMessageId&&after.has(o.assistantMessageId)&&o.dispatchedTaskId!==task.id))return 'ambiguous';
  return {task,operation:latest};
}

// Suppress only unmistakable acknowledgements. Any explanation, extra answer,
// question, file, or mixed receipt must remain visible as originally delivered.
function acknowledgement(message:Message){
  if(message.imageUrl||message.attachments?.length||message.sources?.length||message.attachmentWarning)return false;
  return /^(?:(?:好的|收到|好)[，。！]?\s*)?(?:我|这(?:一|两|三|四)?(?:项|件事)|[一二两三四1-4](?:项|件事|份材料)|任务|图片任务)?(?:已经|已)(?:分派|安排|启动|排队|开工|开始处理|接到)(?:好)?(?:了)?(?:[，。]\s*结果会留在(?:任务区|侧栏|这里))?[。！!]?$/.test(message.content.trim());
}

/** Project every run whose *user message* belongs to this page. The page may
 * straddle a topic switch. Never infer a match from recency, titles, or text. */
export function conversationRunTurns(db:Database,s:Scope,main:Conversation|undefined,page:Message[],views:{
  workflow:(op:ChatOperation)=>Workflow;
  notion?:(op:ChatOperation)=>ConversationRunTurn['notionReceipt'];
  recovery:(c:Conversation,jobs:ChatOperation[])=>TaskRecovery;
}):ConversationRunTurn[]{
  if(!main?.coordinatorMain||!own(main,s)||main.archived)return [];
  const visible=new Set(page.filter(m=>m.role==='user'&&!m.kind&&m.id).map(m=>m.id));
  if(!visible.size)return [];
  const messages=new Map(main.messages.filter(m=>m.id).map(m=>[m.id!,m]));
  const tasks=new Map(db.conversations.filter(c=>own(c,s)&&!c.archived&&!c.coordinatorMain).map(c=>[c.id,c]));
  const jobs=new Map<string,ChatOperation[]>(),parents=new Map<string,ChatOperation>(),notices=new Map<string,ChatOperation[]>();
  for(const op of db.chatOperations??[]){
    if(!own(op,s)||!op.conversationId)continue;
    if(op.workRun&&tasks.has(op.conversationId)){
      const group=jobs.get(op.conversationId)??[];group.push(op);jobs.set(op.conversationId,group);
    }else if(!op.workRun&&op.conversationId===main.id&&op.status==='completed'&&op.assistantMessageId){
      if(op.requestId.startsWith('coord_'))parents.set(op.operationId,op);
      if(op.requestId==='result_notice'){
        const group=notices.get(op.assistantMessageId)??[];group.push(op);notices.set(op.assistantMessageId,group);
      }
    }
  }
  const candidates=new Set([...jobs].filter(([,group])=>group.some(op=>op.workRun!.originConversationId===main.id&&visible.has(op.workRun!.originMessageId))).map(([id])=>id));
  const roots=conversationRunRoots(db,s,candidates);
  const turns:ConversationRunTurn[]=[],handed=new Map<string,ConversationRunTurn[]>(),reported=new Map<string,{turn:ConversationRunTurn;mid:string;current:boolean}>();
  for(const [taskId,group] of jobs){
    const task=tasks.get(taskId)!;
    const attempts=new Map<ChatOperation,ChatOperation[]>();
    for(const op of group){
      const root=roots.get(op.id);
      if(!root)continue;
      const chain=attempts.get(root)??[];chain.push(op);attempts.set(root,chain);
    }
    for(const [root,chain] of attempts){
      const op=chain.at(-1)!,run=op.workRun!,source=root.workRun!,originMessageId=source.originMessageId;
      if(!originMessageId||source.originConversationId!==main.id||!visible.has(originMessageId))continue;
      const origin=messages.get(originMessageId);
      if(!origin||origin.role!=='user'||origin.kind||(origin.topicId??'')!==(task.topicId??''))continue;
      if(!run.inputMessageId||!task.messages.some(m=>m.id===run.inputMessageId&&m.role==='user'))continue;
      const native=run.state==='prepared'?localConversationDelivery(db,s,task,run.inputMessageId):undefined;
      const resultMessage=native?.message??conversationResultMessage(db,s,task,op),resultMessageId=resultMessage?.id;
      const workflow=views.workflow(op),canStop=canStopConversationJob(task,op);
      // The owner's workflow view has already stripped resultAvailable after
      // revocation. Do not consult the underlying checkpoints in that case.
      const availableResults=!resultMessageId&&workflow?.steps.some(step=>step.resultAvailable)
        ?availableWorkflowResults(run,{...s,operationId:op.id}):undefined;
      const turn:ConversationRunTurn={
        taskId,originMessageId,topicId:origin.topicId??'',jobId:op.id,inputMessageId:run.inputMessageId,
        operationId:op.operationId,title:task.title,state:run.state,updatedAt:op.updatedAt,canStop,
        resultMessageId,resultMessage,canExportWord:resultMessageId&&wordCandidate(task,op)?true:undefined,
        skillNames:run.skills?.map(skill=>skill.values.name),toolNames:completedToolNames(op,workflow),availableResults,
        resultOutcome:run.resultOutcome,progress:run.steps?stepProgress(run.steps):undefined,
        workflow,failure:parseCoordinatorFailure(op.failure),error:run.error,userReport:run.userReport,
        recovery:!native?.historical&&group.at(-1)===op?views.recovery(task,group):undefined,
        local:localWork(run)?true:undefined,retryProgress:canStop?run.retryProgress:undefined,
        hasAvailableResults:availableResults?.length?true:undefined,
      };
      if(native){
        turn.state=native.state==='completed'||native.state==='failed'||native.state==='cancelled'?native.state:turn.state;
        if(native.receipt.outcome==='needs_input')turn.resultOutcome='needs_input';
        turn.toolNames=[...new Set([...(turn.toolNames??[]),native.tool])];
        if(native.reportId)reported.set('notice_'+native.receipt.id,{turn,mid:native.reportId,current:true});
      }
      if(run.notionReceipt)turn.notionReceipt=views.notion?.(op);
      turns.push(turn);
      if(source.parentOperationId){
        const siblings=handed.get(source.parentOperationId)??[];siblings.push(turn);handed.set(source.parentOperationId,siblings);
      }
      for(const attempt of chain){
        const prior=attempt.workRun!;
        if(!prior.reportMessageId)continue;
        const receipt=prior.reportRevision?attempt.id+'_r'+prior.reportRevision:attempt.id;
        reported.set('notice_'+receipt,{turn,mid:prior.reportMessageId,current:attempt===op});
      }
    }
  }
  for(const [parentId,siblings] of handed){
    const parent=parents.get(parentId),mid=parent?.assistantMessageId;
    if(!parent||!mid||parent.failure||notices.has(mid))continue;
    const message=messages.get(mid),ids=new Set(parent.dispatchedTaskIds);
    if(parent.dispatchedTaskId)ids.add(parent.dispatchedTaskId);
    if(message?.role!=='assistant'||message.kind||!acknowledgement(message)||!ids.size
      ||siblings.some(t=>t.originMessageId!==siblings[0].originMessageId||t.topicId!==(message.topicId??'')||!ids.has(t.taskId))
      ||[...ids].some(id=>!siblings.some(t=>t.taskId===id)))continue;
    for(const t of siblings)t.handoffMessageId=mid;
  }
  for(const [mid,markers] of notices){
    const message=messages.get(mid);
    if(message?.role!=='assistant'||message.kind||!mid.startsWith('report_'))continue;
    const matches=markers.map(marker=>reported.get(marker.id));
    if(matches.every((match,i)=>match?.mid===mid&&match.turn.taskId===markers[i].dispatchedTaskId&&match.turn.topicId===(message.topicId??''))){
      for(const match of matches){
        if(match!.current)match!.turn.reportMessageId=mid;
        else (match!.turn.previousReportMessageIds??=[]).push(mid);
      }
    }
  }
  return turns;
}
