import assert from 'node:assert/strict';
import test from 'node:test';
import {projectGate,projectRoute,prepareReplyWork,undoReplyWork,replyWorkRequest,type ProjectTurnInput} from './projectExecution';
import {submitProjectTurn,type ProjectInput} from './projectCodexSubmission';
import {ApiError,type api as Api} from './oneApi';
import type {LocalDeviceReadiness} from './localDeviceReadiness';

const request:ProjectTurnInput={project:true,text:'补一列负责人',image:false,skills:false,notion:false,mode:'codex'};
test('project send uses Codex, with explicit boundaries for tools and discussion',()=>{
  const route=(patch:Partial<ProjectTurnInput>)=>projectRoute({...request,...patch});
  assert.equal(route({}),'codex');
  assert.equal(route({project:false}),'legacy');
  assert.equal(route({image:true}),'image');
  assert.equal(route({skills:true}),'skill');
  assert.equal(route({notion:true}),'notion');
  assert.equal(route({text:'把刚才这篇原文保存到 Notion'}),'notion');
  assert.equal(route({text:'先讨论，不要写入 Notion',notion:true}),'chat');
  assert.equal(route({text:'先别改，谈谈你的思路',skills:true}),'chat');
  assert.equal(route({text:'只讨论，能不能用 Codex 改这里？'}),'chat');
  assert.equal(route({mode:'chat',text:'用本机工具处理文件，写入 Notion'}),'chat');
});
const device:LocalDeviceReadiness={checkedAt:new Date().toISOString(),ready:true,reason:'ready',platform:'macos',connected:true,folder:{state:'ready',targetName:'/test'},executor:{state:'ready',installedSource:'managed'}};
test('waiting, uncertain, old Windows and missing folder states have a next action and cannot start',()=>{
  const good={device,verified:true,checking:false,failed:false,running:false,waitingReceipt:false,busy:false};
  assert.equal(projectGate(good),undefined);
  const renewing={...good,checking:true,device:undefined,backgroundCheck:true};
  assert.equal(projectGate(renewing),undefined);
  assert.ok(projectGate({...renewing,cannotResume:'请核对原会话'}));
  assert.ok(projectGate({...renewing,waitingReceipt:true}));
  assert.ok(projectGate({...good,verified:false}));
  assert.ok(projectGate({...good,running:true}));
  assert.equal(projectGate({...good,waitingReceipt:true})?.action,'status');
  assert.equal(projectGate({...good,device:{...device,connected:false}})?.action,'check');
  assert.equal(projectGate({...good,device:{...device,platform:'windows'}})?.action,'settings');
  assert.equal(projectGate({...good,device:{...device,folder:{state:'unselected'}}})?.action,'folder');
  assert.equal(projectGate({...good,cannotResume:'找不到原会话'})?.action,'new');
});
const input:ProjectInput={conversationId:'c',expectedProjectId:'p',expectedExecutionId:'e',expectedRound:2,content:'继续',attachmentIds:[]};
const task={conversationId:'c',userId:'u',workspaceId:'w',provider:'codex',status:'running',id:'e',reportRound:3,updatedAt:new Date().toISOString()};
const ok={accepted:true,acceptedRound:3,task,events:[]};
test('lost submission only reads back the same scoped operation, with no second dispatch',async()=>{
  const calls:string[]=[];
  let operationId='';
  const api=(async(path:string,init?:RequestInit)=>{
    calls.push(path);
    if(init?.method==='POST'){operationId=JSON.parse(String(init.body)).operationId;throw Error('lost response');}
    return ok;
  }) as typeof Api;
  assert.equal((await submitProjectTurn(api,'u','w',input)).task.id,'e');
  assert.deepEqual(calls,['/api/executions/project','/api/executions/project/'+operationId+'?conversationId=c&projectId=p']);
});
test('wrong account, conversation, execution or old round is not proof. Retry keeps its original ID',async()=>{
  const ids=new Set<string>();
  for(const bad of [{...ok,acceptedRound:2},...[{userId:'v'},{workspaceId:'v'},{id:'e2'},{reportRound:2},{provider:'local_agent'},{conversationId:'c2'}].map(v=>({...ok,task:{...task,...v}}))]){
    const api=(async(_path:string,init?:RequestInit)=>{
      if(init?.method==='POST')ids.add(JSON.parse(String(init.body)).operationId);
      return bad;
    }) as typeof Api;
    await assert.rejects(submitProjectTurn(api,'u','w',input),/草稿已保留/);
  }
  assert.equal(ids.size,1);
  await submitProjectTurn((async()=>ok) as unknown as typeof Api,'u','w',input);
  await submitProjectTurn((async()=>({...ok,acceptedRound:0,task:{...task,id:'new',reportRound:0}})) as unknown as typeof Api,'u','w',input,'local_agent');
});
test('definite refusal is visible with no polling or alternate model',async()=>{
  let count=0;
  const api=(async()=>{count++;throw new ApiError('请检查授权',undefined,409,'PROJECT_DENIED',false,undefined,false);}) as typeof Api;
  await assert.rejects(submitProjectTurn(api,'u','w',input),/检查授权/);
  assert.equal(count,1);
});

test('working from a reply suggests an editable request without putting the source in the instruction',()=>{
  const first=prepareReplyWork('m1','##  春季清单\n  **报到**','p1','','chat');
  assert.equal(first.selection.preview,'春季清单 报到');
  assert.equal(first.draft,replyWorkRequest);
  assert.equal(projectRoute({...request,text:first.draft}),'codex');
  const other=prepareReplyWork('m2','第二条','p1',first.draft,'codex',first.selection);
  assert.equal(other.selection.id,'m2');
  assert.equal(other.selection.originalMode,'chat');
  assert.equal(undoReplyWork(other.draft,other.selection),'');
  assert.equal(undoReplyWork('改成表格',other.selection),'改成表格');
});
test('a pre-existing draft belongs to the user even when it matches the suggestion',()=>{
  for(const text of [replyWorkRequest,'先聊聊，不改文件','把它整理成表格']){
    const {draft,selection}=prepareReplyWork('m','回复','p',text,'codex');
    assert.equal(draft,text);
    assert.equal(undoReplyWork(draft,selection),text);
    assert.equal(selection.originalMode,'codex');
  }
});
