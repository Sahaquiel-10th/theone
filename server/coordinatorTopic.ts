import { createHash } from 'node:crypto';
import type { Conversation, Database, Message } from './types.js';
import { CoordinatorError } from './executorProfiles.js';
import { uid } from './security.js';
import { taskReportReplyPending } from './taskResultInbox.js';

type Scope = { workspaceId: string; userId: string };
const own = (item: Scope, s: Scope) => item.workspaceId === s.workspaceId && item.userId === s.userId;

export class CoordinatorTopicError extends CoordinatorError {
  constructor(readonly code: 'TOPIC_CHANGED' | 'TOPIC_BUSY' | 'TOPIC_INVALID') {
    super(code === 'TOPIC_CHANGED' ? '主对话的话题已经变了。请刷新查看当前话题，再确认是否继续。'
      : code === 'TOPIC_BUSY' ? 'ONE 还在回复这条消息。请等回复结束，或先停止回复，再换话题。'
      : '换话题的请求不完整。请刷新工作台后再试。', code === 'TOPIC_INVALID' ? 400 : 409);
  }
}

export function currentTopicId(db: Database, s: Scope) {
  return db.conversations.find(c => own(c, s) && c.coordinatorMain)?.topicId ?? '';
}

/** Older clients can submit only until this owner has first switched topics. */
export function assertCurrentTopic(db: Database, s: Scope, expected: unknown) {
  if ((expected === undefined ? '' : expected) !== currentTopicId(db, s))
    throw new CoordinatorTopicError('TOPIC_CHANGED');
}

/** Run inside the same serialized store mutation as the main-conversation
 * lookup. A marker doubles as a scoped, durable idempotency receipt. */
export function startCoordinatorTopic(db: Database, s: Scope, main: Conversation, request: unknown) {
  const { operationId, expectedTopicId } = (request ?? {}) as Record<string, unknown>;
  if (typeof operationId !== 'string' || !/^[A-Za-z0-9_-]{16,128}$/.test(operationId)
    || typeof expectedTopicId !== 'string' || expectedTopicId.length > 128)
    throw new CoordinatorTopicError('TOPIC_INVALID');
  const digest = (parts: string[]) => createHash('sha256').update(JSON.stringify(parts)).digest('hex').slice(0, 40);
  const messageId = 'msg_topic_' + digest([s.workspaceId, s.userId, main.id, operationId]);
  const topicId = 'topic_' + digest([messageId, expectedTopicId]);
  const prior = main.messages.find(m => m.id === messageId);
  if (prior) {
    if (prior.kind === 'topic' && prior.topicId === topicId && main.topicId === topicId) return { topicId, messageId };
    throw new CoordinatorTopicError('TOPIC_CHANGED');
  }
  assertCurrentTopic(db, s, expectedTopicId);
  if (taskReportReplyPending(db, s)) throw new CoordinatorTopicError('TOPIC_BUSY');
  // A first relational write must not hide embedded messages on a legacy main.
  const persisted = new Set(db.messages.filter(m => own(m, s) && m.conversationId === main.id).map(m => m.id));
  for (const m of main.messages) {
    m.id ??= uid('msg');
    if (!persisted.has(m.id)) db.messages.push({ ...m, id: m.id, ...s, conversationId: main.id, attachmentIds: m.attachments?.map(f => f.id) });
  }
  const createdAt = new Date().toISOString();
  const marker: Message = { id: messageId, topicId, kind: 'topic', role: 'assistant', createdAt, content: '已换个话题。之前的聊天仍可向上回看。' };
  main.topicId = topicId;
  main.updatedAt = createdAt;
  main.messages.push(marker);
  db.messages.push({ ...marker, id: messageId, ...s, conversationId: main.id });
  return { topicId, messageId };
}

/** Read-only model context. Never use this projection for writes, quotas,
 * authorization or the user's inbox. Explicit selection admits one old task,
 * without reclassifying its siblings, parent conversation or future notices. */
export function coordinatorTopicContext(db: Database, s: Scope, boundTaskId?: string): Database {
  const main = db.conversations.find(c => own(c, s) && c.coordinatorMain);
  if (!main?.topicId) return db;
  const messages = main.messages.filter(m => m.topicId === main.topicId && m.kind !== 'topic');
  const messageIds = new Set(messages.map(m => m.id));
  const tasks = db.conversations.filter(c => own(c, s) && !c.coordinatorMain && (c.topicId === main.topicId || c.id === boundTaskId));
  const taskIds = new Set(tasks.map(c => c.id));
  const records = db.messages.filter(m => own(m, s) && (m.conversationId === main.id ? messageIds.has(m.id) : taskIds.has(m.conversationId)));
  const fileIds = new Set(records.flatMap(m => m.attachmentIds ?? []));
  return {
    ...db,
    conversations: [{ ...main, messages }, ...tasks],
    messages: records,
    attachments: db.attachments.filter(f => own(f, s) && (!f.conversationId || taskIds.has(f.conversationId) || fileIds.has(f.id))),
    chatOperations: db.chatOperations?.filter(o => own(o, s) && (o.conversationId === main.id
      ? o.status === 'pending' || !!o.assistantMessageId && messageIds.has(o.assistantMessageId)
      : !!o.conversationId && taskIds.has(o.conversationId))),
    executionTasks: (db.executionTasks ?? []).filter(t => own(t, s) && taskIds.has(t.conversationId)),
  };
}
