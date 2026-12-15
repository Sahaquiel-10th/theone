import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { ConversationHistoryRow } from './ConversationHistoryRow';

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
