import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchFixture,evalScope as scope} from '../scripts/eval/dispatchFixture.js';
import {guideChoice,qualityStage,qualityStatus,saveQuality,verifyGuideChoice} from './modelQuality.js';
import {featureValues,type OfficialFeatureValues} from './officialFeatures.js';
import {publicUser} from './serializers.js';

const feature:OfficialFeatureValues={name:'操作指南',author:'ONE',description:'分支指南',instructions:'做成网页',limitations:'不外发',integration:'question_answer',modelId:'eval-model',allowGuideModelChoice:true,tools:[{id:'oneHtml',description:'生成私有网页'}]};
async function fixture(){
  const db=await dispatchFixture().store.read();
  db.models[0].model='gpt-6.2-astra';
  db.models.push({...db.models[0],id:'second',model:'gpt-6.3-astra',isDefault:false});
  const version={version:1,values:structuredClone(feature),evidence:'fixture',approvedBy:'owner',approvedAt:'now'};
  db.settings.officialFeatures=[{id:'guide',revision:1,status:'approved',draft:feature,current:version,history:[version],
    release:{id:'guide-1',version:1,userIds:[scope.userId],publishedAt:'now',publishedBy:'owner'}}];
  return db;
}
test('reviewed guide model choice needs an approved HTML configuration',()=>{
  assert.equal(featureValues(feature).allowGuideModelChoice,true);
  for(const patch of [{tools:[]},{modelId:''},{integration:'mcp'},{allowGuideModelChoice:'yes'}])
    assert.throws(()=>featureValues({...feature,...patch}));
});
test('a preference is scoped to the current membership, never serialized, and can be disabled during a model outage',async()=>{
  const db=await fixture();
  const other={...scope,workspaceId:'alternate'},different={...scope,userId:'foreign-user'};
  const initial=qualityStatus(db,scope);
  assert.equal(initial.reason,'ready');
  assert.equal(initial.active,false);
  assert.equal(guideChoice(db,scope,'guide','guide'),undefined);
  const on={enabled:true,revision:initial.revision};
  for(const invalid of [other,different]){
    assert.throws(()=>qualityStatus(db,invalid));
    assert.throws(()=>saveQuality(db,invalid,on));
    assert.throws(()=>guideChoice(db,invalid,'guide','guide'));
  }
  assert.throws(()=>saveQuality(db,scope,{...on,workspaceId:'alternate'}));
  assert.throws(()=>saveQuality(db,scope,{enabled:true,revision:'stale'}));
  assert.equal(saveQuality(db,scope,on).active,true);
  assert.doesNotMatch(JSON.stringify(publicUser(db.users[0])),/qualityPreferences|revision/);
  assert.doesNotMatch(JSON.stringify(qualityStatus(db,scope)),/apiKey|modelId|astra|example.invalid|synthetic/i);
  db.workspaces.push({...db.workspaces[0],id:other.workspaceId});
  db.workspaceMembers.push({...db.workspaceMembers[0],...other});
  assert.equal(qualityStatus(db,other).enabled,false);
  assert.equal(guideChoice(db,other,'guide','guide'),undefined);
  saveQuality(db,other,on);
  db.models[1].enabled=false;
  assert.equal(qualityStatus(db,scope).active,false);
  assert.equal(guideChoice(db,scope,'guide','guide'),undefined);
  assert.equal(saveQuality(db,scope,{enabled:false}).enabled,false);
  assert.equal(qualityStatus(db,other).enabled,true);
});
test('only the exact available pair on a common gateway with opted-in release can select a producer',async()=>{
  const db=await fixture(),initial=qualityStatus(db,scope);
  saveQuality(db,scope,{enabled:true,revision:initial.revision});
  const choice=guideChoice(db,scope,'guide','guide','eval-model')!;
  assert.equal(choice.modelId,'second');
  verifyGuideChoice(db,scope,choice,'guide','guide-1');
  assert.throws(()=>verifyGuideChoice(db,scope,choice,'guide','different'));
  assert.equal(guideChoice(db,scope,'guide','guide','second'),undefined);
  for(const stage of ['planning','analysis','review','other'] as const)assert.equal(guideChoice(db,scope,stage,'guide'),undefined);
  for(const patch of [{model:'custom'},{apiKey:''},{baseUrl:'https://another.invalid'},{kind:'image' as const},{systemPrompt:'changed'},{inputPowerPerMillion:123456}]){
    const copy=structuredClone(db);
    Object.assign(copy.models[1],patch);
    assert.equal(qualityStatus(copy,scope).active,false);
    assert.equal(guideChoice(copy,scope,'guide','guide'),undefined);
    assert.throws(()=>verifyGuideChoice(copy,scope,choice,'guide','guide-1'));
  }
  db.models.push({...db.models[1],id:'duplicate'});
  assert.equal(qualityStatus(db,scope).active,false);
  db.models.pop();
  saveQuality(db,scope,{enabled:false});
  verifyGuideChoice(db,scope,choice,'guide','guide-1');
  db.settings.officialFeatures![0].history[0].values.allowGuideModelChoice=false;
  assert.equal(qualityStatus(db,scope).reason,'fixed');
  assert.throws(()=>verifyGuideChoice(db,scope,choice,'guide','guide-1'));
});
test('input material never promotes analysis, review or planning to a guide',()=>{
  assert.equal(qualityStage('做个活动计划，材料：分支排障','oneHtml'),'planning');
  assert.equal(qualityStage('分析库存，引用“分支决策树”','oneHtml'),'analysis');
  assert.equal(qualityStage('请校对这份申请表'),'review');
  assert.equal(qualityStage('做一份含排障步骤的网页','oneHtml'),'guide');
  assert.equal(qualityStage('先讨论操作指南','oneHtml'),'other');
});
