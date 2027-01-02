import { createHash } from "node:crypto";
import type { Store } from "./db.js";
import type { Conversation, Database, Message } from "./types.js";
import {canResumeWorkflowAfterRestart} from './workflowRecovery.js';
import {parseCoordinatorFailure,type CoordinatorFailure} from '../src/coordinatorRecovery.js';
import {notionWriteAcknowledged,notionSourceMatchesReceipt} from './notionCompletion.js';
import {recoverVerifiedNotionWorkflow} from './workflowExecution.js';
import {workflowProgress,type WorkflowRun} from './taskWorkflow.js';
import type {TaskStep} from './taskSteps.js';

/** Durable submission records. Ordinary chat keeps compact tombstones;
 * private queued work additionally stores its immutable execution configuration. */
export type ChatOperation = {
  /** Private owner-only debug receipt. Never serialize this through public,
   * feature, coordinator or admin projections. It is not a conversation. */
  avatarPreviewResult?: {
    operationId: string; response: string; finishReason?: Message['finishReason']; warning?: string;
    limitations: string; chargedMicros: number; heldMicros: number;
  };
  runtimeContext?:import('./runtimeContext.js').RuntimeContext;
  /** Acceptance of a project turn. The native receipt, not this marker, is its outcome. */
  projectCodex?: {taskId:string;round:number;noteBinding?:string};
  /** Private same-submission control budget; not an execution receipt. */
  routingSteps?:import('./taskSteps.js').TaskStep[];
  executionCancelled?: boolean;
  workRun?: import('./coordinatorTypes.js').WorkRun; dispatchedTaskId?: string; dispatchedTaskIds?: string[];
  id: string; workspaceId: string; userId: string; operationId: string;
  payloadHash: string; requestId: string; status: "pending" | "completed" | "failed" | "interrupted";
  conversationId?: string; assistantMessageId?: string; knowledgeWarning?: string;
  retryable?: boolean; createdAt: string; updatedAt: string;
  /** Code-owned failure facts, independent of transport/reply completion. */
  failure?: CoordinatorFailure;
  featureRun?: { inputPrompt?: string; retryOf?: string; price?: import('./featurePricing.js').FeaturePrice; options?:Record<string,string|number|boolean>; actionId?:string; featureId: string; name: string; version: number; releaseId: string; budget: number; sources: { id: string; binding: string }[]; credentials?: import('./featureCredentials.js').CredentialBinding[] };
};
export type ChatOperationScope = { workspaceId: string; userId: string; operationId: string };
type ChatOperationDatabase = Database & { chatOperations?: ChatOperation[] };
export type ChatOperationResult = { conversation: Conversation; message: Message; knowledgeWarning?: string; failure?: CoordinatorFailure };

export class ChatOperationError extends Error {
  constructor(
    readonly code: "CHAT_OPERATION_INVALID" | "CHAT_OPERATION_NOT_FOUND" | "CHAT_OPERATION_CONFLICT" | "CHAT_OPERATION_PENDING" | "CHAT_CONVERSATION_BUSY" | "CHAT_OPERATION_FAILED" | "CHAT_OPERATION_INTERRUPTED" | "CHAT_RESULT_UNAVAILABLE" | "CHAT_OPERATION_FORBIDDEN",
    message: string,
    readonly status = 409,
    readonly details: { operationId?: string; conversationId?: string; requestId?: string; retryable?: boolean } = {}
  ) { super(message); this.name = "ChatOperationError"; }
}

function authorize(db: Database, scope: ChatOperationScope) {
  if (!db.users.some(user => user.id === scope.userId && user.enabled)
    || !db.workspaces.some(workspace => workspace.id === scope.workspaceId && workspace.status === "active")
    || !db.workspaceMembers.some(member => member.status !== "disabled" && member.workspaceId === scope.workspaceId && member.userId === scope.userId)) {
    throw new ChatOperationError("CHAT_OPERATION_FORBIDDEN", "账号或个人空间不可用", 403);
  }
  if (!/^[A-Za-z0-9_-]{16,128}$/.test(scope.operationId)) {
    throw new ChatOperationError("CHAT_OPERATION_INVALID", "消息提交标识无效，请刷新页面后重试", 400);
  }
}

