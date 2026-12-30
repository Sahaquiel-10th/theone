import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {coordinatorDrafts,saveCoordinatorDraft,markCoordinatorDraft} from './coordinatorDrafts';
import {coordinatorDialogue} from './coordinatorDialogue';
import type {CoordinatorSubmission} from './useCoordinator';
import type {Message} from './preview/dispatchPreviewState';

// Exercise the handlers wired to the real main conversation, including all
// composer setters. A test of the serialized submission alone misses UI loss.
const main=readFileSync(new URL('./main.tsx',import.meta.url),'utf8');
const render=main.slice(main.indexOf('  function renderMainConversation('),main.indexOf('  function renderStory('));
const code=ts.transpileModule(render,{compilerOptions:{target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.React,module:ts.ModuleKind.None}}).outputText;
const mount=new Function('context',`with(context){${code};return renderMainConversation();}`) as (context:object)=>{
  onContinue:(message:Message)=>Promise<void>;onRestore:(message:Message)=>Promise<void>;
};
const text='请整理成表格',failure={code:'local_device_offline',stage:'accepting',outcome:'not_started'} as const;
function rejected(user:string,workspace:string,label:string){
  const operationId=randomUUID();
  saveCoordinatorDraft(user,workspace,{text,operationId,attachmentIds:['file-'+label],featureIds:['feature-'+label],
    boundTaskId:'task-'+label,modelId:'model-'+label,outputDestination:'local',localExecution:true});
  markCoordinatorDraft(user,workspace,operationId,'failed',{failure});
  return operationId;
}
function fixture(){
  const userId=randomUUID(),workspaceId=randomUUID(),reads:string[]=[],sent:CoordinatorSubmission[]=[],confirmations:string[]=[];
  const original={id:'answer',role:'assistant',text:'上文',finishReason:'length'} as const;
  const composer={content:'',attachments:[] as {id:string}[]},features={current:[] as {id:string}[]};
  const restoreContext={userId,workspaceId,topicId:"",uploadingAttachments:false,composeMode:'chat',outputDestination:'notion',draftModelId:'next-model',boundTask:'next-task',pending:false};
  const state={error:'',model:restoreContext.draftModelId,web:true,destination:restoreContext.outputDestination,task:restoreContext.boundTask as string|null,accept:true};
  const context={
    coordinatorDrafts,restoreSequence:{current:0},restoreContext,restoreContextRef:{current:{...restoreContext}},
    currentDraftRef:{current:composer},selectedFeaturesRef:features,restoredCoordinatorSubmission:{current:null as CoordinatorSubmission|null},
    React:{createElement:(_:unknown,props:object)=>props},CoordinatorConversation:1,renderCoordinatorRecovery:()=>{},mainTurns:()=>[],replyControls:()=>null,
    requestAnimationFrame:()=>{},view:'chat',preview:{state:{dialogue:[original],tasks:[]}},
    confirm:(prompt:string)=>{confirmations.push(prompt);return state.accept;},
    setError:(s:string)=>state.error=s,setContent:(s:string)=>composer.content=s,
    setPendingAttachments:(a:{id:string}[])=>composer.attachments=a,setFeatureForNext:(f:{id:string}[])=>features.current=f,
    setWebSearch:(enabled:boolean)=>state.web=enabled,setDraftModelId:(id:string)=>state.model=id,
    setOutputDestination:(v:string)=>state.destination=v,
    api:async(path:string)=>{
      reads.push(path);const id=path.split('/').at(-1)!;
      return id.startsWith('file-')?{attachment:{id,status:'ready'}}:{id,name:'skill'};
    },
    coordinator:{enabled:true,state:{pending:false,boundTask:'next-task'},snapshot:{conversation:{messages:[{...original,modelId:'original-model'}]}},
      submit:async(input:CoordinatorSubmission)=>{sent.push(input);},load:async(id:string)=>{reads.push(id);},
      dispatch:(action:{taskId:string|null})=>state.task=action.taskId},
  };
  const messages=()=>coordinatorDialogue({userId,messages:[],drafts:coordinatorDrafts(userId,workspaceId),outgoing:null,failureReply:null}).filter(m=>m.role==='user');
  const {onContinue,onRestore}=mount(context);
  return {userId,workspaceId,context,state,features,composer,original,sent,reads,confirmations,messages,onContinue,onRestore};
}
test('continue only submits the truncated reply, leaving even a file-only draft and its destination untouched',async()=>{
  for(const content of ['', '新客户资料']){
    const f=fixture();
    f.composer.content=content;f.composer.attachments=[{id:'file-C'}];f.features.current=[{id:'feature-C'}];
    f.context.restoredCoordinatorSubmission.current={text:content,operationId:'draft-C',localExecution:true};
    await f.onContinue(f.original);
    assert.equal(f.sent.length,1);const {operationId,text,...payload}=f.sent[0];
    assert.ok(operationId);assert.match(text,/接着上一条/);assert.doesNotMatch(text,/新客户资料/);
    assert.deepEqual(payload,{modelId:'original-model',attachmentIds:[],featureIds:[],featureApprovals:[],confirmedExternal:false,webSearch:false,localExecution:false,outputDestination:'chat'});
    assert.deepEqual(f.composer,{content,attachments:[{id:'file-C'}]});assert.deepEqual(f.features.current,[{id:'feature-C'}]);
    assert.equal(f.context.restoredCoordinatorSubmission.current?.operationId,'draft-C');
    assert.equal(f.state.task,'next-task');assert.equal(f.state.destination,'notion');assert.equal(f.state.web,true);assert.equal(f.state.error,'');
    assert.match(f.confirmations[0],/额度/);
  }
});
test('cancel, pending and transport failure leave the draft intact',async()=>{
  const f=fixture();f.composer.content='new';f.state.accept=false;
  await f.onContinue(f.original);f.state.accept=true;f.context.coordinator.state.pending=true;
  await f.onContinue(f.original);assert.equal(f.sent.length,0);
  f.context.coordinator.state.pending=false;f.context.coordinator.submit=async()=>{throw new Error('offline');};
  await f.onContinue(f.original);assert.equal(f.state.error,'offline');assert.equal(f.composer.content,'new');
});
test('equal text restores the clicked operation and its own task for local and durable rejection rows',async()=>{
  for(const reloaded of [false,true]){
    const f=fixture(),a=rejected(f.userId,f.workspaceId,'A'),b=rejected(f.userId,f.workspaceId,'B');
    const messages=reloaded?coordinatorDialogue({userId:f.userId,drafts:coordinatorDrafts(f.userId,f.workspaceId),outgoing:null,failureReply:null,
      messages:[a,b].map(id=>({id:'server-'+id,role:'user',content:text,createdAt:'2026-11-01T00:00:00Z',rejectedSubmission:{operationId:id,failure}}))}):f.messages();
    assert.deepEqual(messages.map(m=>m.restoreOperationId),[a,b]);
    await f.onRestore(messages[0]);
    assert.equal(f.state.error,'');assert.deepEqual(f.reads,['/api/attachments/file-A','/api/features/feature-A','task-A']);
    assert.equal(f.composer.content,text);assert.equal(f.composer.attachments[0].id,'file-A');assert.equal(f.features.current[0].id,'feature-A');
    assert.equal(f.state.task,'task-A');assert.equal(f.state.model,'model-A');assert.equal(f.state.destination,'local');
    assert.equal(f.context.restoredCoordinatorSubmission.current?.operationId,a);assert.equal(f.sent.length,0);
  }
});
test('an unresolved outgoing request cannot put its restore action on another saved turn with identical text',()=>{
  const messages=coordinatorDialogue({userId:'owner',drafts:[],failureReply:null,messages:[{id:'saved',role:'user',content:text,createdAt:'t'}],
    outgoing:{id:'missing',text,priorIds:[],failed:true}});
  assert.equal(messages[0].restoreOperationId,undefined);assert.equal(messages[1].restoreOperationId,'missing');
});
test('new text, attachment, upload or selected feature blocks restoration both before and during validation',async()=>{
  for(const during of [false,true])for(const kind of ['text','file','skill','upload']){
    const f=fixture();rejected(f.userId,f.workspaceId,'A');
    function edit(){
      if(kind==='text')f.composer.content='C';
      if(kind==='file')f.composer.attachments=[{id:'file-C'}];
      if(kind==='skill')f.features.current=[{id:'feature-C'}];
      if(kind==='upload')f.context.restoreContextRef.current.uploadingAttachments=true;
    }
    if(!during)edit();
    const pending=f.onRestore(f.messages()[0]);
    if(during)edit();
    await pending;
    if(!during)assert.deepEqual(f.reads,[]);
    assert.equal(f.composer.content,kind==='text'?'C':'');assert.deepEqual(f.composer.attachments,kind==='file'?[{id:'file-C'}]:[]);
    assert.deepEqual(f.features.current,kind==='skill'?[{id:'feature-C'}]:[]);assert.equal(f.state.task,'next-task');assert.match(f.state.error,/放回输入框/);
  }
});
test('failed validation and a workspace switch never partially apply the recovered submission',async()=>{
  for(const change of ['workspace','user','error']){
    const f=fixture();rejected(f.userId,f.workspaceId,'A');
    if(change==='error')f.context.api=async()=>{throw new Error('附件已过期');};
    const pending=f.onRestore(f.messages()[0]);
    if(change==='workspace')f.context.restoreContextRef.current.workspaceId=randomUUID();
    if(change==='user')f.context.restoreContextRef.current.userId=randomUUID();
    await pending;assert.equal(f.state.task,'next-task');assert.equal(f.composer.content,'');assert.deepEqual(f.composer.attachments,[]);
    assert.equal(f.state.error,change==='error'?'附件已过期':'');
  }
});
test('no matching draft in this account offers only explicit text recovery, even if another operation has the same text',async()=>{
  const f=fixture();rejected(f.userId,f.workspaceId,'B');
  const other=rejected(f.userId,randomUUID(),'other-workspace');
  const message={...f.messages()[0],restoreOperationId:other};
  f.state.accept=false;await f.onRestore(message);assert.equal(f.composer.content,'');
  f.state.accept=true;await f.onRestore(message);assert.match(f.confirmations[0],/只能把文字/);
  assert.deepEqual(f.reads,[]);assert.equal(f.composer.content,text);assert.equal(f.state.task,null);
  assert.equal(f.state.destination,'chat');assert.deepEqual(f.composer.attachments,[]);assert.deepEqual(f.features.current,[]);
});
test('a previous topic only restores plain text after explicit consent and a switch during validation cancels restore',async()=>{
  const f=fixture();rejected(f.userId,f.workspaceId,'A');
  f.context.restoreContext.topicId=f.context.restoreContextRef.current.topicId='new-topic';
  f.state.accept=false;await f.onRestore(f.messages()[0]);assert.equal(f.composer.content,'');
  f.state.accept=true;await f.onRestore(f.messages()[0]);assert.match(f.confirmations[0],/之前的话题/);
  assert.deepEqual(f.reads,[]);assert.deepEqual(f.composer,{content:text,attachments:[]});
  assert.equal(f.state.task,null);assert.equal(f.context.restoredCoordinatorSubmission.current,null);
  assert.equal(f.state.destination,'chat');assert.deepEqual(f.features.current,[]);
  const g=fixture();rejected(g.userId,g.workspaceId,'B');
  const pending=g.onRestore(g.messages()[0]);g.context.restoreContextRef.current.topicId='new-topic';
  await pending;assert.equal(g.composer.content,'');assert.equal(g.state.task,'next-task');
  assert.equal(g.context.restoredCoordinatorSubmission.current,null);
});
