import assert from 'node:assert/strict';
import test from 'node:test';
import type { ChatOperation } from './chatOperations.js';
import type { WorkRun } from './coordinatorTypes.js';
import { setConversationArchive } from './taskActivity.js';
import type { Conversation, Database, ExecutionTask } from './types.js';

function sample() {
  const scope = { workspaceId: 'workspace', userId: 'user' };
  const target: Conversation = { ...scope, id: 'task', archived: false, messages: [], title: '报告', modelId: 'fixture', createdAt: 'now', updatedAt: 'now' };
  const job: ChatOperation = {
    ...scope, id: 'job', conversationId: target.id, operationId: 'task_activity_fixture', status: 'completed',
    payloadHash: 'test', requestId: 'test', createdAt: 'now', updatedAt: 'now',
    workRun: { state: 'prepared', inputMessageId: 'local-message' } as WorkRun,
  };
  const local = { ...scope, conversationId: target.id, status: 'running', sourceMessageId: 'local-message' } as ExecutionTask;
  const db = { chatOperations: [job], executionTasks: [] } as unknown as Database;
  return { db, target, job, local };
}

test('history archive covers device handoff, target selection and execution, and allows restoration of old archives', () => {
  const { db, target, local } = sample();
  const archive = () => setConversationArchive(db, target, true);
  assert.throws(archive, { status: 409 });
  assert.equal(target.archived, false);
  target.archived = true;
  setConversationArchive(db, target, false);
  assert.equal(target.archived, false);
  db.executionTasks.push(local);
  for (const state of ['queued', 'selecting_target', 'running'] as const) {
    local.status = state;
    assert.throws(archive, { status: 409 });
  }
  local.status = 'completed';
  archive();
  assert.equal(target.archived, true);
});

test('history archive ignores busy tasks in other workspaces and other users in this workspace', () => {
  const { db, target, job, local } = sample();
  db.chatOperations = [];
  for (const other of [{ workspaceId: 'elsewhere' }, { userId: 'someone-else' }, { conversationId: 'different' }]) {
    db.chatOperations.push({ ...job, ...other, status: 'pending' });
    db.executionTasks.push({ ...local, ...other });
  }
  setConversationArchive(db, target, true);
  assert.equal(target.archived, true);
});

test('archive waits for the original computer to settle a pending stop or disconnect', () => {
  for (const status of ['cancelled','failed'] as const) {
    const { db, target, local } = sample();
    local.status = status;
    local.deliveryAttempt = { id:'one', round:0, issuedAt:'now' };
    local.transportInterruption = { attemptId:'one', round:0, reason:status==='cancelled'?'cancellation_pending':'socket_close', at:'now' };
    db.executionTasks.push(local);
    assert.throws(()=>setConversationArchive(db,target,true),/核对/);
    assert.equal(target.archived,false);
    local.transportInterruption = undefined;
    local.executionSafetyHold = 'command_unconfirmed';
    assert.throws(()=>setConversationArchive(db,target,true),/核对/);
    local.executionSafetyHold = undefined;
    setConversationArchive(db,target,true);
    assert.equal(target.archived,true);
  }
});

test('history archive protects a pending save after the worker stopped and ignores exhausted checks', () => {
  const { db, target, job } = sample();
  job.status = 'failed';
  job.workRun!.state = 'failed';
  const receipt: NonNullable<WorkRun['notionReceipt']> = {
    state: 'uncertain', verification: { state: 'scheduled', version: 1, attempt: 1, nextCheckAt: 'soon', deadlineAt: 'later' },
  };
  job.workRun!.notionReceipt = receipt;
  assert.throws(() => setConversationArchive(db, target, true), { status: 409 });
  receipt.verification!.state = 'checking';
  assert.throws(() => setConversationArchive(db, target, true), { status: 409 });
  receipt.verification!.state = 'exhausted';
  setConversationArchive(db, target, true);
  assert.equal(target.archived, true);
});
