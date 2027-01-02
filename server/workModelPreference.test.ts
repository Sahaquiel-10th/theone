import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import {once} from 'node:events';
import type {Database,ExecutionTask,ModelConfig} from './types.js';
import type {Store} from './db.js';
import {CodexGateway} from './codexGateway.js';
import {installWorkModelRoutes,saveWorkModel,workModelStatus} from './workModelPreference.js';
import {publicUser} from './serializers.js';
import {defaultTaskValues} from './aiTaskConfig.js';
import {executionUsageByTask} from './executionUsage.js';

const owner={userId:'a',workspaceId:'wa'};
const stream={model:'one-executor',stream:true,input:'synthetic'};
function fixture(){
  const primary:ModelConfig={id:'default',name:'Astra',kind:'chat',enabled:true,protocol:'openai',
    model:'wire-default',apiKey:'fixture-secret',provider:'supplier-private',baseUrl:'https://supplier.example/v1',
    inputPowerPerMillion:2,outputPowerPerMillion:4,costInputPowerPerMillion:1,costOutputPowerPerMillion:2,
    systemPrompt:'primary instruction',isDefault:true,createdAt:'2026-01-01'};
  const alternative={...primary,id:'approved',name:'Alternate',model:'wire-alternate',outputPowerPerMillion:9,
    apiKey:'alternate-secret',systemPrompt:'alternate instruction',isDefault:false};
  const task={...owner,id:'t',provider:'codex',conversationId:'c',deviceId:'da',installationId:'a'.repeat(32),
    status:'queued',reportRound:0} as ExecutionTask;
  const db={
    settings:{aiTasks:{codex_execution:{published:{...defaultTaskValues('codex_execution'),modelId:primary.id,prompt:'published work instruction'}}}},
    models:[primary,alternative,{...primary,id:'chat'}, {...primary,id:'other-protocol',protocol:'anthropic'},
      {...primary,id:'invalid-price',outputPowerPerMillion:-1},{...primary,id:'image',kind:'image'},
      {...primary,id:'inactive',enabled:false},{...primary,id:'blank-key',apiKey:' '},{...primary,id:'invalid-url',baseUrl:'http://example.invalid'}],
    users:[{id:'a',enabled:true,preferredModelId:'chat'},{id:'b',enabled:true}],
    workspaces:[{id:'wa',status:'active'},{id:'wb',status:'active'}],
    workspaceMembers:[owner,{userId:'a',workspaceId:'wb'},{userId:'b',workspaceId:'wa'}],
    oneKeyDevices:[{...owner,id:'da',status:'active'}],executionTasks:[task],executionEvents:[],messages:[],
    powerAccounts:[{...owner,id:'pa',balanceMicros:10000000}],powerLedger:[],modelUsageRecords:[],auditLogs:[],
  } as unknown as Database;
  const calls:{model:string;instructions:string;key:string|null}[]=[];
  const store:Store={read:async()=>db,mutate:async f=>f(db)};
  const options={enabled:true,baseUrl:'https://one.example/api/executor-gateway/v1',modelId:'default',
    approvedModelIds:db.models.map(m=>m.id).filter(k=>k!=='chat'),
    fetch:async(_url:Parameters<typeof fetch>[0],init?:RequestInit)=>{
      const body=JSON.parse(String(init?.body));
      calls.push({model:body.model,instructions:body.instructions,key:new Headers(init?.headers).get('authorization')});
      const events=[{type:'response.created',response:{id:'r',model:body.model}},
        {type:'response.output_text.delta',item_id:'i',delta:'ok'},
        {type:'response.completed',response:{status:'completed',model:body.model,usage:{input_tokens:10,output_tokens:5,total_tokens:15}}}];
      return new Response(events.map(e=>'data: '+JSON.stringify(e)+'\n\n').join(''),{headers:{'content-type':'text/event-stream'}});
    }};
  let proof=()=>{};
  const gateway=new CodexGateway(store,async()=>proof(),options);
  const status=(scope=owner)=>workModelStatus(db,scope,gateway);
  const save=(modelId:string|null,revision=status().revision)=>saveWorkModel(db,owner,gateway,{modelId,revision},'request-1');
  const invoke=(token:string)=>gateway.responses(token,stream,new AbortController().signal,()=>{});
  return {store,db,task,gateway,status,save,calls,invoke,options,proof:(f:()=>void)=>{proof=f}};
}

