import {createHash} from 'node:crypto';
import type {Database,ExecutionTask} from './types.js';
import type {Store} from './db.js';
import type {OneKeyPresence} from './oneKeyPresence.js';
import type {ConnectorService} from './connectorService.js';
import type {KnowledgeService} from './knowledge/knowledgeService.js';
import type {LocalDeviceReadiness} from '../src/localDeviceReadiness.js';
import {asksForDiscussion} from '../src/projectExecution.js';
import {notionDestinationRequested} from './executionIntent.js';
import {companyWorkspace} from './enterprisePolicy.js';
import type {LocalDeviceReadinessScope} from './localDeviceReadiness.js';
import {ExecutionContinuationError,prepareExecutionContinuation} from './executionEligibility.js';
import {executionRoundAnchor,validExecutionFolder} from './executionContinuation.js';
import {appendExecutionEvent,executionDeliveryPending,executionTerminal,ExecutionRoundChangedError,localExecutionBlocker,
  saveExecutionFollowUp,saveExecutionInput,saveExecutionReceipt,type ExecutionDeviceScope} from './executionService.js';
import {CoordinatorLocalError} from './coordinatorLocalPolicy.js';
import {availablePowerMicros} from './powerBilling.js';
import {executionProjectKey} from './projectFolder.js';
import {operationRecordId} from './chatOperations.js';
import {newProposal,proposalRequirements} from './localProposal.js';
import {prepareProposalContinuation,proposalDispatch,type LocalProposalDispatch} from './localProposalHandoff.js';
import {prepareProjectCodexMaterials} from './projectCodexMaterials.js';
import {prepareProjectKnowledge,ProjectKnowledgeError} from './projectKnowledge.js';
import {publicAttachmentSummary,selectConversationAttachments} from './conversationAttachments.js';
import {uid} from './security.js';

type Dependencies={
  store:Store;
  presence:Pick<OneKeyPresence,'readinessConnectionToken'|'readinessBusy'|'supportsProjectCodex'|'supportsCodex'|'supportsLocalAgent'|'readinessMetadata'>;
  connector:Pick<ConnectorService,'selectExecution'|'dispatch'>;
  knowledge:Pick<KnowledgeService,'recallWithDiagnostics'>;
  uploadDir:string;
  gatewayReady:(db:Database)=>boolean;
  inspect:(scope:LocalDeviceReadinessScope)=>Promise<LocalDeviceReadiness>;
  verify:()=>Promise<void>;
  assertActive:(operationId:string)=>void;
};
type Input={
  operationId:string;
  conversationId:string;
  expectedProjectId:string;
  expectedExecutionId:string|null;
  expectedRound:number;
  content:string;
  attachmentIds?:string[];
  referenceMessageId?:string;
};
type Scope=ExecutionDeviceScope&{conversationId:string;projectId:string;operationId:string};
const owns=(item:Pick<ExecutionDeviceScope,'workspaceId'|'userId'>,scope:ExecutionDeviceScope)=>
  item.workspaceId===scope.workspaceId&&item.userId===scope.userId;

export class ProjectCodexError extends Error {
  constructor(readonly code:string,message:string,readonly status=409,readonly uncertain=false){super(message);}
}
const unavailable=()=>new ProjectCodexError('PROJECT_CODEX_UNAVAILABLE','这台电脑暂时无法通过 ONE 使用 Codex，本次未发送。请到「设置 → 这台电脑」检查连接，并确认启动器已更新，也可以切换到「聊天形态」。',428);
const uncertain=()=>new ProjectCodexError('PROJECT_CODEX_UNCONFIRMED','还未确认这次提交的状态，请先刷新原对话核对，暂时不要重复发送。',409,true);
const roundChanged=()=>new ExecutionRoundChangedError('continue');
function parseInput(value:unknown):Input {
  const input=value as Input;
  const id=(s:unknown):s is string=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,150}$/.test(s);
  if(!input||!id(input.conversationId)||!id(input.expectedProjectId)||!id(input.operationId)||input.operationId.length<16||input.operationId.length>100||
    input.expectedExecutionId!==null&&!id(input.expectedExecutionId)||!Number.isSafeInteger(input.expectedRound)||input.expectedRound<0||
    typeof input.content!=='string'||!input.content.trim()||input.content.includes('\0')||
    input.attachmentIds!==undefined&&(!Array.isArray(input.attachmentIds)||input.attachmentIds.length>5||!input.attachmentIds.every(id))||
    input.referenceMessageId!==undefined&&!id(input.referenceMessageId))
    throw new ProjectCodexError('PROJECT_CODEX_INVALID','请重新打开项目，确认输入内容和所选资料。',400);
  const {operationId,conversationId,expectedProjectId,expectedExecutionId,expectedRound,content,attachmentIds,referenceMessageId}=input;
  return {operationId,conversationId,expectedProjectId,expectedExecutionId,expectedRound,content:content.trim(),attachmentIds:attachmentIds?.slice(),referenceMessageId};
}

