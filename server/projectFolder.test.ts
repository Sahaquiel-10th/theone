import assert from 'node:assert/strict';
import test from 'node:test';
import {WebSocket} from 'ws';
import {OneKeyPresence, executionTaskBinding} from './oneKeyPresence.js';
import {executionProjectKey, originalProjectTask, projectFolderCapability, projectFolderKey, projectStorageKey} from './projectFolder.js';
import {createLocalDeviceReadiness, folderRequestScope} from './localDeviceReadiness.js';
import {terminalReceiptCapability} from './executionTerminalReceipt.js';
import type {ExecutionTask,Database} from './types.js';

const scope={workspaceId:'space',userId:'member',deviceId:'key',installationId:'a'.repeat(32),projectId:'project1'};
const owner={workspaceId:scope.workspaceId,userId:scope.userId};
const targetName='/QA/project1';
const timestamp='2026-12-26T12:00:00.000Z';
function fixture(projects=true){
  const task:ExecutionTask={...scope,id:'task',conversationId:'chat',sourceMessageId:'input',provider:'codex',instruction:'synthetic',status:'queued',
    reportRound:1,providerThreadId:'thread',targetName,createdAt:timestamp,updatedAt:timestamp};
  const db={
    workspaceMembers:[{...owner,status:'active'}],users:[{id:scope.userId,enabled:true}],workspaces:[{id:scope.workspaceId,status:'active'}],
    conversations:[{...owner,id:'chat',folderId:scope.projectId}],conversationFolders:[{...owner,id:'project1'},{...owner,id:'project2'}],
    oneKeyDevices:[{...owner,id:scope.deviceId,status:'active'}],executionTasks:[task],
  } as unknown as Database;
  const frames:any[]=[];
  const presence=new OneKeyPresence({read:async()=>db,mutate:async(fn:(db:Database)=>void)=>fn(db)} as any);
  const socket={readyState:WebSocket.OPEN,send(payload:string,cb:()=>void){
    const frame=JSON.parse(payload);frames.push(frame);cb();
    if(frame.requestId)void (presence as any).message(socket,JSON.stringify({type:'local_ready',requestId:frame.requestId,taskId:frame.taskId,targetName}));
  }};
  (presence as any).sockets.set(scope.deviceId,socket);
  (presence as any).states.set(socket,{authenticated:true,deviceId:scope.deviceId,installationId:scope.installationId,
    capabilities:new Set(['local_configuration_v1','local_tools_v1','task_directory_binding_v1',terminalReceiptCapability,...(projects?[projectFolderCapability]:[])]),runtime:{platform:'macos'}});
  (presence as any).gatewayConfiguration=async()=>undefined;
  (presence as any).requireProof=async()=>{};
  return{task,db,presence,frames};
}

test('project folder scope never resolves by project ID alone or a browser path',()=>{
  const {db,task}=fixture(), key=projectStorageKey(scope);
  assert.equal(key,executionProjectKey(db,task));
  assert.equal(key,executionTaskBinding(task).projectKey);
  assert.match(key!,/^[0-9a-f]{64}$/);
  for(const patch of [{workspaceId:'other'},{userId:'other'},{deviceId:'other'},{installationId:'b'.repeat(32)},{projectId:'project2'}]){
    assert.notEqual(key,projectStorageKey({...scope,...patch}));
  }
  for(const patch of [{workspaceId:'other'},{userId:'other'},{projectId:'missing'},{projectId:''},{projectId:'/'},{installationId:'none'}]){
    assert.throws(()=>projectFolderKey(db,{...scope,...patch}));
  }
  for(const projectId of ['',{},'legacy/x',['a','b']])assert.throws(()=>folderRequestScope({query:{projectId},user:{id:scope.userId}} as any));
  db.conversations[0].folderId='project2';
  assert.throws(()=>executionProjectKey(db,task));
  assert.throws(()=>executionProjectKey(db,{...task,projectId:undefined}));
});

test('readiness inflight and cached results cannot cross from a project to another project or the default',async()=>{
  const token={},checker=createLocalDeviceReadiness({authorize:async()=>({busy:false}),connectionToken:()=>token,
    probeFolder:async s=>({targetName:s.projectId||'default'}),probeExecutor:async()=>({available:true,installedVersion:'1.0.0'})});
  for(const ids of [['project1','project2',undefined],[undefined,'project1','project2']]){
    const results=await Promise.all(ids.map(projectId=>checker.inspect({...scope,projectId})));
    assert.deepEqual(results.map(r=>r.folder.targetName),ids.map(id=>id||'default'));
  }
});

