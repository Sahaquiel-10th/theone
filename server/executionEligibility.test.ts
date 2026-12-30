import test from 'node:test';
import assert from 'node:assert/strict';
import {continuationEligibility,ExecutionContinuationError,prepareExecutionContinuation} from './executionEligibility.js';
import {ExecutionRoundChangedError,publicExecutionTask,saveExecutionFollowUp,saveExecutionReceipt,executionReceipts} from './executionService.js';
import {executionCanContinue,executionContinuationHint,executionContinuationRequest,executionRecovery,executionRoundAnchor} from '../src/executionRecovery.js';
import type {Database,ExecutionTask} from './types.js';
import type {LocalDeviceReadiness} from '../src/localDeviceReadiness.js';

const owner={workspaceId:'space',userId:'user'};
const scope={...owner,deviceId:'key',installationId:'a'.repeat(32)};
const targetName='/test/folder';
const timestamp='2026-12-30T12:00:00Z';
const ready:LocalDeviceReadiness={checkedAt:timestamp,connected:true,ready:true,reason:'ready',folder:{state:'ready',targetName},executor:{state:'ready'}};
function setup(){
  const task:ExecutionTask={...scope,id:'local',status:'failed',sourceMessageId:'first',provider:'codex',targetName,
    providerThreadId:'original-thread_1',reportRound:1,conversationId:'chat',projectId:'project',instruction:'synthetic',
    createdAt:timestamp,updatedAt:timestamp};
  const db={workspaceMembers:[{...owner,status:'active'}],users:[{id:owner.userId,enabled:true}],workspaces:[{id:owner.workspaceId,status:'active'}],
    conversations:[{...owner,id:'chat',folderId:'project',messages:[]}],conversationFolders:[{...owner,id:'project'},{...owner,id:'other-project'}],
    oneKeyDevices:[{...owner,id:scope.deviceId,status:'active'}],executionTasks:[task],executionEvents:[],messages:[]} as unknown as Database;
  const socket={};
  const presence={readinessBusy:()=>false,readinessConnectionToken:():object|undefined=>socket,supportsLocalAgent:()=>true,supportsCodex:()=>true,
    readinessMetadata:()=>({platform:'macos' as const,capabilities:{taskDirectoryBinding:true,staticPreview:false}})};
  function prepare(){return prepareExecutionContinuation(db,task,scope,presence,1);}
  function publicView(){return {...publicExecutionTask(task,scope),continuationIssue:continuationEligibility(db,task,scope,presence).issue};}
  return {db,task,presence,prepare,publicView};
}

test('no absent, malformed or replaced Codex thread ever begins a follow-up',()=>{
  for(const providerThreadId of [undefined,'',' ','a/b','a:b','x'.repeat(201),'x\n']){
    const {task,prepare,publicView,db}=setup();
    task.providerThreadId=providerThreadId;
    const view=publicView();
    assert.equal(view.continuationIssue,'thread');
    assert.equal(executionCanContinue(view),false);
    assert.equal(executionRecovery(view)?.canContinue,false);
    assert.match(executionContinuationHint(view)!,/Codex.*核对/);
    assert.equal(executionContinuationRequest(view,'op','接着完成'),undefined);
    const before=structuredClone(db);
    assert.throws(prepare,ExecutionContinuationError);
    assert.deepEqual(db,before);
  }
  const {task,prepare,db,publicView}=setup();
  task.provider='local_agent';task.providerThreadId=undefined;
  assert.equal(executionCanContinue(publicView()),true);
  assert.equal(prepare().assertCurrent(db,ready),task);
});

test('eligibility is scoped to the exact installation, Key, conversation, folder and authenticated socket',()=>{
  for(const patch of [{userId:'other'},{workspaceId:'other'},{installationId:'b'.repeat(32)},{installationId:undefined},
    {deviceId:'other'},{conversationId:'another-chat'},{projectId:'other-project'},{targetName:' '},
    {executionSafetyHold:'command_unconfirmed'},{status:'running'},
    {deliveryAttempt:{id:'wait',round:1},transportInterruption:{attemptId:'wait',round:1}}]){
    const {task,prepare,publicView}=setup();
    Object.assign(task,patch);
    assert.equal(executionCanContinue(publicView()),false);
    assert.throws(prepare,ExecutionContinuationError);
  }
  const {presence,prepare,publicView}=setup();
  presence.supportsCodex=()=>false;
  assert.equal(publicView().continuationIssue,'upgrade');
  assert.throws(prepare,ExecutionContinuationError);
  presence.readinessConnectionToken=()=>undefined;
  assert.equal(publicView().continuationIssue,'offline');
  assert.throws(prepare,ExecutionContinuationError);
});

test('checks are repeated after a native probe and at mutation even on a shared in-memory DB',()=>{
  for(const patch of [{sourceMessageId:'new-input'},{reportRound:2},{providerThreadId:'new-thread'},
    {targetName:'/test/other'},{installationId:'b'.repeat(32)},{deviceId:'other'},{workspaceId:'other'},
    {userId:'other'},{provider:'local_agent'},{status:'running'}]){
    const {db,task,prepare}=setup(),guard=prepare();
    assert.equal(guard.assertCurrent(db,ready),task);
    Object.assign(task,patch);
    assert.throws(()=>guard.assertCurrent(db,ready),e=>e instanceof ExecutionContinuationError||e instanceof ExecutionRoundChangedError);
  }
  const {db,presence,prepare}=setup(),guard=prepare();
  assert.throws(()=>guard.assertCurrent(db,{...ready,folder:{state:'ready',targetName:targetName+'2'}}),ExecutionContinuationError);
  presence.readinessConnectionToken=()=>({});
  assert.throws(()=>guard.assertCurrent(db,ready),ExecutionContinuationError);
  db.conversations[0].archived=true;
  assert.throws(prepare,ExecutionContinuationError);
});

test('each round keeps its own input, full partial answer and recovered receipt, without expanding model context',()=>{
  const {db,task,publicView}=setup();
  assert.equal(executionRoundAnchor(publicView(),0).inputMessageId,'first');
  saveExecutionFollowUp(db,task,'finish the rest',timestamp);
  task.finalResponse='partial result '+'x'.repeat(7000)+' last useful line';
  saveExecutionReceipt(db,task);saveExecutionReceipt(db,task);
  const view=publicView();
  assert.equal(view.roundInputMessageId,db.messages[0].id);
  assert.equal(view.roundReceiptMessageId,db.messages[1].id);
  assert.equal(db.messages.length,2);
  assert.ok(db.messages[1].content.endsWith(' last useful line'));
  assert.equal(executionReceipts(db,owner.workspaceId,owner.userId,'chat')[0].content.length,6000);
  assert.deepEqual(executionReceipts(db,'other',owner.userId,'chat'),[]);
  task.terminalReceipt={id:'private-id',hash:'private-hash',attemptId:'private-attempt',round:1,receivedAt:timestamp,
    outcome:'failed',disposition:'accepted',receiptMessageId:view.roundReceiptMessageId+'_recovery_'+'a'.repeat(24)};
  const recovered=publicView();
  assert.equal(executionRoundAnchor(recovered).receiptMessageId,task.terminalReceipt.receiptMessageId);
  assert.equal(executionRoundAnchor(recovered,0).receiptMessageId,'execution_receipt_local_0');
  assert.doesNotMatch(JSON.stringify(recovered),/private-/);
  task.terminalReceipt.receiptMessageId='execution_receipt_another_1';
  assert.equal(publicView().roundReceiptMessageId,view.roundReceiptMessageId);
});