function project(db:Database,scope:Scope) {
  const chat=db.conversations.find(c=>owns(c,scope)&&c.id===scope.conversationId);
  if(!chat||chat.archived||chat.coordinatorMain||!chat.projectChat||chat.agentId||!executionProjectKey(db,scope))
    throw new ExecutionContinuationError('project');
  return chat;
}
function executions(db:Database,scope:ExecutionDeviceScope,conversationId:string){
  return db.executionTasks.filter(t=>owns(t,scope)&&t.conversationId===conversationId).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}

/** Old links still address an individual receipt. They must not fork an
 * existing project thread, even when a new turn races an old client. */
export function guardProjectStart(db:Database,scope:ExecutionDeviceScope,conversationId:string){
  if(db.conversations.some(c=>owns(c,scope)&&c.id===conversationId&&c.projectChat&&c.folderId)
    &&executions(db,scope,conversationId).some(t=>t.provider==='codex'))throw roundChanged();
}
function priorExecution(db:Database,scope:Scope,input:Input){
  const rows=executions(db,scope,scope.conversationId);
  const last=rows[0];
  if((last?.id??null)!==input.expectedExecutionId||(last?.reportRound??0)!==input.expectedRound)throw roundChanged();
  if(rows.some(t=>t.executionSafetyHold))throw new ExecutionContinuationError('check');
  if(rows.some(executionDeliveryPending))throw new ExecutionContinuationError('pending');
  if(rows.some(t=>!executionTerminal(t.status)))throw new ExecutionContinuationError('active');
  if(db.chatOperations?.some(o=>owns(o,scope)&&o.conversationId===scope.conversationId&&o.status==='pending'))throw new ExecutionContinuationError('busy');
  // Never resume an earlier tool in place of a different, more recent one.
  const previous=rows.find(t=>t.provider==='codex');
  if(previous&&previous!==last)throw new ExecutionContinuationError('thread');
  if(input.content.length>(previous?12000:8000))throw new ProjectCodexError('MESSAGE_TOO_LONG',previous?
    '继续执行一次最多输入 12,000 字符，请分段补充。':'首次执行一次最多输入 8,000 字符，请分段发送。',400);
  return previous;
}

/** A lost HTTP response never requires resubmitting the actual operation.
 * Return only the current state of this owner's original task and the
 * specific round accepted for the requested submission. */
export function projectCodexSubmission(db:Database,scope:Scope){
  const op=db.chatOperations?.find(o=>owns(o,scope)&&o.operationId===scope.operationId);
  if(!op?.projectCodex||op.status!=='completed'||op.conversationId!==scope.conversationId)return;
  try{project(db,scope);}catch{return;}
  const task=db.executionTasks.find(t=>owns(t,scope)&&t.id===op.projectCodex?.taskId&&t.conversationId===scope.conversationId&&
    t.projectId===scope.projectId&&t.deviceId===scope.deviceId&&t.installationId===scope.installationId&&t.provider==='codex');
  if(task&&(task.reportRound??0)>=op.projectCodex.round)return {task,acceptedRound:op.projectCodex.round};
}

function replay(db:Database,scope:Scope,hash:string){
  const op=db.chatOperations?.find(o=>owns(o,scope)&&o.operationId===scope.operationId);
  if(!op){
    if(db.executionTasks.some(t=>owns(t,scope)&&(t.dispatchOperationId===scope.operationId||t.preparationOperationId===scope.operationId)))throw uncertain();
    return;
  }
  if(op.payloadHash!==hash||op.conversationId!==scope.conversationId||!op.projectCodex||op.status!=='completed')throw uncertain();
  const accepted=projectCodexSubmission(db,scope);
  if(!accepted)throw uncertain();
  // Return the current state only. A replay never advances the native thread.
  return {taskId:accepted.task.id,acceptedRound:accepted.acceptedRound,replayed:true};
}

