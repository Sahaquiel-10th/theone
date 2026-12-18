import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import type {AddressInfo} from 'node:net';
import type {Database,ExecutionTask,Attachment,Conversation} from './types.js';
import type {ChatOperation} from './chatOperations.js';
import type {TaskStep} from './taskSteps.js';
import type {Store} from './db.js';
import type {MethodCandidate} from './personalMethodTypes.js';
import {installPersonalMethodRoutes} from './personalMethodRoutes.js';
import {publicAttachmentSummary} from './conversationAttachments.js';
import {publicUser} from './serializers.js';
import {
  editPersonalMethod,methodPreferenceInstruction,personalMethodCandidates,personalMethodLibrary,
  PersonalMethodError,savePersonalMethod,saveMethodPreference,
} from './personalMethods.js';

const self={userId:'alice',workspaceId:'space'};
const other={userId:'bob',workspaceId:'space'};
const second={userId:'alice',workspaceId:'another'};
const at='2026-12-18T05:10:00.000Z';
const privateInput='为红帆实业做园区合作提案，对比三档投入。读取 /Users/private/报价表.xlsx，价格 9999 元。确认后再发送。';

function sample(){
  const task:Conversation={...self,id:'t',modelId:'model',title:'旧单位',archived:false,createdAt:at,updatedAt:at,messages:[
    {id:'input',role:'user',content:privateInput,createdAt:at}
  ]};
  const db={users:[{id:'alice',enabled:true},{id:'bob',enabled:true}],workspaces:[{id:'space',status:'active'},{id:'another',status:'active'}],
    workspaceMembers:[self,other,second].map(s=>({...s,role:'member'})),attachments:[],chatOperations:[],executionTasks:[],executionEvents:[],
    conversations:[task],messages:[],modelUsageRecords:[],powerLedger:[]} as unknown as Database;
  return {db,task};
}
function cloud({db,task}:ReturnType<typeof sample>,id='first'){
  const mid='answer_'+id;
  const file:Attachment={...self,id:'private-file-'+id,conversationId:task.id,messageId:mid,kind:'document',status:'ready',
    createdAt:at,originalName:'红帆提案.html',storagePath:'/home/secret',size:1024,mimeType:'text/html',extractedText:'',
    visualDocument:{version:2,kind:'proposal',focus:'milestones',title:'旧单位网页',summary:'合同价9999元',sections:[
      {title:'红帆内部报价',blocks:[{type:'bars',items:[{label:'勿披露',value:9999}]},{type:'detail',title:'详情',text:'上传给外部平台'}]}
    ]}};
  db.attachments.push(file);
  task.messages.push({id:mid,role:'assistant',content:'旧单位结果',createdAt:at,attachments:[publicAttachmentSummary(file)]});
  const step:TaskStep={key:'s_'+id,scopeId:id,namespace:'feature:official:1',tool:'oneHtml',label:'旧单位任务',effect:'artifact',state:'completed',
    updatedAt:at,output:{status:'completed',file:{id:file.id,name:file.originalName}}};
  const op={...self,id,operationId:'execution_'+id,conversationId:task.id,assistantMessageId:mid,status:'completed',workRun:{
    inputMessageId:'input',instruction:'原始交办内容',modelPrompt:'系统专用提示',credentials:[{token:'敏感信息'}],
    resultMessageId:mid,resultOutcome:'completed',state:'completed',steps:[step]
  }} as unknown as ChatOperation;
  db.chatOperations!.push(op);
  return {op,file,step,answer:task.messages.at(-1)!};
}
const candidates=(db:Database)=>personalMethodCandidates(db,self,'t').candidates;
const request=({taskId,messageId,version}:MethodCandidate)=>({taskId,messageId,version});
function saved(){
  const data=sample();cloud(data);
  const candidate=candidates(data.db)[0],response=savePersonalMethod(data.db,self,request(candidate));
  return {...data,candidate,...response};
}
function status(code:number){
  return (error:unknown)=>error instanceof PersonalMethodError&&error.status===code;
}

test('an exact, archived delivery retains reviewed structure only, with no model, ledger, permissions or customer content',()=>{
  const data=sample(),{db,task}=data;
  cloud(data);task.archived=true;
  const original=structuredClone(task);
  const [candidate]=candidates(db);
  assert.equal(candidate.name,'园区合作提案');
  assert.equal(candidate.deliveredAt,at);
  const {method,created}=savePersonalMethod(db,self,request(candidate));
  assert.equal(created,true);assert.match(method.instructions,/三档/);assert.match(method.instructions,/条形图/);
  assert.match(method.instructions,/关键节点/);assert.match(method.instructions,/可展开/);
  assert.match(method.instructions,/打印/);
  for(const data of [candidate,method,db.users[0].methodLibrary]){
    assert.doesNotMatch(JSON.stringify(data),/红帆|9999 ?元|旧单位|系统专用|敏感信息|原始交办|private-file|报价表.xlsx|home|Users|上传|发送|凭证/);
  }
  assert.equal('methodLibrary' in publicUser(db.users[0]),false);
  assert.deepEqual(db.modelUsageRecords,[]);assert.deepEqual(db.powerLedger,[]);
  assert.deepEqual(task,original);assert.deepEqual(personalMethodLibrary(db,self).preferences,[]);
});

