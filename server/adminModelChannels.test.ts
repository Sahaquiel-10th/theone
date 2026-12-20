import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Database, ModelConfig} from './types.js';
import type {Store} from './db.js';
import {addChatModel, checkChatModel, requireReplacementKey} from './adminModelChannels.js';
import {decryptCredential, encryptCredential} from './knowledge/credentialCipher.js';
import {publicModel} from './serializers.js';
import {publicPrices, publishPricing, effectiveModel} from './modelPricing.js';
import {calculateModelPower} from './powerBilling.js';

const scope = {userId:'admin',workspaceId:'a',deviceId:'key',requestId:'req'};
const input = {name:'GPT-6.3 Astra',model:'gpt-6.3-astra',sourceModel:'gpt-6.1-sol',sourceProtocol:'openai'};
const second = {name:'Claude Fable 5.2',model:'claude-fable-5-2',sourceModel:'claude-opus-4-8',sourceProtocol:'anthropic'};
function fixture() {
  const initial:ModelConfig = {id:'g',name:'gpt6.1',kind:'chat',enabled:true,isDefault:false,provider:'gateway',protocol:'openai',
    baseUrl:'https://app.yylx.io/v1',model:input.sourceModel,apiKey:'test-only-a',encryptedApiKey:encryptCredential('test-only-a'),
    systemPrompt:'private settings',inputPowerPerMillion:5,outputPowerPerMillion:10,costInputPowerPerMillion:1,costOutputPowerPerMillion:2,createdAt:'2026-01-01'};
  return {users:[{id:'admin',enabled:true,role:'admin'}],workspaces:[{id:'a',status:'active'}],workspaceMembers:[{userId:'admin',workspaceId:'a'}],
    oneKeyDevices:[{id:'key',userId:'admin',workspaceId:'a',status:'active'}],auditLogs:[],models:[initial,
      {...initial,id:'c',name:'Claude',isDefault:true,model:second.sourceModel,protocol:'anthropic',apiKey:'test-only-b',encryptedApiKey:encryptCredential('test-only-b')}]} as unknown as Database;
}
const local = (db:Database):Store => ({read:async()=>db,mutate:async fn=>fn(db)});

test('channel reuse is restricted to the active admin Key, unchanged source and saved destination',async()=>{
  for (const mutate of [(d:Database)=>d.users[0].role='user',(d:Database)=>d.workspaceMembers[0].status='disabled',
    (d:Database)=>d.oneKeyDevices[0].workspaceId='other',(d:Database)=>d.oneKeyDevices[0].status='revoked',
    (d:Database)=>d.workspaces[0].status='suspended',(d:Database)=>d.models[0].apiKey='',
    (d:Database)=>d.models[0].baseUrl='https://app.yylx.io.evil.invalid/v1',(d:Database)=>d.models[0].kind='image']){
    const db=fixture();mutate(db);
    assert.throws(()=>addChatModel(db,scope,'g',input));
    db.models[0].enabled=false;
    await assert.rejects(checkChatModel(local(db),scope,'g',input.sourceModel,async()=>assert.fail()));
    assert.equal(db.models.length,2); assert.equal(db.auditLogs.length,0);
  }
  const db=fixture();
  for (const override of [{baseUrl:'https://other.invalid'},{apiKey:'abc'},{enabled:true},{sourceModel:'old'},{sourceProtocol:'anthropic'},{model:input.sourceModel}])
    assert.throws(()=>addChatModel(db,scope,'g',{...input,...override}));
  assert.throws(()=>requireReplacementKey(db.models[0],{baseUrl:'https://other.invalid',apiKey:' '}));
  assert.throws(()=>requireReplacementKey(db.models[0],{protocol:'anthropic'}));
  assert.doesNotThrow(()=>requireReplacementKey(db.models[0],{enabled:false}));
  assert.throws(()=>addChatModel(db,{...scope,workspaceId:'other'},'g',input));
});

