import {assertCoordinatorInput,CoordinatorInputTooLongError} from './coordinatorInput';
import test,{type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {randomUUID} from 'node:crypto';
import {ApiError} from './oneApi';
import {coordinatorRecoveryCopy,parseCoordinatorFailure} from './coordinatorRecovery';
import {coordinatorRequest,forgetStoredCoordinatorOperation} from './coordinatorTransport';
import {mergeCoordinatorReceipt,seedCoordinatorReceipt,isCoordinatorReceipt,coordinatorReceiptFailure,type CoordinatorReceipt} from './coordinatorHistory';
import {invalidCoordinatorReceipt,recoverCoordinatorSubmission,unacceptedCoordinatorFailure} from './coordinatorSubmissionRecovery';
import {chatSubmission,forgetChatSubmission,pendingChatSubmissions} from './chatSubmission';
import {coordinatorDrafts,coordinatorSubmissionPayload,saveCoordinatorDraft,forgetCoordinatorDraft,markCoordinatorDraft} from './coordinatorDrafts';
import type {CoordinatorSubmission} from './useCoordinator';
import {coordinatorDialogue} from './coordinatorDialogue';
import {applyReviewedReceipts} from './taskTransferLifecycle';
import type {FollowUpChoice,TaskFollowUp} from './taskFollowUp';

// Execute the hook's actual closure functions with synchronous state setters.
// This retains its refs, storage, transport and receipt/draft integrations;
// it needs neither DOM timing nor assertions about implementation text.
const source=readFileSync(new URL('./useCoordinator.ts',import.meta.url),'utf8');
function closure(name:string,end:string,exported:string){
  const code=ts.transpileModule(source.slice(source.indexOf(name),source.indexOf(end)),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
  return new Function('context',`with(context){${code};return ${exported};}`) as (context:Record<string,unknown>)=>any;
}
const makeAccept=closure('const acceptReceipt=','const readReceipt=','acceptReceipt');
const makeSubmit=closure('async function submit','async function direct','submit');
const makeActions=closure('async function changeTopic(', 'async function readAll(', '{changeTopic,setFollowUp}');
const stateStart=source.indexOf('const state: PreviewState =');
const stateCode=ts.transpileModule(source.slice(stateStart,source.indexOf('\n  return {',stateStart)),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
const makeState=new Function('context',`with(context){${stateCode};return state;}`);
const makeRestore=closure('useEffect(()=>{\n    pendingRef.current=null;','useEffect(() => {\n    live.current = true;','undefined');
function fixture(t:TestContext){
  const stored=new Map<string,string>(),storage={getItem:(key:string)=>stored.get(key)??null,setItem:(key:string,value:string)=>{stored.set(key,value);},removeItem:(key:string)=>{stored.delete(key);}};
  const previous=Object.getOwnPropertyDescriptor(globalThis,'sessionStorage');Object.defineProperty(globalThis,'sessionStorage',{configurable:true,value:storage});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,'sessionStorage',previous);else Reflect.deleteProperty(globalThis,'sessionStorage');});
  const userId=randomUUID(),workspaceId='workspace';const state:Record<string,any>={outgoing:null,progress:null,failure:null,settlement:null,snapshot:null};
  const setter=(key:string)=>(action:any)=>{state[key]=typeof action==='function'?action(state[key]):action;if(key==='snapshot')context.snapshotRef.current=state[key];};
  let postResult:unknown=new TypeError('Failed to fetch'),readResult:unknown=new TypeError('Failed to fetch'),postCount=0,readCount=0;let afterRefresh:(()=>void)|undefined;
  const context:Record<string,any>={assertCoordinatorInput,ApiError,coordinatorRecoveryCopy,parseCoordinatorFailure,coordinatorDialogue,coordinatorDrafts,coordinatorRequest,forgetStoredCoordinatorOperation,mergeCoordinatorReceipt,seedCoordinatorReceipt,isCoordinatorReceipt,coordinatorReceiptFailure,invalidCoordinatorReceipt,recoverCoordinatorSubmission,unacceptedCoordinatorFailure,chatSubmission,forgetChatSubmission,coordinatorSubmissionPayload,saveCoordinatorDraft,forgetCoordinatorDraft,markCoordinatorDraft,
    userId,workspaceId,submissionScope:`coordinator:${userId}:workspace`,scope:{},sending:{current:null},pendingRef:{current:null},snapshotRef:{current:null},submissionError:{current:''},settledReceipts:new Map(),receivedReceipts:new Map(),missingReceipts:new Set(),localStorage:storage,pendingKey:()=>`pending:${userId}`,isCurrent:()=>true,useCallback:(fn:unknown)=>fn,
    get snapshot(){return state.snapshot;},topicRequest:{current:false},applyReviewedReceipts,
    setChangingTopic:setter('changingTopic'),setBound:setter('bound'),setSelected:setter('selected'),
    boundedApi:(path:string,options?:RequestInit)=>coordinatorRequest(context.api,path,options),
    setOutgoing:setter('outgoing'),setProgress:setter('progress'),setFailureReply:setter('failure'),setSettlement:setter('settlement'),setSnapshot:setter('snapshot'),setError:setter('error'),recordReadResult:()=>{},setReadIssues:()=>{},setCurrentPending:(value:string|null)=>{context.pendingRef.current=value;},
    refresh:async()=>{afterRefresh?.();},api:async(_path:string,options?:RequestInit)=>{const result=options?.method==='POST'?(postCount++,postResult):(readCount++,readResult);if(result instanceof Error)throw result;return result;},
  };
  context.acceptReceipt=makeAccept(context);const submit=makeSubmit(context) as (input:CoordinatorSubmission,onQueued?:()=>void)=>Promise<string>;
  const {changeTopic,setFollowUp}=makeActions(context) as {
    changeTopic:(expectedTopicId:string,operationId:string)=>Promise<boolean>;
    setFollowUp:(item:Pick<TaskFollowUp,'taskId'|'id'>,disposition:FollowUpChoice)=>Promise<void>;
  };
  const input:CoordinatorSubmission={operationId:randomUUID(),text:'original request',attachmentIds:['attachment'],featureIds:['feature'],localExecution:false};
  const reply={id:'reply',role:'assistant' as const,content:'saved reply',createdAt:new Date().toISOString()};
  const completed=(failure?:CoordinatorReceipt['failure']):CoordinatorReceipt=>({status:'completed',failure,message:reply,conversation:{id:'main',userId,workspaceId,title:'ONE',modelId:'model',archived:false,createdAt:reply.createdAt,updatedAt:reply.createdAt,messages:[reply]}});
  return{state,context,submit,changeTopic,setFollowUp,input,completed,set post(value:unknown){postResult=value;},set read(value:unknown){readResult=value;},set refresh(value:()=>void){afterRefresh=value;},get writes(){return postCount;},get reads(){return readCount;}};
}
test('the actual submit closure keeps a completion found during refresh and never adds transport fallback',async t=>{
  const f=fixture(t);f.refresh=()=>f.context.acceptReceipt(f.context.pendingRef.current,f.completed());
  await f.submit(f.input);assert.equal(f.state.settlement.status,'completed');assert.equal(f.state.failure,null);assert.equal(f.context.pendingRef.current,null);assert.equal(f.reads,0);assert.equal(f.writes,1);
});
for(const localExecution of [false,true])test(`actual ${localExecution?'local':'cloud'} handoff with a confirmed pending receipt keeps waiting`,async t=>{
  const f=fixture(t);f.read={status:'pending'};await f.submit({...f.input,localExecution});
  assert.ok(f.context.pendingRef.current);assert.equal(f.state.failure,null);assert.equal(f.state.settlement,null);assert.equal(f.writes,1);
  assert.equal(f.state.progress.phase,'正在等待处理结果');
  assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId)[0].state,'pending');
});
test('an actual failed receipt retains its own feedback and resolves only its original ID',async t=>{
  const f=fixture(t);f.read={status:'failed',failure:{code:'notion_authorization',stage:'tool',outcome:'not_started'}};
  const operation=await f.submit(f.input);
  assert.match(f.state.failure.text,/Notion/);assert.doesNotMatch(f.state.failure.text,/提交编号/);assert.equal(f.state.settlement.status,'failed');assert.equal(f.context.pendingRef.current,null);
  assert.equal(pendingChatSubmissions(f.context.submissionScope).length,0);assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId)[0].operationId,operation);
  assert.notEqual(await chatSubmission(f.context.submissionScope,coordinatorSubmissionPayload(f.input)),operation);
});
test('an old interrupted receipt without failure metadata keeps the explicit stopped feedback',async t=>{
  const f=fixture(t);f.read={status:'interrupted'};await f.submit(f.input);
  assert.equal(f.state.failure.text,coordinatorRecoveryCopy('',true));assert.equal(f.context.pendingRef.current,null);assert.equal(f.writes,1);
});
test('actual invalid 2xx payload retains the same ID until a subsequent valid read completes',async t=>{
  const f=fixture(t);f.post={};f.read={status:'queued'};
  const operation=await f.submit(f.input);assert.equal(f.state.settlement,null);assert.match(f.state.failure.text,/提交编号/);assert.equal(f.context.pendingRef.current,operation);assert.equal(f.writes,1);
  assert.equal(pendingChatSubmissions(f.context.submissionScope)[0].operationId,operation);
  f.context.acceptReceipt(operation,f.completed());assert.equal(f.state.failure,null);assert.equal(f.context.pendingRef.current,null);assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId).length,0);
});
test('completed business failure keeps original references but review-only outcomes cannot restore a whole task',async t=>{
  const f=fixture(t);f.post=f.completed({code:'tool_incomplete',stage:'tool',outcome:'partial'});
  const operation=await f.submit(f.input);assert.equal(f.state.failure,null);assert.equal(f.state.outgoing.failed,false);assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId)[0].state,'review');
  assert.notEqual(await chatSubmission(f.context.submissionScope,coordinatorSubmissionPayload(f.input)),operation);
});
test('a restart-interrupted receipt retains transport uncertainty rather than claiming a user stop',async t=>{
  const f=fixture(t);f.read={status:'interrupted',failure:{code:'transport_unknown',stage:'receipt',outcome:'unknown'}};
  await f.submit(f.input);assert.equal(f.state.settlement.status,'interrupted');assert.doesNotMatch(f.state.failure.text,/嗯，回复停下来了/);assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId)[0].state,'review');
});

