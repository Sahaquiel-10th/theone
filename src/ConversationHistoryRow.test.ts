import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConversationHistoryRow, TaskLinkDialog } from './ConversationHistoryRow';

function row(meta: Parameters<typeof ConversationHistoryRow>[0]['meta'], archived = false) {
  return renderToStaticMarkup(createElement(ConversationHistoryRow, {
    title: '合成写作', date: '周二', active: false, loading: false, archived, localRunning: false,
    onOpen() {}, async onArchive() {}, meta,
  }));
}

test('history keeps the progress button available while disabling archive only until the task finishes', () => {
  const idle = { queued: 0, running: false };
  for (const meta of [{ queued: 1 }, { running: true }, { reconciling: true }, { state: 'waiting' }, { localPrepared: true }]) {
    const html = row({ ...idle, ...meta });
    assert.match(html, /结束后可归档。查看进度/);
    assert.doesNotMatch(html.split('</button>')[0], /disabled/);
    assert.match(html, /aria-label="归档：合成写作"[^>]*disabled/);
  }
  assert.doesNotMatch(row(idle), /disabled|查看进度/);
  assert.doesNotMatch(row({ ...idle, running: true }, true), /disabled|查看进度/);
});


function reviewMarkup(review: Parameters<typeof TaskLinkDialog>[0]['review']) {
  return renderToStaticMarkup(createElement(TaskLinkDialog, {
    review, onClose() {}, onRetry() {}, onHistory() {}, async onRestore() { assert.fail('opening a record never restores it'); },
  }));
}

test('archived history has a read-only preview of the original messages, with an explicit restore action', () => {
  assert.match(row(undefined, true), /只读查看已归档的记录/);
  const html = reviewMarkup({ id: 'old', status: 'archived', conversation: { title: '合成任务', messages: [
    { role: 'system', content: '内部指令' }, { role: 'user', content: '旧的原要求' },
    { role: 'assistant', content: '**原来的成果**', imageUrl: 'https://foreign.example/private' },
  ] } });
  assert.match(html, /已归档 · 只读查看/);
  assert.match(html, /旧的原要求/);
  assert.match(html, /<strong>原来的成果<\/strong>/);
  assert.match(html, />取消归档<\/button>/);
  assert.doesNotMatch(html, /内部指令|foreign.example|textarea|继续执行|重新运行|发送消息/);
});

test('an unavailable record and a transient network failure offer different next steps', () => {
  const missing = reviewMarkup({ id: 'old', status: 'unavailable' });
  assert.match(missing, /当前账号或工作空间/);
  assert.match(missing, /查看任务记录/);
  assert.doesNotMatch(missing, /重新查看|取消归档/);
  const failed = reviewMarkup({ id: 'old', status: 'error' });
  assert.match(failed, /重新查看/);
  assert.match(failed, /不会重新执行/);
});
