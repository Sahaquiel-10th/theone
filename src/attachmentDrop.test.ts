import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement, type DragEvent } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { droppedAttachments, hasDraggedFiles, useAttachmentDrop } from './attachmentDrop';

const files = [new File(['a'], '采购清单.XLSX'), new File(['b'], '规格说明.txt')];
const extensions = ['xlsx', 'txt'];
function transfer(entries: File[] = files, items: unknown[] = [], types = ['Files']) {
  return { files: entries, items, types } as unknown as DataTransfer;
}

test('protected drag announces Files without exposing bytes, text and URL drags remain native', () => {
  assert.ok(hasDraggedFiles(transfer([])));
  assert.ok(hasDraggedFiles(transfer([], [{kind: 'file'}], [])));
  assert.equal(hasDraggedFiles(transfer([], [{kind: 'string'}], ['text/plain', 'text/uri-list'])), false);
  assert.equal(hasDraggedFiles(null), false);
});

test('multi-file drop uses the browser order once and falls back to file items', () => {
  const items = files.map(file => ({kind: 'file', getAsFile: () => file}));
  for (const data of [transfer(files, items), transfer([], items)]) {
    const result = droppedAttachments(data, extensions);
    assert.ok('files' in result);
    assert.equal(result.files.length, 2);
    assert.equal(result.files[0], files[0]);
    assert.equal(result.files[1], files[1]);
  }
});

test('a folder, unreadable item, empty or unsupported file rejects the entire batch', () => {
  const items = [{kind: 'file'}, {kind: 'file', webkitGetAsEntry: () => ({isDirectory: true})}];
  const folder = droppedAttachments(transfer(files, items), extensions);
  assert.ok('error' in folder && folder.error.includes('文件夹'));
  for (const data of [
    transfer([], [{kind: 'file', getAsFile: () => null}]),
    transfer(files, [...items.slice(0,1), {kind: 'file'}, {kind: 'file'}]),
    transfer([...files, new File([], '空白.txt')]),
    transfer([...files, new File(['a'], '报表.xlsx.exe')]),
  ]) assert.ok('error' in droppedAttachments(data, extensions));
});

test('only file events from the current composer can reach the upload callback; disabled composers refuse them', () => {
  const uploads: File[][] = [], errors: string[] = [];
  function bind(reason: string) {
    let handlers!: ReturnType<typeof useAttachmentDrop>['handlers'];
    function Composer() {
      handlers = useAttachmentDrop('owner/workspace/current-chat', reason, extensions,
        batch => uploads.push(batch), error => errors.push(error)).handlers;
      return null;
    }
    renderToStaticMarkup(createElement(Composer));
    return handlers;
  }
  function drop(reason: string, dataTransfer: DataTransfer, inside = true) {
    let prevented = false;
    bind(reason).onDrop({dataTransfer, currentTarget: {contains: () => inside},
      preventDefault: () => {prevented = true;}} as unknown as DragEvent<HTMLElement>);
    return prevented;
  }
  assert.equal(drop('', transfer([], [], ['text/plain'])), false);
  assert.equal(drop('', transfer(), false), false);
  assert.equal(drop('请等待上次上传', transfer()), true);
  assert.deepEqual(errors, ['请等待上次上传']);
  assert.equal(uploads.length, 0);
  assert.equal(drop('', transfer()), true);
  assert.deepEqual(uploads, [files]);
});