test('two independent drafts retain the old default, private costs and credentials, with exact eight-tenths retail tiers',()=>{
  const db=fixture(), old=structuredClone(db.models);
  const g=addChatModel(db,scope,'g',input),c=addChatModel(db,scope,'c',second);
  assert.throws(()=>addChatModel(db,scope,'g',input));
  assert.deepEqual(db.models.slice(0,2),old);
  assert.deepEqual(publicPrices(db.models).map(m=>m.name),['GPT-6.1 Sol','Claude Opus 4.8']);
  assert.equal(publicModel({...old[0],model:'custom-private-route'}).name,'gpt6.1');
  assert.equal(publicModel({...old[1],name:'Custom'}).name,'Custom');
  for(const [i,row] of [g,c].entries()){
    const m=db.models[i+2];
    assert.equal(m.enabled,false);assert.equal(m.isDefault,false);assert.equal(m.pricing,undefined);
    assert.equal(m.nativeSearchMode,'explicit');assert.equal(m.systemPrompt,'');
    assert.equal(m.protocol,old[i].protocol);
    assert.equal(decryptCredential(m.encryptedApiKey!),old[i].apiKey);
    assert.notEqual(m.encryptedApiKey,old[i].encryptedApiKey);
    assert.doesNotMatch(JSON.stringify([row,db.auditLogs]),/test-only|encryptedApiKey|private settings/);
    assert.deepEqual(Object.keys(publicModel(m)).sort(),['id','isDefault','kind','name']);
  }
  const base={referenceInput:8,referenceOutput:40,multiplier:0.8,explanation:'按官方参考价八折计费。'};
  publishPricing(db,g.id,'admin',{...base,procurementMultiplier:0.1,referenceCache:{read:0.4,write:10,write1h:10},
    longContext:{thresholdInputTokens:272000,referenceInput:16,referenceOutput:60,referenceCache:{read:0.8,write:20,write1h:20}}});
  publishPricing(db,c.id,'admin',{...base,procurementMultiplier:0.3,referenceCache:{read:0.2,write:10,write1h:16}});
  const [astra,fable]=db.models.slice(2).map(m=>effectiveModel(m));
  for(const m of [astra,fable]){
    assert.equal(m.inputPowerPerMillion,6.4);assert.equal(m.outputPowerPerMillion,32);
    assert.equal(calculateModelPower(m,272000,100).chargedMicros,1744000);
  }
  assert.equal(calculateModelPower(astra,272001,100).chargedMicros,3486413);
  assert.equal(calculateModelPower(fable,272001,100).chargedMicros,1744007);
  assert.equal(calculateModelPower(fable,1000,100).costMicros,3600);
  assert.equal(calculateModelPower(astra,1000,100).costMicros,1200);
  assert.equal(fable.cachePrices!.write1h,12.8);
  assert.deepEqual(db.models.slice(0,2),old);
});

test('an explicit test sends only a fixed minimal prompt once, reports usage and never activates or charges',async()=>{
  const db=fixture();const draft=addChatModel(db,scope,'g',input);const store=local(db);
  let count=0;
  const result=await checkChatModel(store,scope,draft.id,input.model,async(m,messages,tools,req,options)=>{
    count++;assert.equal(m.model,input.model);assert.equal(m.systemPrompt,'');
    assert.deepEqual(messages,[{role:'user',content:'请只回复 OK'}]);assert.deepEqual(tools,[]);
    assert.equal(options?.maxOutputTokens,256);
    return {content:'OK',toolCalls:[],finishReason:'stop',usage:{source:'provider',inputTokens:11,outputTokens:2,totalTokens:13}};
  });
  assert.equal(count,1);assert.equal(result.ok,true);assert.equal(result.tokens,13);
  assert.equal(db.models[2].enabled,false);
  await assert.rejects(checkChatModel(store,scope,draft.id,input.model,async()=>assert.fail()),/刚刚/);
  await assert.rejects(checkChatModel(store,scope,'g',input.sourceModel,async()=>assert.fail()),/尚未启用/);
  assert.doesNotMatch(JSON.stringify(db.auditLogs),/test-only|请只回复/);
});
test('unverifiable replies and failures do not leak upstream body or become success',async()=>{
  for(const content of ['OK','wrong','']){
    const db=fixture(),draft=addChatModel(db,scope,'c',second);
    const result=await checkChatModel(local(db),scope,draft.id,second.model,async()=>{
      if (!content) throw new Error('sensitive');
      return {content,toolCalls:[],finishReason:'stop'};
    });
    assert.ok(!result.ok);
    assert.doesNotMatch(JSON.stringify([result,db.auditLogs]),/sensitive|wrong/);
  }
});
