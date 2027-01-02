import assert from 'node:assert/strict';
import test from 'node:test';
import {executionUsageByTask} from './executionUsage.js';
import type {ExecutionTask,ModelUsageRecord} from './types.js';
import {publicUsageRecord} from './serializers.js';

const scope={workspaceId:'one',userId:'member'};
const task:ExecutionTask={...scope,id:'run-1',conversationId:'same',provider:'codex',status:'running',reportRound:1,sourceMessageId:'msg',deviceId:'key',instruction:'private',createdAt:'2026-12-01',updatedAt:'2026-12-18'};
const other:ExecutionTask={...task,id:'run-2',provider:'local_agent'};
function usage(part:Partial<ModelUsageRecord>={}):ModelUsageRecord{
  return {...scope,id:'row',conversationId:'same',activity:'codex_execution',status:'success',chargedMicros:100,costMicros:45,
    requestId:'shared',modelId:'private-model',inputTokens:1,outputTokens:2,totalTokens:3,source:'provider',createdAt:'2026-12-18',
    localExecution:{taskId:task.id,round:0},...part};
}

test('same-conversation tasks, owners, rounds and tool paths have isolated execution usage',()=>{
  const records=[
    usage({id:'compile',activity:'execution_compile',chargedMicros:7}),
    usage({id:'round-0'}),usage({id:'round-1',localExecution:{taskId:task.id,round:1}}),
    usage({id:'local',activity:'local_agent',localExecution:{taskId:other.id,round:0},chargedMicros:3}),
    usage({id:'different-user',userId:'another'}),
    usage({id:'different-space',workspaceId:'two'}),
    usage({id:'another-conversation',conversationId:'unrelated'}),
    usage({id:'legacy',localExecution:undefined}),usage({id:'unrelated',activity:'chat'}),
    usage({id:'wrong-tool',activity:'local_agent'}),usage({id:'codex-on-built-in',localExecution:{taskId:other.id,round:0}}),
    usage({id:'bad-round',localExecution:{taskId:task.id,round:-1}}),
    usage({id:'future',localExecution:{taskId:task.id,round:2}}),
    usage({id:'foreign-task',localExecution:{taskId:'not-owned',round:0}}),
  ];
  const snapshot=structuredClone(records);
  const summaries=executionUsageByTask({modelUsageRecords:records},scope,[task,other,{...task,id:'not-owned',userId:'another'}]);
  assert.equal(summaries.size,2);
  assert.deepEqual(summaries.get(task.id),{preparationCalls:1,executionCalls:2,pending:0,reviewing:0,released:0,unknown:0,settledMicros:207,gatewayThisRound:true});
  assert.deepEqual(summaries.get(other.id),{preparationCalls:0,executionCalls:1,pending:0,reviewing:0,released:0,unknown:0,settledMicros:3,gatewayThisRound:false});
  assert.equal(executionUsageByTask({modelUsageRecords:records},{...scope,userId:'another'},[task]).size,0);
  assert.deepEqual(records,snapshot);
  assert.doesNotMatch(JSON.stringify([...summaries.values()]),/private-model|costMicros|localExecution|shared|taskId|userId/);
  assert.equal('localExecution' in publicUsageRecord(records[1]),false);
});

test('hold, failed, waived and unresolved records are never counted as settled',()=>{
  const records=[
    usage({id:'a',status:'needs_review',chargedMicros:0,reservedMicros:600}),
    usage({id:'b',status:'pending',chargedMicros:0,reservedMicros:100}),
    usage({id:'c',status:'waived',chargedMicros:0,reservedMicros:0}),
    usage({id:'d',status:'failed',chargedMicros:0,reservedMicros:0}),
    usage({id:'e',chargedMicros:-1}),usage({id:'f',chargedMicros:undefined})
  ];
  const summary=()=>executionUsageByTask({modelUsageRecords:records},scope,[task]).get(task.id);
  assert.deepEqual(summary(),{preparationCalls:0,executionCalls:6,pending:1,reviewing:1,released:2,unknown:2,reservedMicros:700,gatewayThisRound:false});
  records[0]=usage({id:'a',chargedMicros:40});
  assert.equal(summary()?.settledMicros,40);
  assert.equal(summary()?.reservedMicros,100);
  assert.equal(summary()?.reviewing,0);
  assert.equal(summary()?.gatewayThisRound,false,'earlier billed round does not prove the resumed session is on the same channel');
});

test('an unbound historical call never becomes a zero bill or a charge for a neighbouring task',()=>{
  const old=usage({localExecution:undefined});
  assert.equal(executionUsageByTask({modelUsageRecords:[old]},scope,[task]).size,0);
  const summaries=executionUsageByTask({modelUsageRecords:[usage({activity:'execution_compile'})]},scope,[task,other]);
  assert.equal(summaries.get(task.id)?.gatewayThisRound,false);
  assert.equal(summaries.get(task.id)?.executionCalls,0);
  assert.equal(summaries.has(other.id),false);
});

test('a list of tasks only passes through the usage collection once',()=>{
  let scans=0;
  const db={get modelUsageRecords(){scans++;return [usage()];}};
  const tasks=Array.from({length:400},(_,i)=>({...task,id:'run-'+i}));
  assert.equal(executionUsageByTask(db,scope,tasks).size,1);
  assert.equal(scans,1);
});

test('only matching successful calls in this round show a frozen public work model name',()=>{
  const matching={localExecution:{taskId:task.id,round:1},modelNameSnapshot:'Astra'};
  const records=[
    usage({...matching}),usage({...matching,id:'b'}),
    usage({...matching,modelNameSnapshot:'Pending',status:'pending'}),
    usage({...matching,modelNameSnapshot:'Someone else',workspaceId:'elsewhere'}),
    usage({...matching,modelNameSnapshot:'Another member',userId:'other'}),
    usage({modelNameSnapshot:'Previous round'}),
  ];
  const s=executionUsageByTask({modelUsageRecords:records},scope,[task]).get(task.id);
  assert.deepEqual(s?.roundModelNames,['Astra']);
  assert.doesNotMatch(JSON.stringify(s),/private-model|Pending|Another|Someone|Previous/);
});