function ready(value:LocalDeviceReadiness){
  if(!value.connected)throw new ExecutionContinuationError('offline');
  if(value.reason==='busy')throw new ExecutionContinuationError('busy');
  if(value.folder.state!=='ready'||!validExecutionFolder(value.folder.targetName))throw new ExecutionContinuationError('folder');
  if(!value.ready||value.executor.state!=='ready'||value.executor.installedSource==='builtin')throw unavailable();
  return value.folder.targetName;
}

function requireTransport(db:Database,scope:Scope,deps:Dependencies,socket:object|undefined){
  const {deviceId,installationId}=scope;
  if(!socket||deps.presence.readinessConnectionToken(deviceId,installationId)!==socket)throw new ExecutionContinuationError('offline');
  if(!deps.gatewayReady(db))throw new ProjectCodexError('PROJECT_CODEX_UNAVAILABLE','工作模型暂不可用，本次未发送。请在设置中重新选择，或切换到聊天形态。',428);
  if(!deps.presence.supportsProjectCodex(deviceId,installationId))throw unavailable();
  if(deps.presence.readinessBusy(deviceId,installationId))throw new ExecutionContinuationError('busy');
  if(availablePowerMicros(db,scope.workspaceId,scope.userId)<=0)throw new ProjectCodexError('POWER_REQUIRED',companyWorkspace(db,scope.workspaceId)
    ?'公司电力不足，本次未发送给 Codex。请联系公司管理员。'
    :'可用电力不足，本次未发送给 Codex。请到「设置 → 会员与额度 → 充值电力」补充电力后再发送。',402);
  try{deps.assertActive(scope.operationId);}
  catch{throw new ProjectCodexError('PROJECT_PREPARATION_CANCELLED','已停止本轮准备，没有发送给 Codex。');}
}

function bindAttachments(db:Database,scope:Scope,input:Input,messageId:string){
  if(!input.attachmentIds?.length)return;
  const records=selectConversationAttachments(db,scope,input.attachmentIds,{maxFiles:5,maxImages:5}).current;
  const message=project(db,scope).messages.find(m=>m.id===messageId&&m.role==='user');
  const row=db.messages.find(m=>owns(m,scope)&&m.conversationId===scope.conversationId&&m.id===messageId&&m.role==='user');
  if(!message||!row)throw roundChanged();
  for(const file of records)if(!file.conversationId){file.conversationId=scope.conversationId;file.messageId=messageId;}
  row.attachmentIds=records.map(f=>f.id);
  message.attachments=records.map(publicAttachmentSummary);
}

/** The browser may narrow an existing binding. It never supplies an executor,
 * thread ID, gateway credential, filesystem path, instruction wrapper or cost. */
export async function submitProjectCodex(deps:Dependencies,owner:ExecutionDeviceScope,value:unknown,requestId:string){
  const input=parseInput(value);
  const {conversationId,operationId}=input;
  const scope:Scope={...owner,conversationId,operationId,projectId:input.expectedProjectId};
  const hash=createHash('sha256').update(JSON.stringify(['project-codex',owner.deviceId,owner.installationId,input])).digest('hex');
  try{return await submitOnce(deps,scope,input,requestId,hash);}
  catch(error){
    // A concurrent identical POST may itself have made the device busy or
    // bound the attachments while this request was still probing readiness.
    const found=replay(await deps.store.read(),scope,hash);
    if(found)return found;
    throw error;
  }
}

