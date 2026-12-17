import type {CapabilityCard} from './capabilityCatalog.js';
import {discoveryLines} from './discoveryMetadata.js';
import {artifactIntent,artifactTools,artifactWords,requiredArtifactTools} from './artifactIntent.js';
export {requestedArtifactTools, requiredArtifactTools} from './artifactIntent.js';
import {featureCategories} from './featureCategories.js';

export type DiscoveryQuery = {query:string; industry?:string; category?:string; outputKind?:'text'|'image'|'local_file'; offset?:number};
export const discoverySchema = {type:'object',additionalProperties:false,properties:{
  query:{type:'string',maxLength:300},industry:{type:'string',maxLength:60},category:{type:'string',enum:featureCategories.map(item=>item.id)},
  outputKind:{type:'string',enum:['text','image','local_file']},offset:{type:'integer',minimum:0,maximum:10000}
},required:['query']};

export function validateDiscoveryQuery(raw:unknown):DiscoveryQuery {
  if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new Error('请说明要找的能力');
  const q=raw as DiscoveryQuery;
  if(Object.keys(q).some(key=>!['query','industry','category','outputKind','offset'].includes(key))||typeof q.query!=='string'||q.query.length>300
    ||q.industry!==undefined&&(typeof q.industry!=='string'||q.industry.length>60)
    ||q.category!==undefined&&!featureCategories.some(item=>item.id===q.category)
    ||q.outputKind!==undefined&&!['text','image','local_file'].includes(q.outputKind)
    ||q.offset!==undefined&&(!Number.isInteger(q.offset)||q.offset<0||q.offset>10000))throw new Error('能力查找条件无效');
  return {...q,query:q.query.trim()};
}
const normalized=(value:string)=>value.normalize('NFKC').toLowerCase();
function tokens(query:string) {
  const result=new Set<string>();
  for(const part of normalized(query).match(/[a-z0-9_]+|[\p{Script=Han}]+/gu)??[]) {
    if(/^[a-z0-9_]+$/.test(part)){if(part.length>1)result.add(part);continue;}
    if(part.length<=5)result.add(part);
    for(let i=0;i<part.length-1&&result.size<100;i++)result.add(part.slice(i,i+2));
  }
  return [...result];
}
export function mandatoryOfficeTools(text:string){
  return requiredArtifactTools(text).filter(tool=>tool!=='oneHtml');
}

function fileTools(card:CapabilityCard) {
  return artifactTools.filter(tool=>card.tools?.includes(tool));
}

/** Explicit public fields only. Neither user material, raw prompts, tool
 * descriptions nor arbitrary configuration can enter a routing hint. */
export function compactDiscovery(card:CapabilityCard) {
  const meta=card.discovery, tools=fileTools(card);
  return {
    ...(tools.length?{artifactTools:tools}:{}),
    ...(card.knowledgeMode?{knowledgeMode:card.knowledgeMode}:{}),
    ...(meta?{discovery:{
      industries:meta.industries?.slice(0,3),scenarios:meta.scenarios?.slice(0,3),
      aliases:meta.aliases?.slice(0,3),avoidWhen:meta.avoidWhen?.slice(0,500),
      examples:meta.examples?.slice(0,discoveryLines.examples.count).map(v=>v.slice(0,discoveryLines.examples.length)),
      acceptance:meta.acceptance?.slice(0,discoveryLines.acceptance.count).map(v=>v.slice(0,discoveryLines.acceptance.length)),
    }}:{}),
  };
}

function avoidMatch(card:CapabilityCard, query:string){
  // Free text is never compiled as a pattern or interpreted as an instruction.
  // Use only a direct condition match; leave nuanced cases to the coordinator.
  return normalized(card.discovery?.avoidWhen??'').split(/[。;，,、\n]+/).some(part=>{
    const condition=part.trim().replace(/^(?:不适用(?:于)?|不适合|避免用于|例如)[:：\s]*/,'');
    return condition.length>=2&&query.includes(condition);
  });
}