export function operationRecordId(scope: ChatOperationScope) {
  return `cop_${createHash("sha256").update(JSON.stringify([scope.workspaceId, scope.userId, scope.operationId])).digest("hex")}`;
}

function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "string" || typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    return `{${Object.keys(value).sort().filter(key => (value as Record<string, unknown>)[key] !== undefined)
      .map(key => `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  throw new ChatOperationError("CHAT_OPERATION_INVALID", "消息提交内容无效", 400);
}

function operationDetails(operation: ChatOperation) {
  return { operationId: operation.operationId, conversationId: operation.conversationId, requestId: operation.requestId, retryable: operation.retryable ?? false };
}

function assertReplayable(operation: ChatOperation) {
  if (operation.status === "pending") throw new ChatOperationError("CHAT_OPERATION_PENDING", "这条消息仍在处理中，请稍后查看结果；不会重复调用模型", 409, operationDetails(operation));
  if (operation.status === "interrupted") throw new ChatOperationError("CHAT_OPERATION_INTERRUPTED", "这次消息的处理结果尚未确认，请先查看对话或联系管理员；不会自动重复调用模型", 409, operationDetails(operation));
  if (operation.status === "failed") throw new ChatOperationError("CHAT_OPERATION_FAILED", operation.retryable
    ? "这次消息已结束且未成功。确认后可以重新提交，不会自动重复执行旧请求"
    : "这次消息未完成，可能已有模型用量，请先查看对话或联系管理员；不会自动重复调用模型", 409, operationDetails(operation));
}

function scopedOperationRecord(db: ChatOperationDatabase, scope: ChatOperationScope) {
  const operation = db.chatOperations?.find(item => item.id === operationRecordId(scope) && item.workspaceId === scope.workspaceId && item.userId === scope.userId);
  if (!operation) throw new ChatOperationError("CHAT_OPERATION_NOT_FOUND", "未找到这次消息提交", 404);
  return operation;
}

function ownOperation(db: ChatOperationDatabase, scope: ChatOperationScope) {
  authorize(db, scope);
  return scopedOperationRecord(db, scope);
}

/** Must run before any message creation, retrieval or model call. Store.mutate serializes starts. */
export async function beginChatOperation(store: Store, input: ChatOperationScope & { requestId: string; conversationId?: string; payload: unknown; featureRun?: ChatOperation["featureRun"]; beforeClaim?: (db: Database) => void }) {
  const payloadHash = createHash("sha256").update(canonicalJson(input.payload)).digest("hex");
  return store.mutate(db => {
    authorize(db, input);
    const operations = (db as ChatOperationDatabase).chatOperations ??= [];
    const id = operationRecordId(input);
    const existing = operations.find(item => item.id === id && item.workspaceId === input.workspaceId && item.userId === input.userId);
    if (existing) {
      if (existing.payloadHash !== payloadHash) throw new ChatOperationError("CHAT_OPERATION_CONFLICT", "同一提交标识不能用于不同的消息内容", 409, operationDetails(existing));
      assertReplayable(existing);
      return { kind: "completed" as const, operation: structuredClone(existing) };
    }
    input.beforeClaim?.(db);
    if (input.conversationId) {
      if (!db.conversations.some(item => item.id === input.conversationId && item.workspaceId === input.workspaceId && item.userId === input.userId)) {
        throw new ChatOperationError("CHAT_OPERATION_NOT_FOUND", "对话不存在", 404);
      }
      assertConversationFree(operations, input, input.conversationId);
    }
    const timestamp = new Date().toISOString();
    const operation: ChatOperation = { id, workspaceId: input.workspaceId, userId: input.userId, operationId: input.operationId,
      payloadHash, requestId: input.requestId, conversationId: input.conversationId || undefined, status: "pending", createdAt: timestamp, updatedAt: timestamp,
      ...(input.featureRun ? { featureRun: structuredClone(input.featureRun) } : {}) };
    operations.push(operation);
    return { kind: "started" as const, operation: structuredClone(operation) };
  });
}

