import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
import {localDeviceCanRequestExecution,type LocalDeviceReadiness} from './localDeviceReadiness';
import {coordinatorRestoredLocalIntent} from './coordinatorRestoredLocalIntent';
import {ApiError} from './oneApi';
import {coordinatorInputFeedback} from './coordinatorInput';
const source=readFileSync(new URL('./main.tsx',import.meta.url),'utf8');
const uploadDefaults={blockedUpload:undefined,setRemovedFromDraft:()=>{}};
const noAttachments={...uploadDefaults,uploadingAttachments:false,pendingAttachments:[],composeMode:'chat'};
function actual(start:string,end:string,name:string,context:Record<string,unknown>){
 const code=ts.transpileModule(source.slice(source.indexOf(start),source.indexOf(end)),{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.None}}).outputText;
 return new Function('context','coordinatorInputFeedback',`with(context){${code};return ${name};}`)(context,coordinatorInputFeedback) as (...args:any[])=>Promise<void>;
}
for(const text of ['为什么一直让我选文件夹？','刚才那篇文章做好了吗？','把这段保存成文档'])test(`local destination does not turn ${text} into an explicit local execution`,async()=>{
 const requests:unknown[]=[],executions:unknown[]=[];
 const send=actual('async function send(event: FormEvent)','async function retryFailedMessage','send',{...uploadDefaults,composeMode:'chat',outputDestination:'local',coordinator:{enabled:true},restoredCoordinatorSubmission:{current:null},content:text,preview:{enabled:true},sendMessage:async(...args:unknown[])=>{requests.push(args);},executeDraft:async(...args:unknown[])=>{executions.push(args);},targetConversation:null,document:{getElementById:()=>null}});
 await send({preventDefault(){}});assert.deepEqual(requests,[[text]]);assert.deepEqual(executions,[]);
});
test('the explicit execute button still sends an intentional localExecution flag',async()=>{
 const calls:unknown[]=[],context={...noAttachments,preparingExecution:false,executionBusy:false,localDevice:{ready:true,canRequestExecution:true},executionOriginRef:{current:null},pointFromElement:()=>({x:0,y:0}),executionPreparationRef:{current:null},coordinator:{enabled:true},setTakeoverTaskId(){},setPreparingExecution(){},transitionExecutionMode(){},sendMessage:async(...args:unknown[])=>{calls.push(args);return true;},refreshExecutionTasks:async()=>{}};
 const execute=actual('async function executeDraft(','async function sendExecutionMessage','executeDraft',context);
 await execute('create this file',{});assert.deepEqual(calls,[['create this file',true]]);
});
test('an existing task with a local preference sends its explanatory follow-up to the coordinator, not directly to the computer',async()=>{
 const calls:unknown[]=[],task={id:'task',modelId:'model'};
 const chats=new Map([['task',{folderId:'project-a'}]]);
 const continueThing=actual('async function continueThing(','useEffect(() => { if (demo.enabled)','continueThing',{projects:{enabled:true,index:{chats}},demo:{enabled:false},conversations:[task],thingDestinations:{task:'local'},models:[{id:'model',kind:'chat'}],coordinator:{enabled:true,direct:async(...args:unknown[])=>{calls.push(args);}},executeDraft(){throw new Error('An explanatory follow-up must not execute locally.');}});
 await continueThing('task','为什么又让我选目录？');assert.deepEqual(calls,[['task','为什么又让我选目录？',[],'local',[],'project-a']]);
 chats.clear();
 await assert.rejects(continueThing('task','处理文件'),/还没确认/);
 assert.equal(calls.length,1);
});
test('first-time folder selection is allowed only after an explicit local action; an inaccessible old folder is blocked',async()=>{
 const base:LocalDeviceReadiness={checkedAt:new Date().toISOString(),ready:false,connected:true,folder:{state:'unselected'},executor:{state:'ready',installedVersion:'0.4.29'},reason:'folder_unselected'};
 for(const value of [base,{...base,connected:false,folder:{state:'unknown'},executor:{state:'unknown'},reason:'offline'},{...base,folder:{state:'denied'},reason:'folder_denied'},{...base,folder:{state:'unavailable'},reason:'folder_unavailable'},{...base,executor:{state:'busy'},reason:'busy'}] as LocalDeviceReadiness[]){
  const calls:unknown[]=[],canRequestExecution=localDeviceCanRequestExecution(value);
  const execute=actual('async function executeDraft(','async function sendExecutionMessage','executeDraft',{...noAttachments,preparingExecution:false,executionBusy:false,localDevice:{ready:false,canRequestExecution},executionOriginRef:{current:null},pointFromElement:()=>({x:0,y:0}),executionPreparationRef:{current:null},coordinator:{enabled:true},setTakeoverTaskId(){},setPreparingExecution(){},transitionExecutionMode(){},sendMessage:async(...args:unknown[])=>{calls.push(args);return true;},refreshExecutionTasks:async()=>{}});
  await execute('create a new document',{});assert.equal(calls.length,value===base?1:0);assert.equal(value.ready,false);
 }
});
test('the real execute button accepts ready coordinator attachments only; existing execution continuation stays restricted',()=>{
 const disabled=source.slice(source.indexOf('aria-label={localDevice.canRequestExecution?')).match(/disabled=\{([^}]+)\}/)![1];
 const check=(context:Record<string,unknown>)=>new Function('context',`with(context){return ${disabled};}`)({content:'处理这张图',targetLoading:false,preparingExecution:false,executionBusy:false,localDevice:{canRequestExecution:true},...noAttachments,coordinator:{enabled:true},...context});
 assert.equal(check({pendingAttachments:[{id:'image',status:'ready'}]}),false);
 assert.equal(check({pendingAttachments:[{id:'document',status:'ready'}]}),false);
 for(const status of ['queued','parsing','failed',undefined])assert.equal(check({pendingAttachments:[{id:'image',status}]}),true);
 assert.equal(check({uploadingAttachments:true,pendingAttachments:[{id:'image',status:'ready'}]}),true);
 assert.equal(check({coordinator:{enabled:false},pendingAttachments:[{id:'image',status:'ready'}]}),true);
 const continuation=source.slice(source.indexOf('id="one-studio-send"'),source.indexOf('aria-label={localDevice.canRequestExecution?'));
 assert.match(continuation,/composeMode === "execution"[\s\S]*pendingAttachments.length > 0/);
});
test('executeDraft defends attachment eligibility before preparation so legacy and unfinished files cannot disappear',async()=>{
 for(const change of [{uploadingAttachments:true},{pendingAttachments:[{id:'file',status:'parsing'}]},{pendingAttachments:[{id:'file',status:undefined}]},{composeMode:'execution'},{coordinator:{enabled:false}},{conversationId:'legacy-task'}]){
  const calls:unknown[]=[],executionPreparationRef={current:null};
  const context={...noAttachments,pendingAttachments:[{id:'file',status:'ready'}],preparingExecution:false,executionBusy:false,localDevice:{canRequestExecution:true},executionOriginRef:{current:null},pointFromElement:()=>null,executionPreparationRef,coordinator:{enabled:true},setTakeoverTaskId(){},setPreparingExecution(){},transitionExecutionMode(){},setError(){},sendMessage:async(...args:unknown[])=>{calls.push(args);return true;},refreshExecutionTasks:async()=>{},...change};
  await actual('async function executeDraft(','async function sendExecutionMessage','executeDraft',context)('处理文件',{},change.conversationId);
  assert.deepEqual(calls,[]);assert.equal(executionPreparationRef.current,null);
 }
});
test('ready attachments traverse the actual executeDraft and sendMessage closures with exact IDs',async()=>{
 const submissions:Record<string,unknown>[]=[],files=[{id:'owned-image',status:'ready'},{id:'owned-document',status:'ready'}],noop=()=>{};
 const context:Record<string,any>={...noAttachments,reviewTopicDraft:{current:false},restoreContext:{topicId:'',boundTask:null},restoreContextRef:{current:{topicId:'',boundTask:null}},pendingAttachments:files,featurePicker:{close:noop},demo:{enabled:false},currentModel:{kind:'chat'},composeNew:false,draftAgentId:'',featureForNext:[],coordinatorFailedDraft:{current:null},executionPreparationRef:{current:null},currentDraftRef:{current:{content:'处理这两个文件'}},draftModelId:'router',canSearch:false,restoredCoordinatorSubmission:{current:null},setAwaitingExecutionOperationId:noop,setDraftModelId:noop,setContent:noop,setPendingAttachments:noop,setFeatureForNext:noop,setError:noop,setPreviewHome:noop,setHasSubmittedChat:noop,
  coordinator:{enabled:true,state:{pending:null,boundTask:null},submit:async(input:Record<string,unknown>,onQueued:()=>void)=>{onQueued();submissions.push(input);return input.operationId;}},preparingExecution:false,executionBusy:false,localDevice:{canRequestExecution:true},executionOriginRef:{current:null},pointFromElement:()=>null,setTakeoverTaskId:noop,setPreparingExecution:noop,transitionExecutionMode:noop,refreshExecutionTasks:async()=>{}};
 context.sendMessage=actual('async function sendMessage(','async function send(event: FormEvent)','sendMessage',context);
 await actual('async function executeDraft(','async function sendExecutionMessage','executeDraft',context)('处理这两个文件',{});
 assert.equal(submissions.length,1);assert.equal(submissions[0].localExecution,true);assert.deepEqual(submissions[0].attachmentIds,['owned-image','owned-document']);assert.equal(submissions[0].outputDestination,undefined);
 Object.assign(context,{projects:{enabled:true},modelPreference:{getSnapshot:()=>({phase:'ready'})},methodCommands:{current:null},outputDestination:'chat',notionWriteRequested:()=>false,document:{getElementById:()=>null}});
 await context.sendMessage('分析这两个附件');
 assert.deepEqual(submissions[1].attachmentIds,['owned-image','owned-document']);
 assert.equal(submissions[1].assistantOnly,undefined);
 context.pendingAttachments=[];
 await context.sendMessage('再帮我想想');
 assert.equal(submissions[2].assistantOnly,true);
});
test('only an exact user-restored local retry retains its execute intent; editing it into a question does not',async()=>{
 for(const changed of ['','text','topic']){
  const calls:unknown[]=[],executions:unknown[]=[],original={operationId:'original-operation',text:'create the original document',localExecution:true,modelId:'model',attachmentIds:[],featureIds:[],webSearch:false};
  const context={...uploadDefaults,composeMode:'chat',outputDestination:'local',coordinator:{enabled:true,state:{boundTask:null}},restoreContext:{topicId:changed==='topic'?'another-topic':''},restoredCoordinatorSubmission:{current:original},coordinatorRestoredLocalIntent,content:changed==='text'?'Why did the previous task stop?':original.text,draftModelId:'model',pendingAttachments:[],featureForNext:[],canSearch:false,localDevice:{canRequestExecution:true},preview:{enabled:true},sendMessage:async(...args:unknown[])=>{calls.push(args);},executeDraft:async(...args:unknown[])=>{executions.push(args);},targetConversation:null,document:{getElementById:()=>null}};
  await actual('async function send(event: FormEvent)','async function retryFailedMessage','send',context)({preventDefault(){}});
  assert.equal(executions.length,changed?0:1);assert.equal(calls.length,changed?1:0);
 }
});

