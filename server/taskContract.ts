import type {Database} from './types.js';
import {canReadKnowledge} from './enterprisePolicy.js';
import {requestText} from './artifactIntent.js';
export const knowledgeNames:Record<string,string>={notion:'Notion',getnote:'得到大脑',feishu:'飞书',flowus:'FlowUs',yinxiang:'印象笔记',flomo:'flomo',ima:'腾讯 ima'};
const sourceNames=Object.entries(knowledgeNames).map(([id,name])=>({
  id,pattern:new RegExp(id==='ima'?'(?:^|[^a-z0-9_])ima(?=$|[^a-z0-9_])':id+'|'+name,'i'),
}));
export type KnowledgePolicy={required:boolean;sourceIds:string[];requested:string[];missing:string[];declined:boolean};
/** These explicit source names constrain, never expand, the user's selection.
 * Semantic planning still decides the work; exact named-source requirements
 * and exhaustive authorized searches are checked by the server. */
export function knowledgePolicy(db:Database,scope:{workspaceId:string;userId:string},text:string,allowed?:readonly string[],choice?:string):KnowledgePolicy{
  // Strip only the declined action, including ordinary adverbs between the
  // negation and verb. Preserve a following affirmative instruction in the
  // same sentence instead of consuming "但去得到大脑查…" with the refusal.
  const modifiers='(?:(?:再|重新|继续|额外|另外|再次|自行|自动|主动|顺便|单独|直接|帮我|去)\\s*)*';
  const negativeQuery=new RegExp(`(?:不要|不必|不需要|无需|不用|别|不)${modifiers}(?:(?:联网|上网)(?:或|和|及|、)?${modifiers})?(?:查找|查询|查阅|检索|搜索|搜|查|读取|读)([^，,。；;\\n]{0,120})`,'g');
  // A pasted checklist can contain "查不到预约号", named platforms, or a
  // second "要求：" heading. None of it can revoke an earlier restriction.
  // Keep the raw message for the worker. This projection only narrows reads.
  const onlySupplied=/(?:^|[，,。；;！!？?\n])\s*(?:请|这次|本次|本轮)?(?:只|仅)(?:用|使用|依据|根据|基于|参考)(?:本条|本轮|本次|这条|当前)(?:提供的|给出的|的)?(?:材料|资料|附件|原文|内容)(?=$|[，,。；;！!？?：:\n])/u;
  const materialOnly=onlySupplied.test(text);
  const restricted=materialOnly||negativeQuery.test(text);
  const original=text;
  if(restricted)text=requestText(text,false);
  // If a source name disappeared together with a quote or source block,
  // do not silently translate an unresolved named lookup into "search all".
  let refuseBroad=restricted&&sourceNames.some(({pattern})=>pattern.test(original)&&!pattern.test(text));
  let previous:string;
  do{
    previous=text;
    text=text.replace(negativeQuery,(_match,tail:string)=>{
      const affirmative=tail.search(/但是|但|不过|而是|然后|随后|(?:另外|同时|并且|并)(?=(?:请|帮我|去|到|在|从))/);
      const target=affirmative<0?tail:tail.slice(0,affirmative);
      if(/知识库|资料库|笔记|自己的资料/.test(target)||sourceNames.some(({pattern})=>pattern.test(target)))refuseBroad=true;
      return affirmative<0?'':tail.slice(affirmative);
    });
    // A retained contrast can itself be a refusal. Every changed pass removes
    // at least its negation and verb, so this is bounded by the input length.
  }while(text!==previous);
  const connected=db.knowledgeConnections.filter(c=>c.workspaceId===scope.workspaceId&&['connected','error'].includes(c.status)&&canReadKnowledge(db,scope,c.id)&&(allowed===undefined||allowed.includes(c.id)));
  // A named write destination is not a retrieval request. In particular the
  // single character 查 in 检查 used to turn "save to Notion; check the result"
  // into a mandatory knowledge search, blocking the actual write delegation.
  const clauses=text.split(/[，,。；;\n]/);
  const isQuery=(clause:string)=>/查找|查询|查阅|查查|查一下|搜|检索|寻找|找找|找一下|(?:^|[\s]|请|帮我|去|到|在|从|里|中|想|再|继续|重新|额外|另外)(?:查|找)(?!看)/.test(clause)
    || /看看|查看/.test(clause)&&!/(?:保存|写入|回读|核对|检查|创建|新建)/.test(clause)
    || /我记得/.test(clause);
  const named=sourceNames.filter(({pattern})=>clauses.some(clause=>pattern.test(clause)&&isQuery(clause))).map(({id})=>id);
  const query=clauses.some(isQuery);
  const personal=/我记得有(?:个|一|件)/.test(text)||/(?:昨天|前天|今天|上周|本周)(?:.{0,12}我的.{0,8}(?:会议|录音|笔记)|.{0,12}(?:会议记录|会议纪要|录音|笔记))/.test(text);
  const broad=(/(?:我记得|知识库|资料库|笔记|自己的资料|所有.*资料)/.test(text)&&query)||personal;
  // A bare 查/找 is not an instruction to search private knowledge. When
  // the user explicitly requests another source, resolve only that source.
  const declined=materialOnly||restricted&&!named.length&&(refuseBroad||!broad);
  // After a mixed refusal/request, a stale planner choice must not re-add the
  // refused source or widen the surviving explicit affirmative source names.
  const queryChoice=restricted&&named.length?undefined:choice;
  const all=!declined&&(queryChoice==='all'||(!named.length&&broad));
  const requested=declined?[]:queryChoice&&queryChoice!=='none'&&queryChoice!=='all'?[queryChoice]:query?named:[];
  const required=all||requested.length>0;
  return {required,sourceIds:connected.filter(c=>all||requested.includes(c.provider)).map(c=>c.id),requested,missing:requested.filter(id=>!connected.some(c=>c.provider===id)).map(id=>knowledgeNames[id]||'指定资料来源'),declined};
}
export function knowledgeResultComplete(result:unknown,expected:string[]){
  const r=result as {status?:string;coverage?:{connectionId?:string;status:string}[]};
  if(!r||['failed','partial','not_connected'].includes(r.status||''))return false;
  return !r.coverage||expected.every(id=>r.coverage!.some(c=>c.connectionId===id&&['used','no_match'].includes(c.status)));
}
export const knowledgeGuidance='用户点名的平台必须实际查询，不能用其他来源冒充。用户要找自己记得的资料但未指定来源时，按本轮授权范围查询全部可搜索来源。查询失败、授权失效、没有连接和搜索无命中是不同情况；有来源没查成时不能说全部没有。即使所有来源都没命中，也只说本次没找到，不断言资料不存在。';
