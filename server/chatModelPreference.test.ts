import test from 'node:test';
import assert from 'node:assert/strict';
import {chatModelCatalogue, saveChatModel, selectedChatModel} from './chatModelPreference.js';
import {resolveAiTask} from './aiTaskConfig.js';
import {resolveExecutor} from './executorProfiles.js';
import type {Database} from './types.js';

const scope={workspaceId:'wa',userId:'a'};
const other={workspaceId:'wb',userId:'b'};
function fixture(){
  const task=(modelId:string)=>({published:{modelId,prompt:'must preserve',enabled:true,maxSteps:3,version:5}});
  const models=['image','alpha','beta','stopped','no-key'].map(id=>({
    id,kind:id==='image'?'image':'chat',name:id,enabled:id!=='stopped',isDefault:id==='image'||id==='alpha',
    apiKey:id==='no-key'?'':'fixture-secret',provider:'internal-provider',costInputPowerPerMillion:77,baseUrl:'internal-route',
  }));
  return {models,settings:{aiTasks:{coordinator:task('beta'),task_worker:task('alpha'),codex_execution:task('alpha')},
    executorProfiles:[{id:'special',enabled:true,...task('alpha')}]},users:[{id:'a',enabled:true},{id:'b',enabled:true}],
    workspaces:[{id:'wa',status:'active'},{id:'wb',status:'active'}],workspaceMembers:[scope,other]} as unknown as Database;
}
test('the public catalogue distinguishes default conversation and worker routes from a personal choice',()=>{
  const db=fixture(),initial=chatModelCatalogue(db,scope);
  assert.equal(initial.selection,'one');
  assert.equal(initial.defaultModelId,'alpha');
  assert.equal(initial.oneChatModelId,'beta');
  assert.equal(initial.oneTaskModelId,'alpha');
  assert.deepEqual(initial.models.map(m=>m.id).sort(),['alpha','beta','image']);
  assert.doesNotMatch(JSON.stringify(initial),/internal-route|internal-provider|fixture-secret|apiKey|costInput|systemPrompt|no-key|stopped/);
  const picked=saveChatModel(db,scope,'alpha');
  assert.equal(picked.selection,'chosen');
  assert.equal(picked.defaultModelId,'alpha');
  assert.equal(selectedChatModel(db,'a')?.id,'alpha');
  assert.equal(selectedChatModel(db,'a','beta'),undefined);
  assert.equal(saveChatModel(db,scope,null).selection,'one');
  assert.equal(selectedChatModel(db,'a'),undefined);
  assert.deepEqual(chatModelCatalogue(db,scope),initial);
});
test('the authenticated account alone can update its preference, including when the chosen model was withdrawn',()=>{
  const db=fixture();
  saveChatModel(db,scope,'beta');
  for(const bad of ['stopped','no-key','image','unknown','',undefined,{}])
    assert.throws(()=>saveChatModel(db,scope,bad),/暂不可用/);
  assert.equal(chatModelCatalogue(db,other).selection,'one');
  for(const invalid of [{...scope,userId:'b'},{...scope,workspaceId:'wb'}]){
    assert.throws(()=>chatModelCatalogue(db,invalid),/空间不可用/);
    assert.throws(()=>saveChatModel(db,invalid,null),/空间不可用/);
  }
  db.models.find(m=>m.id==='beta')!.enabled=false;
  const fallback=chatModelCatalogue(db,scope);
  assert.equal(fallback.selection,'unavailable');
  assert.equal(fallback.defaultModelId,'alpha');
  assert.equal(fallback.oneChatModelId,'');
  assert.ok(!fallback.models.some(m=>m.id==='beta'));
  db.models.find(m=>m.id==='alpha')!.enabled=false;
  assert.equal(chatModelCatalogue(db,scope).defaultModelId,'');
  assert.equal(saveChatModel(db,scope,null).selection,'one');
  db.workspaceMembers[0].status='disabled';
  assert.throws(()=>saveChatModel(db,scope,'alpha'),/空间不可用/);
});
test('a selection changes only the ordinary model and preserves published prompts, version, and dedicated routes',()=>{
  const db=fixture(),settings=structuredClone(db.settings);
  const selected=db.models.find(m=>m.id==='beta')!;
  const worker=resolveExecutor(db,'general',selected,'selected-chat');
  assert.equal(worker.model.id,'beta');
  assert.equal(worker.model.systemPrompt,'must preserve');
  assert.equal(worker.version,5);
  assert.equal(worker.values.maxSteps,3);
  assert.equal(resolveExecutor(db,'general',selected).model.id,'alpha');
  assert.equal(resolveExecutor(db,'special',selected,'selected-chat').model.id,'alpha');
  assert.equal(resolveAiTask(db.settings,db.models,'codex_execution',selected,'selected-chat').model.id,'alpha');
  assert.deepEqual(db.settings,settings);
});