function assertConversationFree(operations: ChatOperation[], scope: ChatOperationScope, conversationId: string) {
  if (operations.some(item => item.workspaceId === scope.workspaceId && item.userId === scope.userId && item.operationId !== scope.operationId && item.conversationId === conversationId && item.status === "pending")) {
    throw new ChatOperationError("CHAT_CONVERSATION_BUSY", "这个对话还有一条消息正在处理中，请等它完成后再发送", 409, { conversationId, retryable: true });
  }
}

/** Call inside the same mutation that creates/appends the user message. */
export function bindChatOperationConversation(db: ChatOperationDatabase, scope: ChatOperationScope, conversationId: string) {
  const operation = ownOperation(db, scope);
  if (operation.status !== "pending" || (operation.conversationId && operation.conversationId !== conversationId)) {
    throw new ChatOperationError("CHAT_OPERATION_CONFLICT", "消息提交与对话不匹配");
  }
  if (!db.conversations.some(item => item.id === conversationId && item.workspaceId === scope.workspaceId && item.userId === scope.userId)) {
    throw new ChatOperationError("CHAT_OPERATION_NOT_FOUND", "对话不存在", 404);
  }
  assertConversationFree(db.chatOperations ?? [], scope, conversationId);
  operation.conversationId = conversationId;
  operation.updatedAt = new Date().toISOString();
}

/** Call INSIDE the assistant-message persistence mutation so reply and completion commit together. */
export function completeChatOperation(db: ChatOperationDatabase, scope: ChatOperationScope, result: { conversationId: string; assistantMessageId: string; knowledgeWarning?: string }) {
  // This is internal finalization of an already-authorized request. A user being
  // disabled mid-call must not prevent saving a billed answer. Public reads still
  // require current membership and enabled status via ownOperation.
  const operation = scopedOperationRecord(db, scope);
  if (operation.status === "completed" && operation.conversationId === result.conversationId && operation.assistantMessageId === result.assistantMessageId) return;
  if (operation.status !== "pending" || operation.conversationId !== result.conversationId) throw new ChatOperationError("CHAT_OPERATION_CONFLICT", "消息提交结果不匹配");
  const conversation = db.conversations.find(item => item.id === result.conversationId && item.workspaceId === scope.workspaceId && item.userId === scope.userId);
  if (!conversation?.messages.some(message => message.id === result.assistantMessageId && message.role === "assistant")) throw new ChatOperationError("CHAT_RESULT_UNAVAILABLE", "消息结果尚未保存");
  operation.status = "completed";
  operation.assistantMessageId = result.assistantMessageId;
  // Only use the application's sanitized knowledge warning, never an upstream raw response.
  operation.knowledgeWarning = result.knowledgeWarning?.slice(0, 500) || undefined;
  operation.updatedAt = new Date().toISOString();
}

/** Keep the operation tombstone even when a conversation is deleted: an old retry must never re-run. */
export function getChatOperationResult(db: ChatOperationDatabase, scope: ChatOperationScope): ChatOperationResult {
  const operation = ownOperation(db, scope);
  assertReplayable(operation);
  const conversation = db.conversations.find(item => item.id === operation.conversationId && item.workspaceId === scope.workspaceId && item.userId === scope.userId);
  const index = conversation?.messages.findIndex(item => item.id === operation.assistantMessageId && item.role === "assistant") ?? -1;
  if (!conversation || index < 0) throw new ChatOperationError("CHAT_RESULT_UNAVAILABLE", "这次消息的原对话或结果已不可用，不会重新调用模型", 409, operationDetails(operation));
  const messages = structuredClone(conversation.messages.slice(0, index + 1));
  return { conversation: { ...structuredClone(conversation), messages, updatedAt: messages[index].createdAt }, message: messages[index], knowledgeWarning: operation.knowledgeWarning, failure: parseCoordinatorFailure(operation.failure) };
}

