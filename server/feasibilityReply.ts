import {projectReplyModel} from './chatModelPreference.js';
import {selectConversationAttachments} from './conversationAttachments.js';
import {feasibilityQuestion} from './executionIntent.js';
import {resolveTaskMaterialLineage} from './taskMaterialLineage.js';
import {resolveTaskInputSource} from './taskInputSource.js';
import {taskContinuation} from './taskContinuation.js';
import {workflowModelDiagnostic} from './workflowModelDiagnostics.js';
import type {ChatOperation} from './chatOperations.js';
import type {Conversation,Database} from './types.js';
import type {WorkflowSpec} from './taskWorkflow.js';

export const feasibilityGuidance='本轮只回答可行性问题。先用一句话说明能做到哪一步，再按用户列出的目标简要说明能直接完成的部分、需要的素材或授权，以及依赖哪些外部工具。最后给一个可先验证的小步骤。没有验证过的能力请说明条件。不要执行、声称已开始制作或展开完整方案。除非用户指定篇幅，尽量在 500 字内答清楚。';
export const feasibilityTokens=2400;

export function questionWorkflow(historyCount=0):WorkflowSpec {
  return {version:1,steps:[{id:'answer',kind:'model',title:'回答可行性问题',
    instruction:'针对用户最新的问题，逐项判断可行性和前提，直接给出简明回答。',required:true,inputs:[],historyCount}]};
}

type Scope={workspaceId:string;userId:string};
const owned=(item:Scope,scope:Scope)=>item.workspaceId===scope.workspaceId&&item.userId===scope.userId;

// Only an explicit click on the latest failed question can create a fresh
// billed reply. Old single-draft chats must prove the same facts as new ones.
export function canReanswer(db:Database,scope:Scope,chat:Conversation,op:ChatOperation):boolean {
  return resolvedTextTimeout(db,scope,chat,op,'question');
}

export function resolvedTextTimeout(db:Database,scope:Scope,chat:Conversation,op:ChatOperation,kind:'question'|'word'|'attachment'):boolean {
  const run=op.workRun,workflow=run?.workflow;
  if(!run?.inputSource||!owned(chat,scope)||!owned(op,scope)||!chat.projectChat||chat.agentId||chat.notionDocument||
      op.conversationId!==chat.id||op.status!=='completed'||op.executionCancelled||
      run.state!=='failed'||run.resultOutcome!=='failed'||workflow?.phase!=='failed'||workflow.spec?.steps?.length!==1||
      run.executorId!=='general'||run.inputContentMode!=='material'||
      (kind==='question'?run.materialSources?.length||run.materialSource:run.feasibilityReply||run.originConversationId||run.retryOfOperationId)||
      run.directWord||run.directSpreadsheet||run.directVisual||run.executionMode||run.localExecution||run.kind==='image'||run.fixedWorkflow||
      run.onboardingPractice||run.notionTarget||run.notionReceipt||run.dependsOnOperationIds?.length||run.knowledgeContext?.length||
      run.contract?.execution!=='model'||run.contract.requiredTools?.length!==0||run.contract.requiredFeatureIds?.length!==0||
      run.contract.knowledgeSourceIds?.length||run.skills?.length!==0||run.steps?.length!==1||
      run.steps[0].operation?.execution!=='failed'||!run.resultMessageId||op.assistantMessageId!==run.resultMessageId)return false;
  const step=workflow.spec.steps[0];
  if(step?.kind!=='model'||step.inputs?.length!==0||step.executorId||step.id!==(run.feasibilityReply?'answer':'draft'))return false;
  const diagnostic=workflowModelDiagnostic(run,{...scope,operationId:op.id});
  if(diagnostic?.failure.code!=='model_timeout'||diagnostic.failure.outcome!=='failed'||diagnostic.returnedTextChars)return false;
  const state=taskContinuation(db,scope,chat);
  if(!state.canResume||state.queued.length||state.jobs.at(-1)?.id!==op.id)return false;
  const receipt=db.messages.find(m=>owned(m,scope)&&m.conversationId===chat.id&&m.id===run.resultMessageId);
  if(!receipt||receipt.role!=='assistant'||receipt.requestId!==op.requestId||receipt.attachmentIds?.length||receipt.imageUrl)return false;
  const shown=chat.messages.find(m=>m.id===run.resultMessageId);
  if(!shown||shown.role!=='assistant'||shown.requestId!==op.requestId||shown.content!==receipt.content||shown.attachments?.length||shown.imageUrl)return false;
  const attempts=Object.values(run.textModelAttempts??{});
  if(attempts.length!==1||attempts[0]?.state!=='exhausted'||attempts[0].reservedMicros!==0||attempts[0].responseDiagnostic)return false;
  const usage=db.modelUsageRecords.filter(r=>owned(r,scope)&&r.requestId===op.requestId);
  if(!usage.length||usage.length!==attempts[0].attempt||usage.some(r=>r.conversationId!==chat.id||r.activity!=='task_worker'||
    r.status!=='failed'||r.chargedMicros!==0||r.reservedMicros!==0||r.modelId!==run.modelId))return false;
  try {
    if(kind==='word')resolveTaskMaterialLineage(db,scope,chat.id,run);
    const original=resolveTaskInputSource(db,scope,run.inputSource,{taskId:chat.id,inputMessageId:run.inputMessageId});
    if(kind==='attachment'){
      // A first, standalone, tool-free draft. No later turn, earlier materials,
      // paid preparation, delegated child or generated file may be replayed.
      const ids=original.reference.attachmentIds,selection=resolveTaskMaterialLineage(db,scope,chat.id,run);
      if(!ids.length||ids.length>5||original.reference.origin||original.content!==run.instruction.trim()||
        run.parentOperationId||run.originMessageId||run.expectedOutput&&run.expectedOutput!=='text'||
        step.historyCount!==0||selection?.length!==1||selection[0].reference.inputMessageId!==run.inputMessageId||
        chat.messages.at(-1)?.id!==run.resultMessageId||chat.messages.at(-2)?.id!==run.inputMessageId||
        chat.executorProfileId!=='general'||projectReplyModel(chat)!==run.modelId||
        run.workflowModels?.draft?.modelId!==run.modelId||run.workflowModels.draft.executorId!==run.executorId||
        run.workflowModels.draft.executorVersion!==run.executorVersion||
        op.failure?.code!=='model_timeout'||op.failure.stage!=='model'||op.failure.outcome!=='failed'||
        attempts[0].version!==1||![1,2].includes(attempts[0].attempt)||attempts[0].retryReason||
        !/^[a-f0-9]{64}$/.test(attempts[0].digest)||shown.content!==run.userReport||shown.finishReason!=='stop')return false;
      const files=selectConversationAttachments(db,{...scope,conversationId:chat.id},ids,{maxFiles:5,maxImages:5}).current;
      const displayed=chat.messages.at(-2)?.attachments;
      return files.every((file,i)=>file.conversationId===chat.id&&file.messageId===run.inputMessageId&&file.status==='ready'&&
        !file.officeArtifact&&file.size===displayed?.[i]?.size&&file.kind===displayed[i].kind&&file.originalName===displayed[i].originalName);
    }
    return !original.reference.attachmentIds.length&&original.content===run.instruction.trim()&&(kind==='word'||feasibilityQuestion(original.content))
      &&(!original.reference.origin||run.feasibilityReply===true&&original.reference.origin.conversationId===chat.id);
  } catch {return false;}
}
