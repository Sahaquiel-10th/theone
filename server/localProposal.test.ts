import test from 'node:test';
import assert from 'node:assert/strict';
import {WebSocket} from 'ws';
import type {Database,ExecutionTask} from './types.js';
import type {Store} from './db.js';
import {OneKeyPresence} from './oneKeyPresence.js';
import {publicExecutionTask,saveExecutionReceipt} from './executionService.js';
import {pendingTaskResults,markTaskResultsReported} from './taskResultInbox.js';
import {newProposal,proposalRequirements,proposalCanCheck,parseProposalEvidence} from './localProposal.js';
import {reviewProposal} from './localProposalRoutes.js';
import {personalMethodCandidates,savePersonalMethod} from './personalMethods.js';

const owner={workspaceId:'space',userId:'owner',deviceId:'key',installationId:'1'.repeat(32)};
const at=new Date().toISOString(),digest='b'.repeat(64);
function sample(){
 const plan=newProposal();plan.source={id:'private-connection',binding:'invisible-binding'};
 const t:ExecutionTask={...owner,id:'test-exec',provider:'codex',conversationId:'task',sourceMessageId:'req',
   status:'completed',instruction:'private-brief',targetName:'/local/private-work',providerThreadId:'thr-1',proposal:plan,reportRound:0,
   finalResponse:'已生成网页，请查看。',createdAt:at,updatedAt:at,completedAt:at,
   deliveryAttempt:{round:0,id:'attempt',issuedAt:at},terminalReceipt:{round:0,id:'terminal',attemptId:'attempt',hash:'receipt-hash',outcome:'completed',receivedAt:at,disposition:'accepted'}};
 const input={id:'req',role:'user',content:'为蓝叶客户制作园区合作提案网页，按 320000 元对照三档合作。',createdAt:at};
 const db={users:[{id:owner.userId,enabled:true}],workspaces:[{id:owner.workspaceId,status:'active'}],workspaceMembers:[{...owner,role:'member'}],
   oneKeyDevices:[{...owner,id:owner.deviceId,status:'active'}],executionTasks:[t],executionEvents:[],chatOperations:[],attachments:[],
   conversations:[{...owner,id:'task',title:'提案',messages:[input],updatedAt:at,createdAt:at,archived:false}],
   messages:[{...owner,...input,conversationId:'task'}]} as unknown as Database;
 db.conversations.push({...db.conversations[0],id:'main',coordinatorMain:true,messages:[{id:'main-first',role:'assistant',content:'请核对方案',createdAt:at}]});
 saveExecutionReceipt(db,t);
 const store:Store={read:async()=>db,mutate:async fn=>fn(db)};
 const evidence=JSON.stringify({path:plan.path,title:'示例园区项目',amountGroups:3,digest,layout:true,links:true,print:true});
 let calls=0;
 const inspector={inspectProposal:async()=>{calls++;return evidence;}};
 const review=()=>reviewProposal(store,inspector,owner,t.id,0,false);
 return {db,t,plan,evidence,review,store,inspector,calls:()=>calls};
}
test('a terminal receipt alone is not a delivery; successful read-back gives exactly one result and a reusable private method',async()=>{
 const {db,t,plan,review,calls}=sample();
 assert.match(proposalRequirements(plan),new RegExp(plan.path));
 assert.ok(proposalCanCheck(t));
 const initial=pendingTaskResults(db,owner)[0];
 assert.equal(initial.outcome,'needs_input');assert.match(initial.brief??'',/核对/);
 assert.deepEqual(personalMethodCandidates(db,owner,'task').candidates,[]);
 markTaskResultsReported(db,owner,{ids:[initial.id],assistantMessageId:'main-first'});
 assert.equal((await review()).status,'checked');assert.equal((await review()).status,'checked');
 assert.equal(calls(),1);assert.equal(t.proposal?.checks.length,1);
 const [final]=pendingTaskResults(db,owner);assert.notEqual(final.id,initial.id);
 assert.equal(final.outcome,'returned');assert.match(final.brief??'',/示例园区项目/);
 assert.equal(final.resultMessageId,'execution_proposal_test-exec_0');
 const [candidate]=personalMethodCandidates(db,owner,'task').candidates;
 const request={taskId:'task',version:candidate.version,messageId:candidate.messageId};
 const first=savePersonalMethod(db,owner,request);
 assert.equal(first.created,true);assert.equal(savePersonalMethod(db,owner,request).created,false);
 assert.doesNotMatch(JSON.stringify(first.method),/蓝叶|320000|private-work|示例园区项目|private-brief|private-connection/);
 const view=publicExecutionTask(t,owner);
 assert.equal(view.proposal?.title,'示例园区项目');
 assert.doesNotMatch(JSON.stringify(view),/invisible-binding|private-connection|receipt-hash|private-brief|bbbbbbbbbb/);
 assert.equal(publicExecutionTask(t,{...owner,installationId:'x'}).proposal?.sameDevice,false);
});
test('proposal verification rejects a stale page, other workspace, other user, device or installation before any local access',async()=>{
 const f=sample();
 for(const scope of [{...owner,userId:'other'},{...owner,workspaceId:'other'},{...owner,deviceId:'other'},{...owner,installationId:'other'}]){
  assert.ok((await reviewProposal(f.store,f.inspector,scope,f.t.id,0,false)).error);
 }
 for(const round of [1,-1,0.1,NaN,'0',undefined])assert.ok((await reviewProposal(f.store,f.inspector,owner,f.t.id,round,false)).error);
 assert.ok((await reviewProposal(f.store,f.inspector,owner,f.t.id,0,true)).error);
 assert.equal(f.calls(),0);
});
test('an out-of-order response, withdrawn membership or different artifact cannot record a success',async()=>{
 for(const change of ['round','directory','member','key','changed path','digest','receipt','old file']){
   const {store,t,db,evidence}=sample();
   const result=await reviewProposal(store,{inspectProposal:async()=>{
    if(change==='round')t.reportRound=1;
    if(change==='directory')t.targetName='/other';
    if(change==='member')db.workspaceMembers[0].status='disabled';
    if(change==='key')db.oneKeyDevices[0].status='revoked';
    if(change==='receipt')t.terminalReceipt!.hash='different';
    if(change==='changed path')t.proposal!.path=newProposal().path;
    if(change==='digest')return evidence.replace(digest,'');
    if(change==='old file')return evidence.replace(t.proposal!.path,'old.html');
    return evidence;
   }},owner,t.id,0,false);
   assert.ok(result.error,change);assert.deepEqual(t.proposal!.checks,[]);
 }
});
test('all material checks must pass, and a repeated check never needs another completion',async()=>{
 const f=sample(),raw=JSON.parse(f.evidence);
 for(const value of [{amountGroups:-1},{layout:false},{print:false},{links:false},{title:' '},{title:'<tag>'},{digest:'a'}])
  assert.equal(parseProposalEvidence(JSON.stringify({...raw,...value}),raw.path),undefined);
 for(const patch of [{status:'failed'},{executionSafetyHold:'launcher_interrupted'},{finalResponse:'尚未完成'},{deliveryAttempt:undefined},{terminalReceipt:undefined}] as Partial<ExecutionTask>[])
  assert.equal(proposalCanCheck({...f.t,...patch}),false);
 const result=await reviewProposal(f.store,{inspectProposal:async()=>{throw new Error('proposal_amount')}},owner,f.t.id,0,false);
 assert.match(result.error!,/合计/);assert.equal(f.t.proposal!.checks.length,0);
 assert.equal((await f.review()).status,'checked');
 assert.equal(f.t.proposal!.issue,undefined);assert.equal(f.db.executionTasks.length,1);
});
test('the opened preview is localhost-only and points at the verified filename',async()=>{
 const f=sample();await f.review();
 const url='http://127.0.0.1:38189/'+'b'.repeat(32)+'/'+encodeURIComponent(f.plan.path);
 for(const path of [url,url.replace('127.0.0.1','example.com'),url+'?other',url.replace(encodeURIComponent(f.plan.path),'wrong.html')]){
   const result=await reviewProposal(f.store,{inspectProposal:async()=>path},owner,f.t.id,0,true);
   assert.equal(result.status==='ready',path===url);
 }
});
test('Mac checks use a fresh proof and server-bound task, failing closed on earlier launchers',async()=>{
 const f=sample(),presence=new OneKeyPresence(f.store);
 const caps=new Set(['task_directory_binding_v1']),socket={readyState:WebSocket.OPEN};
 const p=presence as any;
 p.sockets.set(owner.deviceId,socket);
 p.states.set(socket,{...owner,authenticated:true,capabilities:caps,runtime:{platform:'macos'}});
 let proof=0,check=0;
 p.requireProof=async()=>{proof++};
 p.configurationResult=async(_id:string,_pending:unknown,cmd:Record<string,any>)=>{
   check++;assert.equal(cmd.previewPath,f.plan.path);assert.equal(cmd.taskBinding.targetName,f.t.targetName);
   assert.equal(cmd.type,'proposal_review');return{output:f.evidence};
 };
 await assert.rejects(()=>presence.inspectProposal(owner,f.t,false),/proposal_upgrade/);
 caps.add('proposal_review_v1');
 assert.equal(await presence.inspectProposal(owner,f.t,false),f.evidence);
 assert.equal(proof,2);assert.equal(check,1);
});