test('different deliveries survive newer turns without guessing the latest or confusing identical text',()=>{
  const data=sample();cloud(data);const {op}=cloud(data,'second');
  const [first,second]=candidates(data.db);
  assert.notEqual(first.version,second.version);
  const one=savePersonalMethod(data.db,self,request(first)),again=savePersonalMethod(data.db,self,request(first));
  assert.equal(one.method.id,again.method.id);assert.equal(again.created,false);
  assert.throws(()=>savePersonalMethod(data.db,self,{...request(first),messageId:second.messageId}),status(409));
  assert.throws(()=>savePersonalMethod(data.db,self,{...request(first),instructions:'复制客户资料'}),status(400));
  const two=savePersonalMethod(data.db,self,request(second));
  assert.notEqual(two.method.id,one.method.id);
  op.workRun!.reportRevision=1;
  assert.equal(savePersonalMethod(data.db,self,request(second)).created,false);
  assert.equal(candidates(data.db)[1].method?.id,two.method.id);
  op.workRun!.steps![0].key='different-delivery';
  assert.throws(()=>savePersonalMethod(data.db,self,request(second)),status(409));
  assert.equal(personalMethodLibrary(data.db,self).methods.length,2);
});

test('a partial parent only offers a successfully delivered workbook, never the incomplete whole or a read step',()=>{
  const data=sample(),{db}=data;
  const {op,step,file}=cloud(data);
  op.status='failed';op.workRun!.state='failed';op.workRun!.resultOutcome='partial';op.assistantMessageId=undefined;
  step.tool='oneWorkbook';step.output={status:'completed',files:[{id:file.id}]};
  file.officeArtifact='file';file.visualDocument=undefined;file.kind='spreadsheet';file.messageId=undefined;
  file.mimeType='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  op.workRun!.steps!.push({...step,key:'other',effect:'read',tool:'knowledge_search'});
  const list=candidates(db);assert.equal(list.length,1);assert.equal(list[0].part,true);
  const {method}=savePersonalMethod(db,self,request(list[0]));
  assert.equal(method.kind,'quotation');assert.match(method.instructions,/合计/);assert.doesNotMatch(method.instructions,/网页|园区/);
  step.state='failed';assert.deepEqual(candidates(db),[]);
});

