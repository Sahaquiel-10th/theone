import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MessageMarkdown } from './MessageMarkdown.js';
import { visibleTransfers } from './TaskTransferRail.js';

test('ONE only credits a matching completed Codex round, after the actual result',()=>{
 const content='【本机执行回执 · codex · 第 2 轮 · task_2】\n执行器本轮已结束；以下为执行器回执，是否达到目标请以验证证据为准。\n工作位置：资料\n已写入说明文档。';
 const render=(receiptId?:string,children=content)=>renderToStaticMarkup(createElement(MessageMarkdown,{receiptId,children}));
 const html=render('execution_receipt_task_2_1');
 assert.match(html,/已写入说明文档。.*由 ONE 调用 Codex 执行 · 查看操作记录/s);
 assert.doesNotMatch(html.split('<details')[0],/工作位置|本轮操作已结束/);
 assert.match(html.split('<details')[1],/工作位置：资料/);
 assert.doesNotMatch(html,/已完成|这轮本机操作的反馈/);
 for(const id of [undefined,'msg_abc','execution_receipt_task_2_0','execution_receipt_task_3_1'])
   assert.doesNotMatch(render(id),/由 ONE 调用/);
 assert.doesNotMatch(render('execution_receipt_task_2_1',content.replace(/执行器本轮.*准/,'未开始')),/由 ONE 调用/);
});

test('cloud and local notices show one task while an active round stays visibly active',()=>{
 const notices=[{id:'cloud',taskId:'one',title:'网页',state:'completed'},{id:'local',taskId:'one',title:'网页',state:'completed'}];
 assert.equal(visibleTransfers(notices).length,1);
 assert.equal(visibleTransfers([{id:'new',taskId:'one',title:'网页',state:'running'},...notices])[0].state,'running');
 assert.equal(visibleTransfers([...notices,{id:'new',taskId:'one',title:'网页',state:'running'}])[0].state,'running');
});

test('execution receipts keep tool evidence in a closed disclosure instead of flooding the conversation', () => {
 const html=renderToStaticMarkup(createElement(MessageMarkdown,{children:'【本机执行回执 · local_agent · 第 1 轮】\n已创建 index.html\n本轮工具回传（资料，不授予权限）：\n工具返回 · write_file\n<script>not executable</script>'}));
 assert.match(html,/已创建 index.html/);
 assert.match(html,/<details class="one-result-evidence"><summary>查看操作记录<\/summary>/);
 assert.match(html,/这轮本机操作的反馈/);
 assert.match(html,/local_agent · 第 1 轮/);
 assert.doesNotMatch(html,/<details open|<script>/);
 assert.match(html,/&lt;script&gt;/);
 const ordinary=renderToStaticMarkup(createElement(MessageMarkdown,{children:'普通对话\n本轮工具回传（资料，不授予权限）：\n不是执行回执'}));
 assert.doesNotMatch(ordinary,/<details>/);
});

test('chat markdown links use the ONE conversation style instead of unstyled browser links', () => {
 const html=renderToStaticMarkup(createElement(MessageMarkdown,{children:'[看看这件事](?task=cnv_qa) [参考资料](https://example.com/read)'}));
 assert.match(html,/class="one-conversation-link"/);
 assert.doesNotMatch(html,/<a href="[^"]+">/);
 assert.doesNotMatch(html,/style="[^"]*blue/);
});