test('same project token is used by picker, Codex continuation, local tools and first launch before picker',async()=>{
  const {db,presence,frames}=fixture();
  const key=projectStorageKey(scope);
  assert.equal((await presence.localConfiguration(scope,false)).targetName,targetName);
  assert.equal(frames[0].projectKey,key);
  assert.equal(frames[0].change,false);
  await presence.prepareLocalExecution(scope.deviceId,'task',scope.installationId);
  assert.equal(frames[1].projectKey,key);
  assert.equal(frames[1].expectedRoot,targetName);
  await presence.continueExecution(scope.deviceId,'task','synth',scope.installationId);
  assert.equal(frames[2].projectKey,key);
  assert.equal(frames[2].taskBinding.projectKey,key);
  assert.equal(frames[2].taskBinding.providerThreadId,'thread');
  db.executionTasks[0].status='completed';
  await presence.localConfiguration(scope,true);
  assert.equal(frames[3].projectKey,key);
  assert.equal(frames[3].change,true);
  const first=fixture();
  Object.assign(first.task,{providerThreadId:undefined,targetName:undefined,reportRound:0});
  await first.presence.startExecution(scope.deviceId,'task','synth',scope.installationId);
  assert.equal(first.frames[0].taskBinding,undefined);
  assert.equal(first.frames[0].projectKey,key);
});

test('unavailable, moved or foreign projects and old launchers never receive the Key-wide command instead',async()=>{
  for(const state of ['old','removed','moved','foreign','other workspace','disabled','revoked']){
    const {db,presence,frames}=fixture(state!=='old');
    if(state==='removed')db.conversationFolders=[];
    if(state==='disabled')db.users[0].enabled=false;
    if(state==='revoked')db.workspaceMembers[0].status='disabled';
    if(state==='moved')db.conversations[0].folderId='project2';
    if(state==='foreign')db.conversationFolders[0].userId='other';
    if(state==='other workspace')db.conversationFolders[0].workspaceId='other';
    if(state!=='moved')await assert.rejects(()=>presence.localConfiguration(scope,false));
    await assert.rejects(()=>presence.continueExecution(scope.deviceId,'task','synth',scope.installationId));
    await assert.rejects(()=>presence.prepareLocalExecution(scope.deviceId,'task',scope.installationId));
    assert.deepEqual(frames,[]);
  }
});

test('a pre-existing folder needs a grant for the exact historical root before first continuation',()=>{
  const {task,db}=fixture();
  delete task.projectId;
  assert.throws(()=>executionProjectKey(db,task),'unbound legacy jobs must not get Key-wide dispatch');
  const original=originalProjectTask(db,task);
  assert.equal(original.projectId,scope.projectId);
  assert.equal(original.targetName,task.targetName);
  assert.equal(original.providerThreadId,task.providerThreadId);
  assert.equal(task.projectId,undefined);
  assert.equal(executionTaskBinding(original).projectKey,projectStorageKey(scope));
  db.conversationFolders[0].userId='other';
  assert.throws(()=>originalProjectTask(db,task));
});

test('a project switch cannot redirect the request to another project or a global directory',async()=>{
  const {checkExpectedProject}=await import('./projectFolder.js');
  checkExpectedProject('a','a');
  checkExpectedProject(undefined,null);
  assert.throws(()=>checkExpectedProject('b','a'));
  assert.throws(()=>checkExpectedProject(undefined,'a'));
  assert.throws(()=>checkExpectedProject('b',null));
});

test('a continued local turn is searchable in its own conversation exactly once, never in another member or space',async()=>{
  const {saveExecutionFollowUp}=await import('./executionService.js');
  const {db,task}=fixture();
  db.messages=[];db.conversations[0].messages=[];
  saveExecutionFollowUp(db,task,'再核对附件',timestamp);
  saveExecutionFollowUp(db,task,'再核对附件',timestamp);
  assert.equal(db.messages.length,1);
  assert.equal(db.conversations[0].messages[0].content,'再核对附件');
  assert.throws(()=>saveExecutionFollowUp(db,task,'换成另一件事',timestamp));
  assert.throws(()=>saveExecutionFollowUp(db,{...task,workspaceId:'wrong'},'a',timestamp));
  assert.throws(()=>saveExecutionFollowUp(db,{...task,userId:'wrong'},'a',timestamp));
  assert.equal(db.messages.length,1);
});
