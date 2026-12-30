import type {Database,ExecutionTask} from './types.js';
import type {OneKeyPresence} from './oneKeyPresence.js';
import type {LocalDeviceReadiness} from '../src/localDeviceReadiness.js';
import {executionContinuationHints,type ExecutionContinuationIssue} from './executionContinuation.js';
import {assertContinuationRound,executionContinuationIssue,ExecutionRoundChangedError,type ExecutionDeviceScope} from './executionService.js';
import {assertLocalDeviceReadinessScope} from './localDeviceReadiness.js';
import {originalProjectTask} from './projectFolder.js';

type Presence=Pick<OneKeyPresence,'readinessConnectionToken'|'readinessMetadata'|'readinessBusy'|'supportsLocalAgent'|'supportsCodex'>;

export class ExecutionContinuationError extends Error {
  readonly code:string;
  constructor(readonly issue:ExecutionContinuationIssue){
    super(executionContinuationHints[issue]);
    this.code='EXECUTION_CONTINUATION_'+issue.toUpperCase();
  }
}

// Listing a conversation must not start a native operation. Inspect only
// authenticated socket metadata here, then freshly probe the folder on send.
export function continuationEligibility(db:Database,task:ExecutionTask,scope:ExecutionDeviceScope,presence:Presence) {
  const issue=executionContinuationIssue(task,scope);
  if(issue)return {issue};
  const conversation=db.conversations.find(c=>c.id===task.conversationId&&c.workspaceId===scope.workspaceId&&c.userId===scope.userId);
  if(!conversation||conversation.coordinatorMain||conversation.archived)return {issue:'conversation' as const};
  let projectId:string|undefined;
  try {projectId=originalProjectTask(db,task).projectId;}
  catch{return {issue:'project' as const};}
  const {deviceId,installationId}=scope;
  const socket=presence.readinessConnectionToken(deviceId,installationId);
  if(!socket)return {issue:'offline' as const};
  if(task.provider==='codex'
    ?!presence.supportsCodex(deviceId,installationId)||!presence.readinessMetadata(deviceId,installationId).capabilities.taskDirectoryBinding
    :task.provider!=='local_agent'||!presence.supportsLocalAgent(deviceId,installationId))return {issue:'upgrade' as const};
  if(presence.readinessBusy(deviceId,installationId))return {issue:'busy' as const};
  return {issue:null,projectId,socket};
}

/** Capture scalar bindings, never references into an in-memory DB. Recheck
 * after awaits and inside the actual mutation that will consume this round. */
export function prepareExecutionContinuation(db:Database,task:ExecutionTask,scope:ExecutionDeviceScope,
  presence:Presence,expectedRound:unknown){
  const owner={...scope};
  function check(database:Database,target:ExecutionTask){
    const eligibility=continuationEligibility(database,target,owner,presence);
    if(eligibility.issue)throw new ExecutionContinuationError(eligibility.issue);
    assertContinuationRound(target,expectedRound,target.targetName);
    const {projectId,socket}=eligibility;
    if(assertLocalDeviceReadinessScope(database,{...owner,projectId}).busy)throw new ExecutionContinuationError('busy');
    return {projectId,socket};
  }
  const {projectId,socket}=check(db,task);
  const {id,conversationId,sourceMessageId,provider,providerThreadId,targetName}=task;
  return {
    deviceScope:{...owner,projectId},
    assertCurrent(database:Database,readiness:LocalDeviceReadiness){
      const target=database.executionTasks.find(t=>t.id===id&&t.workspaceId===owner.workspaceId&&t.userId===owner.userId
        &&t.deviceId===owner.deviceId&&t.installationId===owner.installationId);
      if(!target)throw new ExecutionContinuationError('device');
      const state=check(database,target);
      if(state.socket!==socket)throw new ExecutionContinuationError('offline');
      if(state.projectId!==projectId||target.conversationId!==conversationId||target.sourceMessageId!==sourceMessageId)
        throw new ExecutionRoundChangedError('continue');
      if(target.provider!==provider||target.providerThreadId!==providerThreadId)throw new ExecutionContinuationError('thread');
      if(!readiness.ready||readiness.folder.state!=='ready'||target.targetName!==targetName||readiness.folder.targetName!==targetName)
        throw new ExecutionContinuationError('folder');
      return target;
    },
  };
}
