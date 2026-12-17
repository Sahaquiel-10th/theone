import {availableFeature,featureMember,type FeatureScope} from './featureRuns.js';
import {FeatureConfigError} from './officialFeatures.js';
import {artifactIntent} from './artifactIntent.js';
import {qualityRevision,qualityWinner,testedPair,type QualityStage} from './modelQualityEvidence.js';
import type {Database,ModelConfig} from './types.js';

export type QualityPreference=FeatureScope&{revision:string};
export function qualityStage(text:string,tool?:string):QualityStage{
  const {query,answerOnly}=artifactIntent(text);
  if(answerOnly)return 'other';
  if(tool==='oneHtml'&&/操作指南|办事指南|分支|排障|故障排查|决策树|按情况|不同情况|异常处理|troubleshoot|decision tree/i.test(query))return 'guide';
  if(/复核|审稿|校对|检查|验收/.test(query))return 'review';
  if(/分析|核算|计算|对账/.test(query))return 'analysis';
  if(/策划|规划|排期|计划|安排/.test(query))return 'planning';
  return 'other';
}
function preference(db:Database,s:FeatureScope){
  return db.users.find(u=>u.id===s.userId)?.qualityPreferences?.find(p=>p.workspaceId===s.workspaceId&&p.userId===s.userId);
}
function readiness(db:Database,s:FeatureScope){
  const pair=testedPair(db.models);
  if(!pair)return {reason:'models'} as const;
  const available=db.settings.officialFeatures?.some(f=>{
    try{
      const {values}=availableFeature(db,s,f.id).version;
      return eligible(values,pair);
    }catch{return false;}
  });
  if(!available)return {reason:'fixed'} as const;
  const preferred=db.users.find(u=>u.id===s.userId)?.preferredModelId;
  const chat=db.models.filter(m=>m.enabled&&m.apiKey&&m.kind==='chat');
  const current=chat.find(m=>m.id===preferred)??chat.find(m=>m.isDefault)??chat[0];
  if(!pair.some(m=>m.id===current?.id))return {reason:'preference'} as const;
  return {reason:'ready',pair,current,revision:qualityRevision(pair)} as const;
}
export function qualityStatus(db:Database,s:FeatureScope){
  featureMember(db,s);
  const previous=preference(db,s),state=readiness(db,s);
  return {enabled:!!previous,active:!!previous&&previous.revision===state.revision,reason:state.reason,revision:state.revision};
}
export function saveQuality(db:Database,s:FeatureScope,body:unknown){
  const status=qualityStatus(db,s);
  const input=body as {enabled?:boolean;revision?:string};
  if(!input||typeof input.enabled!=='boolean'||Object.keys(input).some(k=>!['enabled','revision'].includes(k)))
    throw new FeatureConfigError('请选择要使用的制作方式。');
  if(input.enabled&&(!status.revision||input.revision!==status.revision))throw new FeatureConfigError('可用模型已变化，请重新核对。',409);
  const user=db.users.find(u=>u.id===s.userId)!;
  const others=(user.qualityPreferences??[]).filter(p=>p.workspaceId!==s.workspaceId||p.userId!==s.userId);
  user.qualityPreferences=input.enabled?[...others,{workspaceId:s.workspaceId,userId:s.userId,revision:status.revision!}]:others;
  return qualityStatus(db,s);
}

/** Only unpinned work can use a preference. Callers still have to verify the
 * worker, user scope, features, price approvals and actual tool grants. */
export type GuideModelChoice={featureId:string;modelId:string;revision:string};
function eligible(values:import('./officialFeatures.js').OfficialFeatureValues,pair:ModelConfig[]){
  return values.allowGuideModelChoice===true&&values.integration==='question_answer'
    &&values.experience?.mode!=='image'&&values.modelId===pair[0].id&&values.tools?.some(t=>t.id==='oneHtml');
}
export function guideChoice(db:Database,s:FeatureScope,stage:QualityStage,featureId:string,requested?:string):GuideModelChoice|undefined{
  featureMember(db,s);
  const saved=preference(db,s);
  if(!saved||stage==='other')return;
  const state=readiness(db,s);
  if(state.reason!=='ready'||saved.revision!==state.revision||requested&&requested!==state.current.id)return;
  const {values}=availableFeature(db,s,featureId).version;
  if(!eligible(values,state.pair))return;
  const fallback=state.pair[0],winner=qualityWinner(stage,state.pair,fallback);
  if(winner.id!==fallback.id)return {featureId,modelId:winner.id,revision:state.revision};
}
// An admitted task keeps its choice even after a preference edit. A release
// revocation or changed gateway binding, however, must stop the paid call.
export function verifyGuideChoice(db:Database,s:FeatureScope,choice:GuideModelChoice,featureId:string,releaseId:string){
  const pair=testedPair(db.models);
  const {values}=availableFeature(db,s,featureId,releaseId).version;
  if(!pair||choice.featureId!==featureId||choice.revision!==qualityRevision(pair)||!eligible(values,pair)||choice.modelId!==qualityWinner('guide',pair,pair[0]).id)
    throw new FeatureConfigError('网页制作模型已变化，请在默认模型设置中核对制作偏好。',409);
}
