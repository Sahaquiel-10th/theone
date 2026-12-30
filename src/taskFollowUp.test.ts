import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {TaskTransferRail,presentationTransfers,visibleTransfers,transferRecoveryAction} from './TaskTransferRail';
import {FollowUpList} from './TaskRecordControls';
import {applyShelvedReminders,reminderFeedback,reminderTargets,shelveCapturedReminders,withTaskFollowUps,type TaskFollowUp} from './taskFollowUp';

const follow:TaskFollowUp={taskId:'task',id:'round-2',title:'读书会',state:'needs_input',disposition:'active',read:true,reported:true,updatedAt:'2026-12-17'};
const complete={id:'other',taskId:'other',title:'会议纪要',state:'completed'};
test('reading, delivery and a cached older round do not dismiss or duplicate an unresolved request',()=>{
  const old={...follow,id:'round-1',read:false,reported:false};
  const rows=withTaskFollowUps([old,follow,complete],[follow]);
  const visible=presentationTransfers(rows,new Set([follow.id]),[old]);
  assert.deepEqual(visible.map(v=>v.id),[follow.id,complete.id]);
  assert.equal(visible[0].followUp,true);
  assert.equal(transferRecoveryAction({...visible[0],state:'partial'}).label,'核对结果');
});
test('shelving leaves no old notice and preserves normal completions and live work',()=>{
  const running={...follow,id:'active',state:'running',reportable:false};
  const shelved={...follow,disposition:'shelved' as const};
  assert.deepEqual(visibleTransfers(withTaskFollowUps([{...follow,read:false,reported:false},complete],[shelved])),[complete]);
  assert.deepEqual(visibleTransfers(withTaskFollowUps([running,complete],[follow])),[running,complete]);
  assert.deepEqual(visibleTransfers(withTaskFollowUps([follow,complete],[])),[complete]);
});

test('a bulk dismissal captures all pending receipts beyond the four/five previews and no live or complete work',async()=>{
  const rows=Array.from({length:104},(_,i)=>({...follow,id:'r'+i,taskId:'t'+i}));
  const entries=visibleTransfers(withTaskFollowUps([complete,{...complete,id:'live',taskId:'t7',reportable:false,state:'running'}],rows));
  const targets=reminderTargets(entries);
  assert.equal(targets.length,103);
  assert(!targets.some(row=>['t7','other'].includes(row.taskId)));
  const calls:number[]=[];
  const result=await shelveCapturedReminders(targets,async items=>{
    calls.push(items.length);
    if(calls.length>1)throw new Error('lost response');
    return {ok:true,shelved:items.slice(1),skipped:1};
  });
  assert.deepEqual(calls,[100,3]);
  assert.equal(result.shelved.length,99);assert.equal(result.skipped,1);assert.equal(result.unconfirmed,3);
  const feedback=reminderFeedback(result);
  assert.ok(feedback.problem);assert.match(feedback.message,/已收起 99 条.*1 条状态有变.*3 条还没确认/);
  const newer=rows.map(row=>row.taskId==='t1'?{...row,id:'later'}:row);
  const updated=applyShelvedReminders(newer,result.shelved);
  assert.equal(updated.filter(row=>row.disposition==='shelved').length,98);
  assert.equal(updated.find(row=>row.taskId==='t1')?.disposition,'active');
  assert.equal(updated.find(row=>row.taskId==='t7')?.disposition,'active');
  assert.equal(updated.at(-1)?.disposition,'active');
});

test('only trustworthy, exact pair confirmations may dismiss a reminder',async()=>{
  const targets=[{taskId:'task',receiptId:'r1'},{taskId:'next',receiptId:'r2'}];
  for(const invalid of [{ok:false,shelved:targets,skipped:0},{ok:true,shelved:targets,skipped:1},
      {ok:true,shelved:[targets[0],targets[0]],skipped:0},{ok:true,shelved:[{taskId:'task',receiptId:'r2'}],skipped:1},null]){
    const result=await shelveCapturedReminders(targets,async()=>invalid);
    assert.deepEqual(result,{shelved:[],skipped:0,unconfirmed:2});
    assert.doesNotMatch(reminderFeedback(result).message,/已收起 2 条/);
  }
});

test('read pending cards still show the bulk action, and shelved items are findable separately in history',()=>{
  let requests=0;
  const active={...follow,title:'结构图'},shelved={...follow,id:'r3',taskId:'other',title:'讨论材料',disposition:'shelved' as const};
  const rail=renderToStaticMarkup(createElement(TaskTransferRail,{tasks:withTaskFollowUps([],[active,shelved]),busy:false,onOpen:()=>{},onReadAll:async()=>{},onShelveAll:()=>requests++}));
  assert.match(rail,/全部收起 · 1/);assert.doesNotMatch(rail,/全部标为已读|讨论材料/);assert.match(rail,/仍可在原对话查看进展/);
  const history=renderToStaticMarkup(createElement(FollowUpList,{items:[shelved,active],archiveFor:()=>undefined,onChange:async()=>{},onOpen:()=>{}}));
  assert.match(history,/等你处理 <span>1<\/span>.*结构图.*已收起的提醒 · 1.*讨论材料.*恢复提醒/);
  assert.equal(requests,0);
});
