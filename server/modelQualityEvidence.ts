import {createHash} from 'node:crypto';
import type {ModelConfig} from './types.js';

// Offline, reviewed model-gateway evidence. Names, credentials and addresses
// never appear in the public preference or in the coordinator prompt.
// See docs/ONE-GOAL-QUALITY-20261217.md. Scores are rubric checks, not odds.
export const qualityScores={
  planning:[9,9], analysis:[10,10], review:[5,5], guide:[14,15],
} as const;
export type QualityStage=keyof typeof qualityScores|'other';
const tested=['gpt-6.2-astra','gpt-6.3-astra'];
export function testedPair(models:ModelConfig[]){
  const pairs=tested.map(slug=>models.filter(m=>m.model===slug&&m.protocol==='openai'&&m.enabled&&m.apiKey&&m.kind==='chat'));
  if(pairs.some(matches=>matches.length!==1))return;
  const [a,b]=pairs.map(matches=>matches[0]);
  if(!a.baseUrl||a.baseUrl!==b.baseUrl||a.provider!==b.provider)return;
  return [a,b];
}
export function qualityRevision(pair:ModelConfig[]){
  return createHash('sha256').update(JSON.stringify(['guide-v1',qualityScores,pair.map(m=>[m.id,m.model,m.protocol,m.baseUrl,m.provider,m.systemPrompt,m.inputPowerPerMillion,m.outputPowerPerMillion])])).digest('hex');
}
export function qualityWinner(stage:QualityStage,pair:ModelConfig[],fallback:ModelConfig){
  if(stage==='other'||!pair.some(m=>m.id===fallback.id))return fallback;
  const [a,b]=qualityScores[stage];
  return a===b?fallback:pair[a>b?0:1];
}