for(const status of [400,403,409,413,428])test(`a confirmed ${status} pre-acceptance rejection retains its reason and draft without a GET that can replace it`,async t=>{
 const f=fixture(t);f.post=new ApiError('本轮附件暂不支持，请先保留附件再继续。 · 编号 req-safe', 'req-safe',status,'LOCAL_REJECTED',false,{code:'submission_invalid',stage:'accepting',outcome:'not_started'},false);
 f.read=new ApiError('消息不存在',undefined,404);const operation=await f.submit({...f.input,outputDestination:'local'});
 assert.equal(f.writes,1);assert.equal(f.reads,0);assert.equal(f.context.pendingRef.current,null);assert.match(f.state.failure.text,/本轮附件暂不支持.*req-safe/);
 const draft=coordinatorDrafts(f.context.userId,f.context.workspaceId)[0];assert.equal(draft.state,'failed');assert.equal(draft.outputDestination,'local');assert.deepEqual(draft.attachmentIds,f.input.attachmentIds);
 assert.notEqual(await chatSubmission(f.context.submissionScope,coordinatorSubmissionPayload(f.input)),operation);
});
test('a completion observed before an explicit rejected response always wins',async t=>{
 const f=fixture(t);f.context.api=async()=>{f.context.acceptReceipt(f.context.pendingRef.current,f.completed());throw new ApiError('rejected',undefined,409,'REJECTED',false,{code:'submission_invalid',stage:'accepting',outcome:'not_started'},false);};
 await f.submit(f.input);assert.equal(f.state.settlement.status,'completed');assert.equal(f.state.failure,null);assert.equal(f.context.pendingRef.current,null);
});

