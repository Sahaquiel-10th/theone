import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultTaskValues, updateTaskConfig } from './aiTaskConfig.js';
import { CoordinatorService, type WorkScope } from './coordinatorService.js';
import type { Store } from './db.js';
import type { ToolChatResult } from './modelGateway.js';
import type { Database, ModelConfig } from './types.js';

const first = {userId:'owner',workspaceId:'one'};
const second = {userId:'other',workspaceId:'two'};
const verify = async()=>{};
const reply = (content:string): ToolChatResult => ({
  content, finishReason:'stop', toolCalls:[], usage:{inputTokens:10, outputTokens:10, totalTokens:20, source:'provider'}
});
async function until(done:()=>boolean){
  for(let n=0;n<300;n++){
    if(done())return;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail('synthetic worker did not settle');
}

function fixture(){
  const models=['router','worker'].map(id=>({
    id,name:id,enabled:true,kind:'chat',apiKey:'fixture-only',systemPrompt:'',isDefault:id==='worker',
    inputPowerPerMillion:1,outputPowerPerMillion:1,costInputPowerPerMillion:1,costOutputPowerPerMillion:1,
  })) as ModelConfig[];
  const owners=[first,second];
  let db={
    users:owners.map(s=>({id:s.userId,enabled:true,role:'admin',defaultWorkspaceId:s.workspaceId,createdAt:'now'})),
    workspaces:owners.map(s=>({id:s.workspaceId,status:'active'})),workspaceMembers:[...owners,{...first,workspaceId:'two'}],models,
    settings:{safetyRules:'synthetic',rechargeCnyPerPower:7},conversations:[],messages:[],chatOperations:[],
    knowledgeConnections:[],auditLogs:[],contextTraces:[],modelUsageRecords:[],attachments:[],powerLedger:[],
    powerAccounts:owners.map(s=>({...s,id:s.userId,balanceMicros:100e6,reservedMicros:0})),
  } as unknown as Database;
  for(const kind of ['coordinator','task_worker'] as const){
    updateTaskConfig(db.settings,models,kind,{revision:0,action:'draft',values:{
      ...defaultTaskValues(kind),enabled:true,modelId:kind==='coordinator'?'router':'worker',
    }},'owner','now');
    updateTaskConfig(db.settings,models,kind,{revision:1,action:'publish'},'owner','now');
  }
  // Like the production store, commits are serialized; separate reads may
  // observe the same snapshot before a queued mutation completes.
  let tail=Promise.resolve();
  const store:Store={
    read:async()=>structuredClone(db),
    mutate(fn){
      const next=tail.then(()=>{
        const draft=structuredClone(db);
        const result=fn(draft);
        db=draft;
        return result;
      });
      tail=next.then(()=>{},()=>{});
      return next;
    },
  };
  let release!:()=>void;
  const blocked=new Promise<void>(resolve=>{release=resolve;});
  let calls=0;
  const service=new CoordinatorService(store,{
    recallWithDiagnostics:async()=>({chunks:[],failures:[],status:'no_match'}),
  },{
    modelCall:async(model,messages)=>{
      if(model.id==='worker'){
        calls++;
        await blocked;
        return reply(JSON.stringify({outcome:'completed',content:'独立成果',summary:'已完成'}));
      }
      if(messages.at(-1)?.role==='tool')return reply('已交办。');
      if(messages.at(-1)?.content?.includes('只聊聊'))return reply('我在听。');
      const title=messages.at(-1)?.content ?? '归纳';
      const task={taskId:null,title,instruction:title,executorId:'general',featureIds:[]};
      return {...reply(''),toolCalls:[{id:'single',type:'function',function:{name:'delegate_task',arguments:JSON.stringify(task)}}]};
    },
    reportCall:async()=>reply('本轮已处理。'),
  });
  async function submit(s:WorkScope){
    for(let i=1;i<=4;i++){
      const receipt=await service.dispatch(s,{
        operationId:'continuity_task_'+s.workspaceId+'_'+i,text:'单独归纳第'+i+'项材料',budget:0.1,routeBudget:0.1,
      },verify);
      assert.equal(receipt.taskIds.length,1);
    }
  }
  const count=(scope: WorkScope,state:string)=>db.chatOperations!.filter(op=>
    op.workspaceId===scope.workspaceId&&op.userId===scope.userId&&op.workRun?.state===state).length;
  return {service,submit,release,count,calls:()=>calls};
}

test('overlapping wakeups respect the two-worker limit per owner and keep ONE available for chat',async()=>{
  const f=fixture();
  await f.submit(first);
  assert.equal(f.count(first,'queued'),4);
  try{
    // A dispatch and concurrent workspace refreshes can all wake one queue.
    const wakeups=await Promise.all([f.service.resume(first,verify),f.service.resume(first,verify),f.service.resume(first,verify)]);
    assert.equal(wakeups.reduce((sum,wake)=>sum+wake.started,0),2);
    await until(()=>f.calls()>=2);
    assert.equal(f.count(first,'running'),2);
    assert.equal(f.count(first,'queued'),2);
    const chat=await f.service.dispatch(first,{
      operationId:'continuity_follow_001',text:'只聊聊，不要执行。',budget:0.1,routeBudget:0.1,
    },verify);
    assert.equal(chat.message.content,'我在听。');
    assert.equal(chat.taskIds.length,0);
    assert.equal(f.count(first,'running'),2);
    assert.equal((await f.service.state(second)).tasks.length,0);
    assert.equal((await f.service.state({...first,workspaceId:'two'})).tasks.length,0);
    await f.submit(second);
    await f.service.resume(second,verify);
    await until(()=>f.calls()>=4);
    assert.equal(f.count(second,'running'),2);
    assert.equal(f.count(second,'queued'),2);
    assert.equal(f.count(first,'running'),2);
    assert.equal(f.calls(),4);
  }finally{f.release();}
  await until(()=>f.count(first,'completed')===4&&f.count(second,'completed')===4);
  assert.equal(f.calls(),8);
});