function layeredExecution(options:{fail?:boolean;edit?:string;uploading?:boolean}={}){
 const main={content:'整理成表格',attachments:[{id:'other-private-file',status:options.uploading?'uploading':'ready'}]};
 let drafts:Record<string,string>={a:'整理成表格',b:'另一件事'};
 const calls:{path:string;payload:unknown}[]=[],errors:string[]=[];
 const context={
  view:'chat',preparingExecution:false,executionBusy:false,localDevice:{canRequestExecution:true},
  uploadingAttachments:options.uploading,pendingAttachments:main.attachments,composeMode:'chat',coordinator:{enabled:true},
  executionOriginRef:{current:null},pointFromElement:()=>null,executionPreparationRef:{current:null},user:{id:'user'},
  currentDraftRef:{current:main},setPreparingExecution(){},setPreparingConversationId(){},setTakeoverTaskId(){},
  setSelectedExecutionId(){},transitionExecutionMode(){},setError(value:string){errors.push(value);},
  chatSubmission:async()=> 'same-operation',stoppedExecutionIdsRef:{current:new Set()},rememberExecution(){},
  setThingDrafts(update:(old:Record<string,string>)=>Record<string,string>){drafts=update(drafts);},
  setContent(value:string){main.content=value;},loadThingMessages:async()=>{},
  api:async(path:string,request:RequestInit)=>{
   calls.push({path,payload:JSON.parse(String(request.body))});
   if(options.fail)throw new Error('本机暂时未连接，请检查本机连接');
   if(options.edit)drafts.a=options.edit;
   return {task:{id:'execution'},events:[]};
  },
 };
 const execute=actual('async function executeDraft(','async function sendExecutionMessage','executeDraft',context);
 return {main,calls,errors,get drafts(){return drafts;},run:()=>execute(drafts.a,{},'a','task')};
}

