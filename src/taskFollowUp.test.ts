import assert from 'node:assert/strict';
import test from 'node:test';
import {withTaskFollowUps,type TaskFollowUp} from './taskFollowUp';
import {presentationTransfers,visibleTransfers,transferRecoveryAction} from './TaskTransferRail';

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