test('a confirmed pre-acceptance rejection labels the preserved user bubble not-started, including after safe draft restoration',async t=>{
 const f=fixture(t);f.post=new ApiError('尚未开始',undefined,428,'REJECTED',false,{code:'local_attachments_unsupported',stage:'accepting',outcome:'not_started'},false);
 await f.submit(f.input);
 const state=()=>makeState({...f.context,tasks:[],snapshot:f.state.snapshot,outgoing:f.state.outgoing,failureReply:f.state.failure,localPending:null,selected:null,bound:null});
 assert.equal(state().dialogue[0].featureName,'尚未开始 · 原话保留');
 const noop=()=>{};
 makeRestore({...f.context,coordinatorDrafts,useEffect:(effect:()=>void)=>effect(),detailsRef:{current:{}},selectedRef:{current:null},pageRef:{current:1},resumeKey:{current:''},setReady:noop,setDetails:noop,setSelected:noop,setBound:noop,setPending:noop,setHistoryError:noop,setLoadingHistory:noop,setPage:noop});
 assert.equal(state().dialogue[0].featureName,'尚未开始 · 原话保留');
 // Only a genuinely unknown submission uses the uncertain label; this known
 // rejection remains not-started even if the transient outgoing flag is lost.
 f.state.outgoing={...f.state.outgoing,id:'unknown-operation',text:'unknown request',notStarted:undefined};assert.equal(state().dialogue.find((message:{id:string})=>message.id==='outgoing_unknown-operation').featureName,'发送状态待确认 · 原话保留');
});
test('the actual hook keeps two rejected originals and safe replies when a later request is sent and after restoring scope',async t=>{
 const f=fixture(t);f.post=new ApiError('请保持 Key 连接',undefined,428,'REJECTED',false,{code:'local_device_offline',stage:'accepting',outcome:'not_started'},false);
 const first=await f.submit(f.input),second=await f.submit({...f.input,operationId:randomUUID(),text:'different follow-up'});
 const state=()=>makeState({...f.context,tasks:[],snapshot:f.state.snapshot,outgoing:f.state.outgoing,failureReply:f.state.failure,localPending:null,selected:null,bound:null});
 assert.deepEqual(state().dialogue.filter((message:{role:string})=>message.role==='user').map((message:{text:string})=>message.text),[f.input.text,'different follow-up']);
 assert.equal(state().dialogue.filter((message:{role:string})=>message.role==='assistant').length,2);
 const noop=()=>{};makeRestore({...f.context,useEffect:(effect:()=>void)=>effect(),detailsRef:{current:{}},selectedRef:{current:null},pageRef:{current:1},resumeKey:{current:''},setReady:noop,setDetails:noop,setSelected:noop,setBound:noop,setPending:noop,setHistoryError:noop,setLoadingHistory:noop,setPage:noop});
 assert.equal(state().dialogue.length,4);assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId).length,2);assert.notEqual(first,second);
});