test('work catalogue is restricted to enabled, priced, approved Responses models and never exposes channel details',()=>{
  const {status,save,db,gateway,options}=fixture();
  const initial=status();
  assert.deepEqual(initial.models,[{id:'default',name:'Astra'},{id:'approved',name:'Alternate'}]);
  for(const m of db.models.slice(2))assert.throws(()=>save(m.id));
  assert.doesNotMatch(JSON.stringify(initial),/wire-|apiKey|secret|supplier|prompt|Power|baseUrl|binding/);
  assert.equal(initial.selection,'one');
  const chosen=save('approved');
  assert.equal(chosen.selectedModelId,'approved');
  assert.throws(()=>save('default',initial.revision));
  assert.equal(db.users[0].preferredModelId,'chat');
  assert.equal(status({userId:'b',workspaceId:'wa'}).selection,'one');
  assert.equal(status({userId:'a',workspaceId:'wb'}).selection,'one');
  assert.throws(()=>status({userId:'b',workspaceId:'wb'}));
  assert.doesNotMatch(JSON.stringify(publicUser(db.users[0])),/workModel|approved/);
  options.approvedModelIds=[];
  assert.equal(status().selection,'unavailable');
  assert.equal(gateway.configured(db,owner),false);
  assert.equal(save(null).selection,'one');
  assert.equal(gateway.configured(db,owner),true);
});

test('routing, credentials and ONE billing follow the same frozen model per grant while chat remains independent',async()=>{
  const f=fixture();
  f.save('approved');
  const cfg=await f.gateway.prepare(f.task);
  f.save(null);
  const renewed=await f.gateway.prepare(f.task);
  await assert.rejects(f.invoke(cfg.token));
  await f.invoke(renewed.token);
  assert.equal(f.calls[0].model,'wire-alternate');
  assert.equal(f.calls[0].key,'Bearer alternate-secret');
  assert.match(f.calls[0].instructions,/alternate instruction[\s\S]*published work instruction/);
  assert.doesNotMatch(f.calls[0].instructions,/primary instruction/);
  assert.equal(f.db.modelUsageRecords[0].modelId,'approved');
  assert.equal(f.db.modelUsageRecords[0].chargedMicros,65);
  assert.deepEqual(executionUsageByTask(f.db,owner,[f.task]).get(f.task.id)?.roundModelNames,['Alternate']);
  f.task.reportRound=1;
  const next=await f.gateway.prepare(f.task);
  await f.invoke(next.token);
  assert.equal(f.calls[1].model,'wire-default');
  assert.equal(f.db.modelUsageRecords[1].chargedMicros,40);
  assert.equal(f.db.users[0].preferredModelId,'chat');
});

test('an unavailable personal model never falls back and a revoked route during proof never starts a charge',async()=>{
  for(const when of ['before','after','proof']){
    const f=fixture();f.save('approved');
    const revoke=()=>{f.db.models[1].baseUrl='https://another.example/v1'};
    if(when==='before'){
      revoke();await assert.rejects(f.gateway.prepare(f.task));
    }else{
      const cfg=await f.gateway.prepare(f.task);
      if(when==='after')revoke();else f.proof(revoke);
      await assert.rejects(f.invoke(cfg.token));
    }
    assert.equal(f.status().selection,'unavailable');
    assert.equal(f.calls.length,0);assert.equal(f.db.powerLedger.length,0);
  }
});

test('work model requests use verified session membership, reject stale or foreign writes and audit one scoped decision',async t=>{
  const f=fixture(),app=express();app.use(express.json());
  installWorkModelRoutes(app,f.gateway,f.store,[(req,res,next)=>{
    req.user={id:owner.userId} as typeof req.user;req.workspaceId=owner.workspaceId;
    res.locals.requestId='api-check';next();
  }]);
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  const url='http://127.0.0.1:'+(server.address() as {port:number}).port+'/api/me/work-model';
  const read=await fetch(url+'?workspaceId=wb');
  assert.equal(read.headers.get('cache-control'),'no-store');
  const {revision}=await read.json();
  const write=(more:Record<string,unknown>)=>fetch(url,{method:'PATCH',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({modelId:'approved',revision,...more})});
  assert.equal((await write({workspaceId:'wb'})).status,400);
  assert.equal((await write({})).status,200);
  assert.equal((await write({modelId:null})).status,409);
  assert.equal(f.db.auditLogs.length,1);assert.equal(f.db.auditLogs[0].workspaceId,'wa');
  f.db.workspaceMembers=f.db.workspaceMembers.filter(m=>m.workspaceId!=='wa');
  assert.equal((await fetch(url)).status,403);assert.equal((await write({modelId:null})).status,403);
});