async function submitOnce(deps:Dependencies,scope:Scope,input:Input,requestId:string,hash:string){
  const {deviceId,installationId,userId,workspaceId,projectId,conversationId,operationId}=scope;
  const owner={deviceId,installationId,userId,workspaceId};
  const {content,expectedRound}=input;
  const db=await deps.store.read();
  project(db,scope);
  const duplicate=replay(db,scope,hash);
  if(duplicate)return duplicate;
  if(asksForDiscussion(content))throw new ProjectCodexError('PROJECT_DISCUSSION_ONLY','这条消息只需讨论。请切换到「聊天形态」发送，还没有处理文件。',400);
  // A prior Notion save is neither a lock on this conversation nor a grant
  // for the local runtime. A new write must use ONE's own reviewed route.
  if(notionDestinationRequested(content))throw new ProjectCodexError('PROJECT_NOTION_DESTINATION','请点输入框的「＋」，选择 Notion 并确认保存位置。本次未写入，也未发送给 Codex。',400);
  const previous=priorExecution(db,scope,input);
  const socket=deps.presence.readinessConnectionToken(deviceId,installationId);
  requireTransport(db,scope,deps,socket);
  if(localExecutionBlocker(db,scope))throw new ExecutionContinuationError('busy');
  const continuation=previous?prepareExecutionContinuation(db,previous,owner,deps.presence,expectedRound):undefined;
  if(await deps.connector.selectExecution(owner).catch(()=>undefined)!=='codex')throw unavailable();
  const targetName=ready(await deps.inspect(scope));
  const materials=await prepareProjectCodexMaterials(db,scope,input,deps.uploadDir);
  const prior=previous?structuredClone(previous):undefined;
  const sources={db,knowledge:deps.knowledge,read:()=>deps.store.read(),gatewayEnabled:true,verify:deps.verify};
  const proposal=prior?.proposal?await prepareProposalContinuation({...sources,original:prior,content}):undefined;
  // Historical proposals already have their own bound source. Never perform
  // an additional search on top of their explicitly approved lookup.
  const notes=proposal?undefined:await prepareProjectKnowledge(sources,scope,content,prior,fresh=>{
    project(fresh,scope);
    requireTransport(fresh,scope,deps,socket);
  });
  const plan=proposal?newProposal(expectedRound+1,prior?.proposal):undefined;
  if(plan&&proposal?.source)plan.source=proposal.source;
  const instruction=proposal&&plan?[content,proposal.rules,proposalRequirements(plan)].join('\n\n'):content;

  try{await deps.verify();}
  catch{throw new ProjectCodexError('PROJECT_KEY_UNVERIFIED','未能核对 ONE Key，请检查启动器后再发送。',428);}
  const readiness=await deps.inspect(scope);
  const claim=await deps.store.mutate(d=>{
    project(d,scope);
    const existing=replay(d,scope,hash);
    if(existing)return existing;
    const priorTask=priorExecution(d,scope,input);
    requireTransport(d,scope,deps,socket);
    if(localExecutionBlocker(d,scope))throw new ExecutionContinuationError('busy');
    if(targetName!==ready(readiness))throw new ExecutionContinuationError('folder');
    materials.assertCurrent(d);
    proposal?.assertCurrent(d);
    notes?.assertCurrent(d);
    const timestamp=new Date().toISOString();
    let task:ExecutionTask;
    if(continuation){
      task=continuation.assertCurrent(d,readiness);
      if(task!==priorTask||task.provider!=='codex'||Boolean(task.proposal)!==Boolean(plan))throw roundChanged();
      task.projectId=projectId;
      if(plan)task.proposal=plan;
      task.status='queued';task.updatedAt=timestamp;task.startedAt=undefined;task.completedAt=undefined;
      task.lastError=undefined;task.preparationOperationId=operationId;task.batchBudget=undefined;
      task.reportRound=expectedRound+1;task.reportedToCoordinatorAt=undefined;task.finalResponse=undefined;
      task.deliveryAttempt=undefined;task.terminalReceipt=undefined;task.transportInterruption=undefined;
      saveExecutionFollowUp(d,task,content,timestamp);
      appendExecutionEvent(d,{id:uid('exe'),workspaceId,userId,taskId:task.id,kind:'user_message',text:content,createdAt:timestamp});
    }else{
      if(priorTask)throw roundChanged();
      const sourceMessageId=saveExecutionInput(d,workspaceId,userId,conversationId,operationId,content,timestamp);
      task={id:uid('ext'),workspaceId,userId,deviceId,installationId,conversationId,projectId,targetName,sourceMessageId,
        provider:'codex',status:'queued',instruction:content,dispatchOperationId:operationId,reportRound:0,createdAt:timestamp,updatedAt:timestamp};
      d.executionTasks.push(task);
    }
    const round=task.reportRound??0;
    bindAttachments(d,scope,input,executionRoundAnchor(task).inputMessageId);
    // Persist acceptance, input and the unique execution atomically. Never
    // append a synthetic assistant answer for a queued native operation.
    (d.chatOperations??=[]).push({id:operationRecordId(scope),workspaceId,userId,operationId,requestId,conversationId,
      payloadHash:hash,status:'completed',projectCodex:{taskId:task.id,round,noteBinding:notes?.binding},createdAt:timestamp,updatedAt:timestamp});
    appendExecutionEvent(d,{id:uid('exe'),workspaceId,userId,taskId:task.id,kind:'status',text:'正在连接 Codex…',createdAt:timestamp});
    d.auditLogs.push({id:uid('aud'),workspaceId,actorUserId:userId,action:continuation?'execution.codex.continued':'execution.codex.created',
      targetType:'execution_task',targetId:task.id,details:{conversationId,round},requestId,createdAt:timestamp});
    return {taskId:task.id,replayed:false,task:structuredClone(task)};
  });
  if(!('task' in claim))return claim;
  const {task,taskId}=claim,round=task.reportRound??0;
  try{
    const special=proposalDispatch(proposal,task,instruction);
    let consumed=false;
    const handoff:LocalProposalDispatch={projectChat:true,instruction,attach(current,active){
      const chat=project(current,scope);
      requireTransport(current,scope,deps,socket);
      const op=current.chatOperations?.find(o=>owns(o,scope)&&o.operationId===operationId);
      if(consumed||!op||op.executionCancelled||op.payloadHash!==hash||op.projectCodex?.taskId!==taskId||op.projectCodex.round!==round||
         !owns(active,scope)||active.id!==taskId||active.conversationId!==chat.id||active.projectId!==projectId||active.deviceId!==deviceId||
         active.installationId!==installationId||active.targetName!==targetName||active.provider!=='codex'||active.providerThreadId!==task.providerThreadId||
         (active.reportRound??0)!==round||active.status!=='queued'||active.sourceMessageId!==task.sourceMessageId||active.deliveryAttempt||
         !chat.messages.some(m=>m.role==='user'&&m.id===executionRoundAnchor(task).inputMessageId&&m.content===content))throw roundChanged();
      materials.assertCurrent(current);
      notes?.assertCurrent(current);
      consumed=true;
      const body=special?special.attach(current,active):instruction;
      return [body,notes?.context,materials.context].filter(Boolean).join('\n\n');
    }};
    await deps.connector.dispatch(owner,taskId,continuation?'continue':'start',handoff,round);
  }catch{
    // Never present transport failure as a successful start or retry on a
    // different model. Preserve an issued attempt until its receipt arrives.
    await deps.store.mutate(d=>{
      const current=d.executionTasks.find(t=>owns(t,scope)&&t.id===taskId&&t.deviceId===deviceId&&t.installationId===installationId);
      if(!current||current.status!=='queued'||(current.reportRound??0)!==round)return;
      const timestamp=new Date().toISOString();
      const pending=current.deliveryAttempt?.round===round;
      if(pending&&current.deliveryAttempt)current.transportInterruption??={attemptId:current.deliveryAttempt.id,round,reason:'socket_error',at:timestamp};
      current.status='failed';current.updatedAt=current.completedAt=timestamp;
      current.lastError=pending?'还在等待这台电脑确认执行结果。请保持 ONE Key 连接，先核对原对话。':
        '未交给 Codex。请核对项目资料、授权目录和启动器连接后再试。';
      appendExecutionEvent(d,{id:uid('exe'),workspaceId,userId,taskId,kind:'error',text:current.lastError,createdAt:timestamp});
      saveExecutionReceipt(d,current);
    });
  }
  return {taskId,acceptedRound:round,replayed:false};
}

/** Only definitive admission errors let the UI discard a submission ID. */
export function projectCodexFailure(error:unknown){
  if(error instanceof ExecutionContinuationError||error instanceof ExecutionRoundChangedError)return new ProjectCodexError(error.code,error.message);
  if(error instanceof ProjectCodexError)return error;
  if(error instanceof ProjectKnowledgeError)return new ProjectCodexError(error.code,error.message);
  if(error instanceof CoordinatorLocalError)return new ProjectCodexError(error.code,'请检查原项目的资料和授权连接。',error.status);
  if(error instanceof Error&&'code' in error&&error.code==='PROJECT_MATERIALS_INVALID')return new ProjectCodexError(error.code,error.message);
  return uncertain();
}