test('task-local execution does not inspect, submit or clear an identical main draft with ready or uploading attachments',async()=>{
 assert.match(source,/onExecuteDraft=\{[^}]*executeDraft\(text,source,id,'task'\)/);
 for(const uploading of [false,true]){
  const f=layeredExecution({uploading});
  await f.run();
  assert.deepEqual(f.calls,[{path:'/api/executions/from-input',payload:{conversationId:'a',content:'整理成表格',operationId:'same-operation'}}]);
  assert.deepEqual(f.drafts,{a:'',b:'另一件事'});assert.deepEqual(f.errors,[]);
  assert.deepEqual(f.main,{content:'整理成表格',attachments:[{id:'other-private-file',status:uploading?'uploading':'ready'}]});
 }
});
test('a late local execution success preserves edits in the task and a failure is returned to the originating task panel',async()=>{
 const changed=layeredExecution({edit:'下一个要求'});await changed.run();
 assert.equal(changed.drafts.a,'下一个要求');assert.equal(changed.main.content,'整理成表格');
 const failed=layeredExecution({fail:true});await assert.rejects(failed.run(),/请检查本机连接/);
 assert.deepEqual(failed.drafts,{a:'整理成表格',b:'另一件事'});assert.equal(failed.main.content,'整理成表格');
 assert.deepEqual(failed.errors,[],'failure must not replace the main composer feedback');
});