/**
 * Internal finalization, in the SAME mutation as failed user-message removal and
 * attachment release. The conversation lock must not be released before cleanup.
 * retryable=true only when no uncertain/successful model usage occurred.
 */
export function failChatOperationInMutation(db: ChatOperationDatabase, scope: ChatOperationScope, options: { retryable?: boolean; failure?: CoordinatorFailure } = {}) {
  const operation = scopedOperationRecord(db, scope);
  if (operation.status !== "pending") return;
  operation.status = "failed";
  operation.retryable = options.retryable === true;
  if(options.failure)operation.failure=structuredClone(options.failure);
  operation.updatedAt = new Date().toISOString();
}

/** For failures with no message/attachment mutations to undo. */
export async function failChatOperation(store: Store, scope: ChatOperationScope, options: { retryable?: boolean; failure?: CoordinatorFailure } = {}) {
  await store.mutate(db => failChatOperationInMutation(db, scope, options));
}

/** Recover the exact ACK-to-checkpoint metadata gap without executing a call.
 * Every caller still owns fresh Key, authorization, budget and local holds. */
export function acknowledgedNotionWorkflowResumeProof(operation:ChatOperation,task:Conversation):{workflow:WorkflowRun;steps:TaskStep[]}|undefined{
  const job=operation.workRun,receipt=job?.notionReceipt,run=job?.workflow;
  if(!job||!run||!Array.isArray(job.steps)||!notionWriteAcknowledged(receipt,operation.id)||receipt?.final!==true||['cancelled','interrupted','prepared'].includes(job.state))return;
  try{
    workflowProgress(run);
    if(run.steps.some((state,index)=>['failed','needs_input'].includes(state.state)&&run.spec.steps[index].kind!=='notion'))return;
    const failedNotion=run.steps.some((state,index)=>['failed','needs_input'].includes(state.state)&&run.spec.steps[index].kind==='notion');
    if(failedNotion&&!['notion_verification_pending','notion_verification_exhausted'].includes(job.failureCode??''))return;
    const steps=structuredClone(job.steps),matching=steps.filter(cp=>cp.key===receipt.checkpointKey);
    if(matching.length!==1)return;
    const worker=matching[0];
    if(worker.namespace!=='worker'||worker.scopeId!==operation.id||worker.tool!=='save_notion_draft'||worker.effect!=='external_write'||!['started','completed'].includes(worker.state)||!Number.isFinite(Date.parse(worker.updatedAt)))return;
    if(worker.state==='started'){
      const prior=worker.output&&typeof worker.output==='object'&&!Array.isArray(worker.output)?worker.output as Record<string,unknown>:undefined;
      const content=prior?.content;
      if(content!==undefined&&!notionSourceMatchesReceipt(content,receipt))return;
      worker.state='completed';worker.output={state:'delivered',pageId:receipt.pageId,url:receipt.url,expectedDigest:receipt.expectedDigest,final:true,...(typeof content==='string'?{content}:{})};
      if(worker.operation)worker.operation={version:1,execution:'succeeded',verification:'pending',artifactRef:worker.key};
    }
    // Only a failed Notion stage may be repaired by this write proof. Other
    // failed/needs-input stages remain their original user-visible outcome.
    const recovered=recoverVerifiedNotionWorkflow({...job,steps},run.binding);
    if(!recovered)return;
    const candidate={...operation,status:'pending' as const,workRun:{...job,state:'queued' as const,failureCode:undefined,workflow:recovered.workflow,steps:recovered.steps}};
    if(canResumeWorkflowAfterRestart(candidate,task))return {workflow:recovered.workflow,steps:recovered.steps};
  }catch{return;}
}