function rank(cards:CapabilityCard[], query:string, industry?:string) {
  const intent=artifactIntent(query);
  if(query.trim()&&!intent.query)return {items:[] as CapabilityCard[],requested:[] as string[]};
  // Preserve both the opening brief and the final deliverable, without
  // stuffing the material between them into every catalog comparison.
  const q=normalized(intent.query.length<=600?intent.query:intent.query.slice(0,300)+' '+intent.query.slice(-300));
  const terms=[...new Set([...tokens(q.slice(-300)),...tokens(q.slice(0,300))])];
  const eligible=cards.filter(card=>card.available&&!avoidMatch(card,q));
  const sources=eligible.some(card=>card.kind==='knowledge');
  const ranked=eligible.flatMap(card=>{
    const tools=fileTools(card);
    const requested=tools.some(t=>intent.requested.includes(t));
    if(!requested && tools.length && (intent.answerOnly||tools.every(t=>intent.ignored.includes(t))))return [];
    const fields:[string,number][]=[
      [card.name,8],[card.description,1],[(card.discovery?.aliases??[]).join(' '),8],[(card.discovery?.scenarios??[]).join(' '),5],
      [(card.discovery?.industries??[]).join(' '),5],[(card.discovery?.examples??[]).join(' '),4],
      [(card.discovery?.acceptance??[]).join(' '),2],[featureCategories.find(item=>item.id===card.category)?.name??'',3],
      [(card.tools??[]).map(t=>Object.hasOwn(artifactWords,t)?artifactWords[t as keyof typeof artifactWords]:t).join(' '),2]
    ];
    let score=0;
    for(const [text,weight] of fields){const body=normalized(text);score+=terms.filter(term=>body.includes(term)).length*weight;}
    for(const name of [card.name,...card.discovery?.aliases??[]])if(name.length>1&&q.includes(normalized(name)))score+=100;
    if(card.discovery?.scenarios?.some(name=>name.length>1&&q.includes(normalized(name))))score+=60;
    if(q&&!score&&!requested)return [];
    if(industry&&card.discovery?.industries?.some(v=>normalized(v).includes(normalized(industry))))score+=40;
    if(!sources&&card.knowledgeMode==='required')score-=60;
    return [{card,score,requested}];
  }).sort((a,b)=>Number(b.requested)-Number(a.requested)||b.score-a.score||a.card.id.localeCompare(b.card.id));
  return {items:ranked.map(entry=>entry.card),requested:intent.requested};
}

/** Input must be a freshly authorized catalog. Search never broadens its scope. */
export function discoverCapabilities(cards:CapabilityCard[],input:DiscoveryQuery) {
  const q=validateDiscoveryQuery(input);
  const matching=cards.filter(card=>(!q.category||card.category===q.category)
    &&(!q.outputKind||card.outputKinds.includes(q.outputKind)));
  const ranked=rank(matching,q.query,q.industry).items;
  const offset=q.offset??0,items=ranked.slice(offset,offset+8);
  return {items,total:ranked.length,nextOffset:offset+items.length<ranked.length?offset+items.length:undefined,
    message:items.length?'这些是当前账号已开放的候选能力。这里只查目录，没有执行或购买。':'当前授权范围内没有匹配项。可换关键词或去掉分类再找，不能据此断言平台没有这种能力。'};
}

/** Explicit selections, essential executors and an authorized shortlist.
 * Keep the highest-ranked real tool per format even in noisy libraries. */
export function initialCapabilityContext(cards:CapabilityCard[],query:string,featureIds:string[]=[]) {
  const allowed=cards.filter(c=>c.available);
  const keep=new Map<string,CapabilityCard>();
  for(const card of allowed)if(card.featureId&&featureIds.includes(card.featureId))keep.set(card.id,card);
  const result=rank(allowed,query);
  for(const tool of result.requested){
    const match=result.items.find(c=>c.tools?.includes(tool));
    if(match)keep.set(match.id,match);
  }
  for(const card of result.items.slice(0,6))keep.set(card.id,card);
  let sources=0;
  for(const card of allowed)if(['general','logic','writing','image_generation','local_special'].includes(card.executorId??'')||card.kind==='knowledge'&&sources++<6)keep.set(card.id,card);
  return [...keep.values()];
}
