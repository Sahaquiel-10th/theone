import test, {type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {installCoordinatorRoutes} from './coordinatorRoutes.js';
import type {Database} from './types.js';
import type {ChatOperation} from './chatOperations.js';

const owner={workspaceId:'wa',userId:'ua'};
async function fixture(t:TestContext){
 const stamp=new Date().toISOString();
 const db={users:[{id:'ua',enabled:true},{id:'ub',enabled:true}],workspaces:[{id:'wa',status:'active'},{id:'wb',status:'active'}],workspaceMembers:[{workspaceId:'wa',userId:'ua'},{workspaceId:'wb',userId:'ub'}],models:[],settings:{},conversations:[{...owner,id:'owned-task',archived:false,messages:[],createdAt:stamp,updatedAt:stamp},{workspaceId:'wb',userId:'ub',id:'foreign-task',archived:false,messages:[],createdAt:stamp,updatedAt:stamp}],messages:[],attachments:[],chatOperations:[],auditLogs:[],modelUsageRecords:[],powerLedger:[]} as unknown as Database;
 let calls=0,beforeMutate:(()=>void)|undefined;
 const store={read:async()=>db,mutate:async<T>(fn:(state:Database)=>T)=>{beforeMutate?.();beforeMutate=undefined;return fn(db);}};
 const app=express();app.use(express.json({limit:'2mb'}));
 const auth:express.RequestHandler=(req,res,next)=>{req.user={id:'ua',role:'user'} as any;req.workspaceId='wa';res.locals.requestId='req_input_test';next();};
 installCoordinatorRoutes(app,[auth],[auth],store,async()=>{}, {recallWithDiagnostics:async()=>({chunks:[],failures:[],status:'no_match'})},{modelCall:async()=>{calls++;throw Error('no provider call is permitted');}});
 const server=app.listen(0,'127.0.0.1');await new Promise<void>(resolve=>server.once('listening',resolve));
 t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
 const base=`http://127.0.0.1:${(server.address() as {port:number}).port}/api/coordinator`;
 return {db,post:(path:string,body:unknown)=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),set race(fn:()=>void){beforeMutate=fn;},get calls(){return calls;}};
}
const payload=(operationId:string)=>({operationId,text:'PRIVATE_HEAD_'+'中'.repeat(32000)+'PRIVATE_TAIL',attachmentIds:['private-file-id']});
test('main and task HTTP refusals expose a precise 413 and safe length event with no task, model or bill',async t=>{
 const f=await fixture(t);
 for(const [index,path] of ['/messages','/tasks/owned-task/messages'].entries()){
  const input=payload(`oversized_http_operation_${index}`),response=await f.post(path,input),body=await response.json();
  assert.equal(response.status,413);assert.equal(body.accepted,false);assert.deepEqual(body.failure,{code:'input_too_long',stage:'accepting',outcome:'not_started'});
  assert.equal(body.code,'COORDINATOR_INPUT_TOO_LONG');assert.equal(body.inputChars,input.text.length);assert.equal(body.maxInputChars,32000);assert.match(body.error,/32,000.*附件/);
  assert.doesNotMatch(JSON.stringify(body),/PRIVATE_HEAD|PRIVATE_TAIL|private-file-id/);
 }
 assert.equal(f.db.auditLogs.length,2);assert.equal(f.calls,0);assert.equal(f.db.messages.length,0);assert.equal(f.db.chatOperations!.length,0);assert.equal(f.db.modelUsageRecords.length,0);assert.equal(f.db.powerLedger.length,0);
 assert.doesNotMatch(JSON.stringify(f.db.auditLogs),/PRIVATE_HEAD|PRIVATE_TAIL|private-file-id/);
});
test('late owner acceptance wins during refusal persistence, and a foreign task cannot create an owner refusal event',async t=>{
 const f=await fixture(t),input=payload('late_accepted_http_operation_01');
 f.race=()=>{f.db.chatOperations!.push({...owner,id:'accepted',operationId:input.operationId,requestId:'coord_accepted',status:'pending',createdAt:'now',updatedAt:'now'} as ChatOperation);};
 const response=await f.post('/messages',input),body=await response.json();
 assert.equal(response.status,413);assert.notEqual(body.accepted,false);assert.equal(body.failure.outcome,'unknown');assert.equal(f.db.auditLogs.length,0);assert.equal(f.db.messages.length,0);
 const foreign=await f.post('/tasks/foreign-task/messages',payload('foreign_bound_http_operation_01'));
 assert.equal(foreign.status,413);assert.equal(f.db.auditLogs.length,0,'a path targeting another owner never produces an owner-scoped refusal record');assert.equal(f.calls,0);
});
test('a different owner using the same operation ID does not hide this owner length refusal',async t=>{
 const f=await fixture(t),input=payload('shared_http_operation_01');
 f.db.chatOperations!.push({workspaceId:'wb',userId:'ub',id:'foreign',operationId:input.operationId,status:'pending'} as ChatOperation);
 const response=await f.post('/messages',input),body=await response.json();
 assert.equal(body.accepted,false);assert.equal(body.failure.outcome,'not_started');assert.equal(f.db.auditLogs.length,1);assert.equal(f.db.auditLogs[0].workspaceId,'wa');assert.equal(f.db.auditLogs[0].actorUserId,'ua');
 assert.equal(f.db.chatOperations!.length,1);assert.equal(f.calls,0);
});