test('an oversized submit never creates an outgoing turn, pending ID or transport request and retains the caller input',async t=>{
 const f=fixture(t),input={...f.input,text:'首'+'中'.repeat(32000)+'尾'};
 const before=structuredClone(input);
 await assert.rejects(f.submit(input),CoordinatorInputTooLongError);
 assert.equal(f.writes,0);assert.equal(f.reads,0);assert.equal(f.context.pendingRef.current,null);assert.equal(f.context.sending.current,null);
 assert.equal(f.state.outgoing,null);assert.equal(f.state.progress,null);assert.deepEqual(input,before);assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId).length,0);
});
test('a completion observed before an oversized server rejection still wins over the length feedback',async t=>{
 const f=fixture(t);f.context.api=async()=>{f.context.acceptReceipt(f.context.pendingRef.current,f.completed());throw new ApiError('超过32,000个字符',undefined,413,'COORDINATOR_INPUT_TOO_LONG',false,{code:'input_too_long',stage:'accepting',outcome:'not_started'},false);};
 await f.submit(f.input);assert.equal(f.state.settlement.status,'completed');assert.equal(f.state.failure,null);assert.equal(f.context.pendingRef.current,null);
});


test('switching topics blocks concurrent sends and another switch, then uses the acknowledged topic even if polling fails',async t=>{
  const f=fixture(t),operationId=randomUUID(),original={topicId:'old',clientScope:f.context.userId,conversation:f.completed().conversation};
  f.context.setSnapshot(original);f.state.bound='task';f.state.selected='task';
  let finish!:(result:unknown)=>void;
  f.post=new Promise(resolve=>{finish=resolve;});
  f.refresh=()=>{throw new Error('poll failed');};
  const switching=f.changeTopic('old',operationId);
  assert.equal(f.state.changingTopic,true);
  await assert.rejects(f.submit(f.input),/正在换话题/);
  await assert.rejects(f.changeTopic('old',randomUUID()),/先等当前回复结束/);
  assert.equal(f.writes,1);assert.equal(f.context.pendingRef.current,null);
  assert.deepEqual(coordinatorDrafts(f.context.userId,f.context.workspaceId),[]);
  finish({topicId:'new',messageId:'marker'});
  assert.equal(await switching,true);
  assert.deepEqual(f.state.snapshot,{...original,topicId:'new'});
  assert.equal(f.state.changingTopic,false);assert.equal(f.state.bound,null);assert.equal(f.state.selected,null);
  let sent:CoordinatorSubmission|undefined;
  f.context.api=async(path:string,options:RequestInit)=>{
    assert.equal(path,'/api/coordinator/messages');
    sent=JSON.parse(String(options.body));
    return {status:'pending'};
  };
  f.refresh=()=>{};
  await f.submit(f.input);
  assert.equal(sent?.topicId,'new');
  assert.equal(coordinatorDrafts(f.context.userId,f.context.workspaceId)[0].topicId,'new');
  await assert.rejects(f.changeTopic('new',randomUUID()),/先等当前回复结束/);
});