/** Startup only. Never expire-and-replay a pending operation: the upstream may already have charged. */
export function reconcileInterruptedChatOperations(db: ChatOperationDatabase) {
  const timestamp = new Date().toISOString();
  for (const operation of db.chatOperations ?? []) {
    if (operation.status !== "pending") continue;
    // Unstarted queue entries have made no external/model call. Keep them for
    // an explicit Key-verified resume, never auto-replay an in-flight call.
    if (operation.workRun?.state === 'queued') continue;
    const receipt=operation.workRun?.notionReceipt;
    const workflowTask=db.conversations.find(c=>c.id===operation.conversationId&&c.workspaceId===operation.workspaceId&&c.userId===operation.userId);
    const localHold=db.executionTasks?.some(t=>t.workspaceId===operation.workspaceId&&t.userId===operation.userId&&t.conversationId===operation.conversationId&&t.executionSafetyHold);
    const protectedFailure=/^task_(?:(?:key|authorization|budget)_required|budget_limit)$/.test(operation.workRun?.failureCode??'');
    const delivered=workflowTask&&!localHold&&!protectedFailure?acknowledgedNotionWorkflowResumeProof(operation,workflowTask):undefined;
    if(delivered){
      operation.workRun!.workflow=delivered.workflow;operation.workRun!.steps=delivered.steps;
      operation.workRun!.state='queued';operation.workRun!.failureCode=undefined;operation.workRun!.error=undefined;operation.workRun!.unread=false;
      workflowTask!.workPaused=false;workflowTask!.workPauseReason=undefined;operation.updatedAt=timestamp;continue;
    }
    if(operation.workRun?.state==='failed'&&operation.workRun.failureCode==='notion_verification_pending'&&(receipt?.state==='verified'||receipt?.verification?.state==='exhausted'))continue;
    if(!notionWriteAcknowledged(receipt,operation.id)&&receipt?.state!=='verified'&&['scheduled','checking'].includes(receipt?.verification?.state??'')){
      // An admitted external write is not replayable work. Its durable
      // read-only verification continues when a fresh Key reconnects.
      operation.workRun!.state='failed';operation.workRun!.failureCode='notion_verification_pending';
      operation.workRun!.error=undefined;operation.workRun!.unread=false;operation.workRun!.resultOutcome=undefined;
      operation.workRun!.userReport='内容已经交给 Notion，连接 ONE Key 后会继续核对保存结果；不会重复写入。';
      const task=db.conversations.find(c=>c.id===operation.conversationId&&c.workspaceId===operation.workspaceId&&c.userId===operation.userId);
      if(task){task.workPaused=true;task.workPauseReason='failed';}
      continue;
    }
    if(workflowTask&&!localHold&&canResumeWorkflowAfterRestart(operation,workflowTask)){
      // Only a proven checkpoint gap is resumable. A fresh connected Key must
      // still authorize the normal runner; no provider is called at startup.
      operation.workRun!.state='queued';operation.workRun!.error=undefined;operation.workRun!.unread=false;
      workflowTask.workPaused=false;workflowTask.workPauseReason=undefined;operation.updatedAt=timestamp;continue;
    }
    if (operation.workRun) { operation.workRun.state='interrupted'; operation.workRun.unread=true; operation.workRun.error='服务重启，本轮结果未确认；不会自动重跑。'; const c=db.conversations.find(c=>c.id===operation.conversationId&&c.workspaceId===operation.workspaceId&&c.userId===operation.userId);if(c)c.workPaused=true; }
    operation.status = "interrupted";
    operation.failure ??= {code:'transport_unknown',stage:'receipt',outcome:'unknown'};
    operation.retryable = false;
    operation.updatedAt = timestamp;
  }
}
