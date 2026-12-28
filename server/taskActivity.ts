import { ChatOperationError, type ChatOperation } from './chatOperations.js';
import type { WorkRun } from './coordinatorTypes.js';
import { notionDeliveryConfirmed } from './notionCompletion.js';
import { selectedNotionVerification } from './notionVerificationSelection.js';
import { executionDeliveryPending } from './executionService.js';
import type { Conversation, Database, ExecutionTask } from './types.js';

export const notionVerificationActive = (job: WorkRun | undefined) =>
  !['not_sent', 'rejected'].includes(job?.notionReceipt?.delivery ?? '') &&
  ['scheduled', 'checking'].includes(job?.notionReceipt?.verification?.state ?? '');

/** The history archive guard and the progress view must agree. Both lists are
 * owner-scoped, for one task, and in the original submission order. */
export function taskActivity(jobs: ChatOperation[], local: ExecutionTask[]) {
  const latest = jobs.at(-1)?.workRun;
  return {
    running: jobs.some(o => o.workRun?.state === 'running') || local.some(t => t.status === 'running'),
    queued: jobs.filter(o => o.workRun?.state === 'queued').length +
      local.filter(t => t.status === 'queued' || t.status === 'selecting_target').length,
    // A local handoff keeps its prepared marker even after a device has finished.
    localPrepared: latest?.state === 'prepared' && !local.some(t => t.sourceMessageId === latest.inputMessageId),
    reconciling: jobs.some(o => !notionDeliveryConfirmed(o.workRun?.notionReceipt, o.id) &&
      (notionVerificationActive(o.workRun) || selectedNotionVerification(o) ||
        (o.status === 'pending' && o.workRun?.failureCode === 'notion_verification_pending'))),
  };
}

export const localArchivePendingMessage = '电脑还没确认这轮操作结束，暂时不能归档。打开原任务核对本机状态。';

export function assertConversationIdle(db: Database, target: Conversation, action: '归档'|'重命名'|'移动') {
  const matches = (item: { workspaceId: string; userId: string; conversationId?: string }) =>
    item.workspaceId === target.workspaceId && item.userId === target.userId && item.conversationId === target.id;
  const operations = (db.chatOperations ?? []).filter(matches);
  const local = (db.executionTasks ?? []).filter(matches);
  if (local.some(executionDeliveryPending)) {
    throw new ChatOperationError('CHAT_CONVERSATION_BUSY', action==='归档'?localArchivePendingMessage:
      '电脑还没确认这轮操作结束，请核对本机状态后再'+action+'。', 409);
  }
  const activity = taskActivity(operations.filter(o => o.workRun), local);
  if (activity.running || activity.queued || activity.reconciling || activity.localPrepared ||
      operations.some(o => o.status === 'pending')) {
    throw new ChatOperationError('CHAT_CONVERSATION_BUSY', '任务还没结束，未'+action+'。点任务标题查看进度，结束后再'+action+'。', 409);
  }
}

/** Run inside the same store mutation as the archive write. Restoring a task
 * must remain possible even for an old archive with unfinished work. */
export function setConversationArchive(db: Database, target: Conversation, archived: boolean) {
  if (archived && !target.archived) assertConversationIdle(db, target, '归档');
  target.archived = archived;
}