test('an incomplete switch receipt preserves the prior context, and an explicit check reuses the same operation',async t=>{
  const f=fixture(t),operationId=randomUUID(),posts:unknown[]=[];
  const old={topicId:'old',conversation:f.completed().conversation};
  f.context.setSnapshot(old);f.state.bound='task';f.state.selected='task';
  f.context.api=async(path:string,options:RequestInit)=>{
    assert.equal(path,'/api/coordinator/topic');assert.equal(options.method,'POST');
    posts.push(JSON.parse(String(options.body)));
    return posts.length===1?{topicId:'new'}:{topicId:'new',messageId:'marker'};
  };
  await assert.rejects(f.changeTopic('old',operationId),/还没确认是否切换/);
  assert.equal(f.state.snapshot,old);assert.equal(f.state.bound,'task');assert.equal(f.state.selected,'task');
  assert.equal(f.state.changingTopic,false);assert.equal(posts.length,1);
  assert.equal(await f.changeTopic('old',operationId),true);
  assert.deepEqual(posts,Array(2).fill({operationId,expectedTopicId:'old'}));
});

test('an older topic acknowledgement cannot overwrite a newer snapshot received during refresh',async t=>{
  const f=fixture(t);f.context.setSnapshot({topicId:'old'});
  f.post={topicId:'middle',messageId:'marker'};
  f.refresh=()=>f.context.setSnapshot({topicId:'latest'});
  assert.equal(await f.changeTopic('old',randomUUID()),true);
  assert.equal(f.state.snapshot.topicId,'latest');
});

test('a stale explicit topic stays with the rejected draft and is never resubmitted to the new topic',async t=>{
  const f=fixture(t);f.context.setSnapshot({topicId:'new'});
  f.post=new ApiError('话题已变化，请确认',undefined,409,'TOPIC_CHANGED',false,{code:'topic_changed',stage:'accepting',outcome:'not_started'},false);
  const operation=await f.submit({...f.input,topicId:'old'});
  const drafts=coordinatorDrafts(f.context.userId,f.context.workspaceId);
  assert.equal(drafts.length,1);assert.equal(drafts[0].operationId,operation);assert.equal(drafts[0].topicId,'old');
  assert.equal(drafts[0].state,'failed');assert.deepEqual(drafts[0].attachmentIds,f.input.attachmentIds);
  assert.equal(f.state.snapshot.topicId,'new');assert.equal(f.state.outgoing.notStarted,true);
  assert.equal(f.writes,1);assert.equal(f.reads,0);assert.equal(f.context.pendingRef.current,null);
});

test('a follow-up action requires a matching acknowledgement and cannot close a newer result on the same task',async t=>{
  const f=fixture(t),old={id:'old',taskId:'task'},latest={id:'new',taskId:'task'};
  const snapshot={followUps:[old],notices:[{...old,reported:true}]};
  f.context.setSnapshot(snapshot);
  f.post={ok:true,receiptId:latest.id,disposition:'closed'};
  await assert.rejects(f.setFollowUp(old,'closed'),/还没确认/);
  assert.equal(f.state.snapshot,snapshot);
  let finish!:(result:unknown)=>void;
  f.post=new Promise(resolve=>{finish=resolve;});
  const closing=f.setFollowUp(old,'closed');
  f.context.setSnapshot({followUps:[latest],notices:[...snapshot.notices,latest]});
  finish({ok:true,receiptId:old.id,disposition:'closed'});
  await closing;
  assert.deepEqual(f.state.snapshot,{followUps:[latest],notices:[latest]});
  assert.equal(f.writes,2);
});
test('a concurrent submit never clears the input and a queued submission has a recoverable draft before clearing',async t=>{
 const f=fixture(t);let clears=0;
 f.context.pendingRef.current='another-window';
 await assert.rejects(f.submit(f.input,()=>clears++),/上一条/);
 assert.equal(clears,0);assert.equal(f.writes,0);
 f.context.pendingRef.current=null;f.post=f.completed;
 let queued:string|undefined;
 await f.submit(f.input,()=>{clears++;queued=coordinatorDrafts(f.context.userId,f.context.workspaceId)[0]?.operationId;});
 assert.equal(clears,1);assert.equal(queued,f.input.operationId);
});