test('topic HTTP switch is scoped and idempotent, stale tabs never append refusals to the new topic',async t=>{
 const f=await fixture(t),stamp=new Date().toISOString();
 f.db.conversations.push({...owner,id:'main',modelId:'none',coordinatorMain:true,title:'ONE',archived:false,messages:[],createdAt:stamp,updatedAt:stamp});
 const request={operationId:'switch_topic_http_001',expectedTopicId:'',workspaceId:'wb',userId:'ub'};
 const first=await f.post('/topic',request),receipt=await first.json();
 assert.equal(first.status,200);assert.ok(receipt.topicId);assert.ok(receipt.messageId);
 assert.deepEqual(await (await f.post('/topic',request)).json(),receipt);
 assert.equal(f.db.messages.length,1);assert.equal(f.db.messages[0].kind,'topic');
 assert.equal(f.db.messages[0].workspaceId,'wa');assert.equal(f.db.messages[0].userId,'ua');
 const stale={operationId:'stale_tab_submission_01',text:'STALE_PRIVATE_DRAFT'};
 f.db.chatOperations!.push({workspaceId:'wb',userId:'ub',id:'other-owner',operationId:stale.operationId,status:'completed'} as ChatOperation);
 for(const draft of [stale,{...stale,topicId:''}]){
  const response=await f.post('/messages',draft),body=await response.json();
  assert.equal(response.status,409);assert.equal(body.code,'TOPIC_CHANGED');
  assert.equal(body.accepted,false);assert.equal(body.historySaved,false);
  assert.deepEqual(body.failure,{code:'topic_changed',stage:'accepting',outcome:'not_started'});
  assert.match(body.error,/换话题.*没有发出.*放回输入框.*会话管理器/);
  assert.doesNotMatch(JSON.stringify(body),/STALE_PRIVATE_DRAFT/);
 }
 const staleSwitch=await (await f.post('/topic',{...request,operationId:'switch_stale_http_001'})).json();
 assert.equal(staleSwitch.code,'TOPIC_CHANGED');assert.doesNotMatch(staleSwitch.error,/放回输入框/);
 f.db.chatOperations!.push({...owner,id:'op',operationId:stale.operationId,requestId:'coord_receipt',conversationId:'main',status:'pending'} as ChatOperation);
 const duplicate=await (await f.post('/messages',stale)).json();
 assert.equal(duplicate.accepted,true);assert.equal(duplicate.failure.outcome,'unknown');
 assert.match(duplicate.error,/请刷新.*先不要重复发送/);assert.doesNotMatch(duplicate.error,/没有发出|放回输入框/);
 const conflict=await f.post('/topic',{operationId:'switch_topic_http_002',expectedTopicId:receipt.topicId});
 assert.equal(conflict.status,409);assert.equal((await conflict.json()).code,'TOPIC_BUSY');
 assert.equal(f.db.messages.length,1);assert.equal(f.calls,0);assert.equal(f.db.powerLedger.length,0);
});

test('only an owned failed direct receipt exposes the usage ID instead of the HTTP transport ID',async t=>{
 const f=await fixture(t),requestId='coord_0123456789abcdefabcd';
 const failure={code:'internal_error',stage:'tool',outcome:'not_started'};
 for(const [i,scope] of [owner,{...owner,userId:'ub'},{...owner,workspaceId:'wb'}].entries()){
  const input=payload('direct_failure_receipt_'+i);
  f.db.chatOperations!.push({...scope,id:'op_'+i,operationId:input.operationId,requestId,status:'failed',failure} as ChatOperation);
  const response=await f.post('/tasks/owned-task/messages',input),body=await response.json();
  assert.equal(body.requestId,i===0?requestId:'req_input_test');
  if(i===0)assert.deepEqual(body.failure,failure);
  else assert.doesNotMatch(JSON.stringify(body),/coord_|internal_error/);
 }
 assert.equal(f.calls,0);
});