test('a full account never sends the partial selection without an explicit decision',async()=>{
 for(const confirmed of [false,true]){
  const sent:string[]=[];
  const context={composeMode:'chat',outputDestination:'local',coordinator:{enabled:true},restoredCoordinatorSubmission:{current:null},
   content:'主持人资料',preview:{enabled:true},sendMessage:(value:string)=>sent.push(value),blockedUpload:{files:[{}]},
   confirmAction:async()=>confirmed,setRemovedFromDraft:()=>{},setBlockedUpload:()=>{}};
  await actual('async function send(event: FormEvent)','async function retryFailedMessage','send',context)({preventDefault(){}});
  assert.deepEqual(sent,confirmed?['主持人资料']:[]);
 }
});
test('after making space, retry creates only files that did not fit and leaves the draft intact',async()=>{
 const handles=['日程.txt','介绍.txt','提纲.txt'].map(name=>new File(['ab'],name,{type:'text/plain'}));
 const created:string[]=[],draft={current:{content:'保留这句话',attachments:[] as {id:string}[]}};
 let remaining:File[]|undefined;
 const ctx={...noAttachments,composeKeyRef:{current:'new'},resolvedDraftKey:(v:string)=>v,activeAgent:undefined,currentModel:{kind:'chat'},
  draftsRef:{current:{}},currentDraftRef:draft,capabilities:{attachments:{maxFiles:5,maxBytes:200}},setUploadingAttachments:()=>{},
  setPendingAttachments:()=>{},setError:(text:string)=>assert.equal(text,''),retryScope:'new',retryScopeRef:{current:'new'},ApiError,
  setBlockedUpload:(value?:{files:File[]})=>{remaining=value?.files;},
  api:async(path:string,opts:RequestInit)=>{
   if(path==='/api/attachments/uploads'){
    const {filename}=JSON.parse(String(opts.body));created.push(filename);
    if(created.length===2)throw new ApiError('空间已满',undefined,400,'ATTACHMENT_SPACE_FULL');
    return {attachment:{id:filename,status:'uploading'},chunkBytes:4096};
   }
   assert.notEqual(opts.method,'DELETE');
   return {uploadedBytes:2};
  }};
 const upload=actual('async function uploadAttachments(','function removePendingAttachment(','uploadAttachments',ctx);
 await upload(handles);
 assert.deepEqual(remaining,handles.slice(1));
 await upload(remaining);
 assert.equal(remaining,undefined);
 assert.deepEqual(created,['日程.txt','介绍.txt','介绍.txt','提纲.txt']);
 assert.deepEqual(draft.current.attachments.map(f=>f.id),handles.map(f=>f.name));
 assert.equal(draft.current.content,'保留这句话');
});
