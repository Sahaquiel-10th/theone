import assert from 'node:assert/strict';
import test from 'node:test';
import {WebSocket} from 'ws';
import {OneKeyPresence,executionTaskBinding} from './oneKeyPresence.js';
import {ExecutionRoundChangedError} from './executionService.js';
import {executionConnectors} from './connectors/execution.js';
import {terminalReceiptCapability} from './executionTerminalReceipt.js';

const installationId='a'.repeat(32);
const task={id:'task-a',workspaceId:'workspace-a',userId:'user-a',deviceId:'device-a',installationId,
  status:'queued',targetName:'/synthetic/original',providerThreadId:'thread-original',reportRound:2};
function fixture(capabilities=['task_directory_binding_v1']){
  const db={oneKeyDevices:[{id:task.deviceId,workspaceId:task.workspaceId,userId:task.userId,status:'active'}],executionTasks:[{...task}]};
  const presence=new OneKeyPresence({read:async()=>db,mutate:async(fn:(database:typeof db)=>unknown)=>fn(db)} as any),frames:any[]=[];
  const socket={readyState:WebSocket.OPEN,send(payload:string,callback:(e?:Error)=>void){frames.push(JSON.parse(payload));callback();}};
  (presence as any).sockets.set(task.deviceId,socket);
  (presence as any).states.set(socket,{authenticated:true,installationId,capabilities:new Set(capabilities),runtime:{platform:'macos'}});
  (presence as any).gatewayConfiguration=async()=>undefined;
  return{db,presence,socket,frames};
}
test('proposal execution attaches private excerpts only to an authorized gateway frame, never the attempt record',async()=>{
 const f=fixture(['task_directory_binding_v1',terminalReceiptCapability]);
 const stored=f.db.executionTasks[0];
 Object.assign(stored,{provider:'codex',proposal:{round:2,path:'synthetic.html'},instruction:'saved'});
 let attachments=0;
 const handoff={instruction:'saved',attach(){attachments++;return 'saved plus synthetic private excerpt';}};
 const start=()=>f.presence.startExecution(task.deviceId,task.id,'saved',installationId,2,handoff);
 await assert.rejects(start,/个人账号/);assert.equal(attachments,0);
 (f.presence as any).gatewayConfiguration=async()=>({enabled:true});
 await assert.rejects(()=>f.presence.startExecution(task.deviceId,task.id,'saved',installationId,2),/个人账号/);
 assert.equal(f.frames.length,0);
 await start();
 assert.equal(attachments,1);
 assert.equal(f.frames[0].instruction,'saved plus synthetic private excerpt');
 assert.ok(f.frames[0].attemptId);
 assert.doesNotMatch(JSON.stringify(f.db),/private excerpt/);
});
test('server task binding is a whitelist of exact durable owner, original folder and original thread',()=>{
  assert.deepEqual(executionTaskBinding({...task,gatewayToken:'must-not-leak',instruction:'private-content'} as any,true),
    {workspaceId:task.workspaceId,userId:task.userId,deviceId:task.deviceId,installationId,taskId:task.id,targetName:task.targetName,providerThreadId:task.providerThreadId});
  for(const patch of [{targetName:''},{targetName:'/bad\npath'},{providerThreadId:undefined},{providerThreadId:'bad thread'},{installationId:'other'}]){
    assert.throws(()=>executionTaskBinding({...task,...patch} as any,true),/原任务.*绑定/);
  }
});
test('continuation after resident restart sends persisted root/thread, not current settings',async()=>{
  const f=fixture();await f.presence.continueExecution(task.deviceId,task.id,'only continuation',installationId);
  assert.equal(f.frames.length,1);assert.deepEqual(f.frames[0].taskBinding,executionTaskBinding(task as any,true));
  assert.equal(f.frames[0].round,2);
});
for(const action of ['start','continue'] as const){
  const round=action==='start'?0:2;
  test(`an outdated ${action} cannot assign its instruction to a new round on either adapter`,async()=>{
    const f=fixture(),calls:string[]=[];
    const adapters=executionConnectors(f.presence,{start(){calls.push('local');},async cancel(){}});
    const current={...task,reportRound:round+1,instruction:'new instruction'};
    f.db.executionTasks[0].reportRound=current.reportRound;
    for(const adapter of adapters){
      await assert.rejects(adapter.dispatch(action,{...current,provider:adapter.provider} as any,'old follow-up',round),ExecutionRoundChangedError);
    }
    assert.deepEqual(calls,[]);
    assert.deepEqual(f.frames,[]);
  });

  test(`Codex ${action} rejects a changed round before gateway preparation and again before sending to older launchers`,async()=>{
    for(const changed of ['before','during'] as const){
      const f=fixture(),stored=f.db.executionTasks[0];
      let prepared=0;
      stored.reportRound=changed==='before'?round+1:round;
      (f.presence as any).gatewayConfiguration=async()=>{prepared++;stored.reportRound=round+1;};
      const method=action==='start'?'startExecution':'continueExecution';
      await assert.rejects(f.presence[method](task.deviceId,task.id,'old request',installationId,round),ExecutionRoundChangedError);
      assert.equal(prepared,changed==='before'?0:1);
      assert.deepEqual(f.frames,[]);
      assert.equal(stored.status,'queued');
    }
  });
}

test('unbound or unsupported continuation never issues a local execution',async()=>{
  for(const patch of [{targetName:''},{providerThreadId:''}]){
    const f=fixture();Object.assign(f.db.executionTasks[0],patch);
    await assert.rejects(()=>f.presence.continueExecution(task.deviceId,task.id,'continue',installationId),/原任务.*绑定/);
    assert.equal(f.frames.length,0);
  }
  const old=fixture([]);await assert.rejects(()=>old.presence.continueExecution(task.deviceId,task.id,'continue',installationId),/升级/);assert.equal(old.frames.length,0);
  const foreign=fixture();foreign.db.executionTasks[0].workspaceId='foreign';
  await assert.rejects(()=>foreign.presence.continueExecution(task.deviceId,task.id,'continue',installationId),/不属于/);assert.equal(foreign.frames.length,0);
});
test('readiness capabilities belong to the exact currently authenticated installation only',()=>{
  const f=fixture(['task_directory_binding_v1','static_preview_v1']);
  assert.deepEqual(f.presence.readinessMetadata(task.deviceId,installationId),{platform:'macos',capabilities:{staticPreview:true,taskDirectoryBinding:true}});
  assert.deepEqual(f.presence.readinessMetadata(task.deviceId,'b'.repeat(32)),{platform:'unknown',capabilities:{staticPreview:false,taskDirectoryBinding:false}});
  (f.presence as any).states.get(f.socket).authenticated=false;
  assert.deepEqual(f.presence.readinessMetadata(task.deviceId,installationId),{platform:'unknown',capabilities:{staticPreview:false,taskDirectoryBinding:false}});
});

test('a changed thread during gateway preparation never receives a continuation or an attempt',async()=>{
  for(const capabilities of [['task_directory_binding_v1'],['task_directory_binding_v1',terminalReceiptCapability]]){
    const f=fixture(capabilities);
    (f.presence as any).gatewayConfiguration=async()=>{f.db.executionTasks[0].providerThreadId='another-thread';};
    await assert.rejects(()=>f.presence.continueExecution(task.deviceId,task.id,'stay here',installationId,2),/原会话/);
    assert.equal(f.frames.length,0);
    assert.equal('deliveryAttempt' in f.db.executionTasks[0],false);
  }
});