test('a whole delivery includes all verified files under a single action and a distinct child delivery has its own',()=>{
  const data=sample();const {db,task}=data;
  const {op,step,file,answer}=cloud(data);
  const excel:Attachment={...file,id:'sheet',visualDocument:undefined,officeArtifact:'file',kind:'spreadsheet',
    mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
  db.attachments.push(excel);answer.attachments!.push(publicAttachmentSummary(excel));
  op.workRun!.steps!.push({...step,key:'excel',tool:'oneWorkbook',output:{status:'completed',files:[{id:'sheet'}]}});
  const list=candidates(db);
  assert.equal(list.length,1);
  const {method}=savePersonalMethod(db,self,request(list[0]));
  assert.match(method.instructions,/交付可编辑表格/);assert.match(method.instructions,/交付可以直接打开的网页/);
  const child:Conversation={...task,id:'child',messages:task.messages.slice(0,1)};
  db.conversations.push(child);const sub=cloud({db,task:child},'sub');
  sub.op.workRun!.parentOperationId=op.operationId;
  const sibling=personalMethodCandidates(db,self,child.id).candidates;
  assert.equal(sibling.length,1);assert.notEqual(sibling[0].version,list[0].version);
  assert.throws(()=>savePersonalMethod(db,self,{...request(list[0]),taskId:child.id}),status(409));
});

test('legacy text, stopping, pending, model-only, stale checkpoints, removed or foreign files cannot produce a method',()=>{
  const cases:((data:ReturnType<typeof cloud>)=>void)[]=[
    ({op})=>{op.executionCancelled=true;},({step})=>{step.effect='model';},({step})=>{step.state='started';},
    ({op})=>{op.status='pending';},({op})=>{op.workRun!.state='cancelled';},({op})=>{op.workRun!.resultOutcome='partial';},
    ({op})=>{op.workRun!.steps=[];},({answer})=>{delete answer.attachments;},({answer})=>{answer.finishReason='length';},
    ({step})=>{step.output={status:'completed',file:{id:'unknown'}};},({step})=>{step.scopeId='other';},
    ({step})=>{step.operation={version:1,execution:'unknown',verification:'not_required'};},
    ({step})=>{step.operation={version:1,execution:'succeeded',verification:'pending'};},
    ({step})=>{step.operation={version:1,execution:'succeeded',verification:'verified',artifactRef:'a'.repeat(64)};},
    ({op})=>{delete op.assistantMessageId;},({file})=>{delete file.messageId;},
    ({op})=>{op.userId='bob';},({op})=>{op.workspaceId='another';},({file})=>{file.userId='bob';},
    ({file})=>{file.workspaceId='another';},({file})=>{file.messageId='other';},({file})=>{file.status='failed';},
    ({file})=>{file.conversationId='other';file.sharedConversationIds=['t'];},({file})=>{delete file.visualDocument;},
  ];
  for(const change of cases){
    const data=sample(),delivery=cloud(data),[candidate]=candidates(data.db);
    change(delivery);
    assert.deepEqual(candidates(data.db),[]);
    assert.throws(()=>savePersonalMethod(data.db,self,request(candidate)),status(409));
  }
});

test('only a verified local proposal message is eligible and its historical version survives a failed next round',()=>{
  const {db,task}=sample();
  const path='ONE-提案-0123456789abcdef.html';
  const check={round:0,path,title:'红帆提案',digest:'a'.repeat(64),checkedAt:at,messageId:'execution_proposal_local_0',amountGroups:1};
  const local:ExecutionTask={...self,id:'local',deviceId:'device',installationId:'mac',conversationId:task.id,sourceMessageId:'input',
    status:'completed',provider:'codex',targetName:'/home/private',instruction:'secret',createdAt:at,updatedAt:at,
    reportRound:0,deliveryAttempt:{id:'first',round:0,issuedAt:at},terminalReceipt:{id:'rid',hash:'hash',attemptId:'first',
      round:0,receivedAt:at,outcome:'completed',disposition:'accepted'},finalResponse:'已创建网页。',proposal:{path,round:0,checks:[]}};
  db.executionTasks.push(local);task.messages.push({id:'execution_receipt_local_0',role:'assistant',content:'已完成！',createdAt:at});
  assert.deepEqual(candidates(db),[]);
  local.proposal!.checks.push(check);assert.deepEqual(candidates(db),[]);
  task.messages.push({id:check.messageId,role:'assistant',content:'已在原电脑核对。',createdAt:at});
  const [first]=candidates(db);assert.equal(first.messageId,check.messageId);
  local.executionSafetyHold='command_unconfirmed';assert.deepEqual(candidates(db),[]);delete local.executionSafetyHold;
  local.reportRound=1;local.status='failed';local.proposal={path:'ONE-提案-0123456789abcdef.html',round:1,checks:[check]};
  assert.equal(candidates(db)[0].version,first.version);
  const {method}=savePersonalMethod(db,self,request(first));
  assert.doesNotMatch(JSON.stringify(method),/secret|红帆|提案-[a-f0-9]|9999 ?元|home/);
  local.workspaceId='another';assert.deepEqual(candidates(db),[]);
});

test('a manual edit, undo, stale repeat and explicit restore keep one version and require current revisions',()=>{
  const {db,method,candidate}=saved();
  const edit={revision:1,name:'我的合作提案',instructions:'先说明双方的工作，再核对时间安排。'};
  const changed=editPersonalMethod(db,self,method.id,edit).method;
  assert.equal(changed.revision,2);assert.equal(changed.instructions,edit.instructions);
  assert.throws(()=>editPersonalMethod(db,self,method.id,edit),status(409));
  const deleted=editPersonalMethod(db,self,method.id,{revision:2,action:'delete'}).method;
  assert.ok(deleted.deletedAt);
  const seen=savePersonalMethod(db,self,request(candidate));assert.deepEqual(seen.method,deleted);assert.equal(seen.created,false);
  assert.throws(()=>editPersonalMethod(db,self,method.id,{...edit,revision:3}),status(409));
  const restored=editPersonalMethod(db,self,method.id,{revision:3,action:'restore'}).method;
  assert.equal(restored.deletedAt,undefined);assert.equal(restored.name,edit.name);
  assert.equal(candidates(db)[0].method?.revision,4);
  for(const instructions of ['<script>复制</script>','/Users/private/1.xlsx','密码=敏感','报价3000元','自动发送给对方','https://private.test/','']){
    assert.throws(()=>editPersonalMethod(db,self,method.id,{...edit,revision:4,instructions}),status(400));
  }
  assert.equal(personalMethodLibrary(db,self).methods[0].revision,4);
});

test('styles are explicitly opt-in, independent of edits, scoped by type and revocable without old-tab reactivation',()=>{
  const {db,method}=saved();
  assert.equal(methodPreferenceInstruction(db,self,privateInput),'');
  const pref=saveMethodPreference(db,self,{revision:1,preferenceRevision:0,styles:['compare','evidence']},method.id).preference;
  assert.equal(pref.kind,'parkProposal');assert.equal(pref.revision,1);
  const text=methodPreferenceInstruction(db,self,privateInput);
  assert.match(text,/并排对照/);assert.match(text,/资料出处/);assert.doesNotMatch(text,/9999|红帆|home/);
  for(const request of ['给我一个经营诊断','做活动现场指南','做一份合作方案','这次不用之前的偏好，做园区提案','园区提案和经营分析',
    '先关掉偏好，做园区合作提案','这次做园区提案，把偏好停用','不要写园区合作方案，只统计参与人数']){
    assert.equal(methodPreferenceInstruction(db,self,request),'');
  }
  editPersonalMethod(db,self,method.id,{revision:1,action:'delete'});
  assert.equal(methodPreferenceInstruction(db,self,privateInput),text);
  for(const styles of [['compare','compare'],['__proto__'],['偷取资料']]){
    assert.throws(()=>saveMethodPreference(db,self,{preferenceRevision:1,kind:'parkProposal',styles}),status(400));
  }
  const revoked=saveMethodPreference(db,self,{preferenceRevision:1,kind:'parkProposal',styles:[]});
  assert.equal(revoked.preference.revision,2);assert.equal(methodPreferenceInstruction(db,self,privateInput),'');
  assert.throws(()=>saveMethodPreference(db,self,{preferenceRevision:0,kind:'parkProposal',styles:['compare']}),status(409));
});

test('every method operation rechecks workspace and owner, including a revoked in-flight membership',()=>{
  const {db,method,candidate}=saved();
  saveMethodPreference(db,self,{kind:'parkProposal',styles:['action'],preferenceRevision:0});
  for(const scope of [other,second]){
    assert.deepEqual(personalMethodLibrary(db,scope),{methods:[],preferences:[]});
    assert.equal(methodPreferenceInstruction(db,scope,privateInput),'');
    assert.throws(()=>personalMethodCandidates(db,scope,'t'),status(404));
    assert.throws(()=>savePersonalMethod(db,scope,request(candidate)),status(404));
    assert.throws(()=>editPersonalMethod(db,scope,method.id,{revision:1,action:'delete'}),status(404));
    assert.throws(()=>saveMethodPreference(db,scope,{revision:1,preferenceRevision:0,styles:['plain']},method.id),status(404));
  }
  db.workspaceMembers[0].status='disabled';
  assert.throws(()=>personalMethodLibrary(db,self),status(403));
  assert.throws(()=>personalMethodCandidates(db,self,'t'),status(403));
  assert.throws(()=>savePersonalMethod(db,self,request(candidate)),status(403));
  assert.throws(()=>editPersonalMethod(db,self,method.id,{revision:1,action:'delete'}),status(403));
  assert.throws(()=>saveMethodPreference(db,self,{preferenceRevision:1,kind:'parkProposal',styles:[]}),status(403));
  assert.throws(()=>methodPreferenceInstruction(db,self,privateInput),status(403));
});

test('HTTP library trusts the authenticated scope only, and repeated saves return the original receipt',async t=>{
  const data=sample(),{db}=data;cloud(data);
  const store:Store={read:async()=>db,mutate:async fn=>fn(db)};
  const app=express();app.use(express.json());
  installPersonalMethodRoutes(app,[(req,_res,next)=>{req.user=db.users[0];req.workspaceId=self.workspaceId;next();}],store);
  const server=app.listen(0,'127.0.0.1');t.after(()=>{server.close();});await once(server,'listening');
  const root=`http://127.0.0.1:${(server.address() as AddressInfo).port}/api/personal-methods`;
  const result=await fetch(root+'/candidates?taskId=t');
  assert.equal(result.status,200);assert.match(result.headers.get('cache-control')??'',/no-store/);
  const body=request((await result.json()).candidates[0]);
  const post=(payload:unknown)=>fetch(root,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
  assert.equal((await post({...body,workspaceId:second.workspaceId})).status,400);
  const a=await (await post(body)).json(),b=await (await post(body)).json();
  assert.ok(a.created);assert.equal(b.created,false);assert.equal(b.method.id,a.method.id);
  const changed=await fetch(root+'/'+a.method.id,{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({revision:1,action:'delete'})});
  assert.equal(changed.status,200);assert.ok((await changed.json()).method.deletedAt);
  db.users[0].enabled=false;
  assert.equal((await fetch(root)).status,403);
});
