import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ExecutionUsage,codexProgress,codexRunning,type ExecutionUsageSummary} from './ExecutionUsage';

const active={status:'running',provider:'codex' as const,startedAt:'2026-12-18T00:00:00Z'};
const base:ExecutionUsageSummary={preparationCalls:1,executionCalls:2,pending:0,reviewing:0,released:0,unknown:0,gatewayThisRound:false};

test('Codex progress needs actual startup in this round and never labels the built-in tool',()=>{
  assert.ok(codexRunning({...active,activity:[{kind:'command',text:'正在处理'}]}));
  assert.equal(codexRunning({...active,provider:'local_agent'}),false);
  assert.equal(codexRunning({...active,status:'queued'}),false);
  assert.equal(codexRunning({...active,startedAt:undefined}),false);
  assert.equal(codexProgress(active),'ONE 要调用 Codex 了哟');
  for(const status of ['queued','selecting_target','failed','completed','cancelled'])assert.equal(codexProgress({...active,status}),undefined);
  for(const startedAt of [undefined,'','invalid'])assert.equal(codexProgress({...active,startedAt}),undefined);
  assert.equal(codexProgress({...active,provider:'local_agent'}),undefined);
  for(const kind of ['command','file_change','message','error']){
    const activity=[{kind,text:'第一条工作反馈'},{kind:'status',text:'Codex 会话已建立'}];
    assert.equal(codexProgress({...active,activity}),undefined);
  }
  assert.equal(codexProgress(undefined),undefined);
});

test('the local breakdown is readable, separates held power, and discloses ONE only after a gateway call',()=>{
  const render=(usage?:ExecutionUsageSummary,provider:'codex'|'local_agent'='codex')=>renderToStaticMarkup(
    createElement(ExecutionUsage,{task:{...active,provider,executionUsage:usage}}));
  const paid=render({...base,settledMicros:12,reservedMicros:600,reviewing:1,gatewayThisRound:true});
  assert.match(paid,/已结算 0\.000012 电力，1 次待核对/);
  assert.match(paid,/暂时预留 0\.0006 电力/);
  assert.match(paid,/本轮 Codex 通过 ONE 计费/);
  assert.match(paid,/整理执行要求 1 次/);
  assert.match(paid,/调用模型 2 次/);
  assert.doesNotMatch(paid,/0\.000612/);
  const pending=render({...base,pending:1,reservedMicros:880});
  assert.match(pending,/1 次结算中/);
  assert.doesNotMatch(pending,/已结算 0 |通过 ONE 计费/);
  const unknown=render();
  assert.match(unknown,/暂无可核实/);
  assert.doesNotMatch(unknown,/已结算|0 电力|通过 ONE 计费/);
  assert.doesNotMatch(render({...base,settledMicros:400},'local_agent'),/Codex/);
});

test('the work model appears inside the bill details only for an actual execution call',()=>{
  const render=(gatewayThisRound:boolean)=>renderToStaticMarkup(createElement(ExecutionUsage,
    {task:{...active,executionUsage:{...base,gatewayThisRound,roundModelNames:['Astra']}}}));
  assert.match(render(true),/<\/summary>.*本轮使用 Astra/);
  assert.doesNotMatch(render(false),/Astra/);
});
