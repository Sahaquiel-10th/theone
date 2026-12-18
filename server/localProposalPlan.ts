import {resolveTaskInputSource} from './taskInputSource.js';
import type { Database } from './types.js';
import {artifactIntent,requestText} from './artifactIntent.js';
import {knowledgeNames,knowledgePolicy} from './taskContract.js';
import {localActionRequested,CoordinatorLocalError} from './coordinatorLocalPolicy.js';

type Owner={workspaceId:string;userId:string};
const noSource=/(?:不希望|不想|不要|不许|不予|别|无需|不必|不准|不用|禁止|不得|勿|不再|不需要|不(?:用|查|参考|访问|读取|检索|搜索|调用|接入|联网|获取|碰|看|打开|允许)|\b(?:without|never|do not|don't)\b)/iu;
const currentOnly=/(?:只|仅)(?:根据|参考|基于|能用|使用|用|看|读取)(?:这次|本条|当前|这条|已上传|现有|这台电脑|本项目|这份|本机|本地|本次|本轮|项目|的|里|\s)*(?:附件|材料|资料|文件|目录|项目文件夹|报价|表格|信息|原话)/u;
const generic=/(?:知识库|资料库|知识平台|知识来源)/u;
const providerPatterns=Object.entries(knowledgeNames).map(([id,name])=>({
  id,match:new RegExp(id==='ima'?'(?:^|[^a-z0-9_])ima(?=$|[^a-z0-9_])':id+'|'+name,'i'),
}));
const hasSource=(text:string)=>generic.test(text)||providerPatterns.some(p=>p.match.test(text));
// A page *about* a platform, or using local material to introduce a
// knowledge base, does not authorize retrieval from the user's account.
function sourceRequested(clause:string){
 const matches=[generic,...providerPatterns.map(p=>p.match)];
 return matches.some(pattern=>{
  const match=pattern.exec(clause);
  if(!match)return false;
  const before=clause.slice(0,match.index).trim();
  const after=clause.slice(match.index+match[0].length).trim();
  if(/(?:介绍|讲解|展示|说明|推广|关于|比较|对比|分析|推荐|讲述|评估|面向|给|演示|以)(?:一个|一下|一款|我们的|企业的|我司的|\s)*$/u.test(before))return false;
  return /(?:根据|查询|查|检索|搜索|取材|补取|补查|读取|使用|利用|用|查找|结合|从|参考|依据|基于|按照|按|调取|引入|融入|汇总|带上|搜|看看|找|提取|借鉴|对照|取用|整理)(?:我|我的|已|的|有|在|刚|你|这次|那个|这个|公司|个人|指定|选定|授权|绑定|连接|选择|接入|勾选|本次|用户|\s){0,9}$/u.test(before)
    ||/^(?:里|中|内|上)?(?:面|边)?(?:的)?(?:检索|取材|搜|查|找|补查|调取|读取|提取)/u.test(after)
    ||/^(?:里|中|内|上)(?:面|边)?的?.{0,24}(?:资料|背景|信息|笔记|文档|记录)/u.test(after);
 });
}
const negativeLocal=/(?:不要|不用|不准|不必|无需|禁止|别|不想|不)(?:再|直接|实际|在|去|调用|操作|用|使用|动|写入|修改|保存|存到|改动|到|我的|这台|运行|执行|\s){0,10}(?:本机|本地|电脑|项目目录|项目文件夹|工作目录|工作文件夹|Codex)/iu;
const noNetwork=/(?:(?:全程|完全|仅|必须)离线(?!(?:的|可|也能)?(?:打开|阅读|使用|网页|查看|访问|运行|展示|HTML))|(?:资料|文件|数据)不出(?:电脑|本机)|(?:禁止|别|不要|不可|不许)(?:把|将)?(?:任何|资料|文件|内容|数据|材料|信息|都|传到|发送到|交给|使用|调用|发给|提供给|上传到|传给|远程|模型|\s){0,12}(?:模型|外部服务|云端|API))/iu;
const explicitLocalInput=/(?:项目文件夹|项目目录|本机文件夹|原文件夹|已授权(?:的)?(?:文件夹|目录)|工作目录|工作文件夹)/u;
const extraOutcome=/(?:同时|另外|顺便|还要|分别|并且|然后|再|以及|并|同时再)(?:帮我|请|也|要|单独|\s)*(?:写篇|做一份|生成一张|写一篇|发给|发送|发布|创建|生成另一|导出|新建|单独生成|保存到(?:Notion|飞书))|(?:提交|发布|发送|上传|部署|上线|分享)(?:给|到|至|这份|本次|出去|网站|客户|公网|服务器)|(?:发给|发往)(?:客户|对方|老板|他|她)/iu;
const explicitWeb=/(?:联网|上网|全网|网上|网页搜索|公开搜索|搜索引擎)(?:去|帮我|找|查|检索|搜|查询|取材|调研)/u;
const existingPage=/(?:覆盖|替换|重写|编辑|更改|修改|更新|改造|续写|修改下|修复)(?:原来|现有|既有|已有|原有|这个|之前|上次|那份|这一|这份|一下|的|旧|原|网页|提案|本机|本地|HTML|页面|方案|项目|\s)*(?:网页|页面|提案|方案|文件|项目|HTML|源代码)/iu;
const multipleTargets=/(?:[两二三四五六七八九十多2-9]|[1-9][0-9]+)(?:个|份|套|种|版|张)(?:不同|独立|单独|新的|全新|交互式|的|网页|客户|HTML|\s){0,6}(?:项目目?录|项目文件夹|工作文件夹|目录|文件夹|提案|方案|路演稿|网页|文件|页面|HTML)|(?:分别|各自)(?:另存|保存|生成|制作|制作一份|做一份|输出)|(?:同时|顺便|并且|还要|另外|再)(?:帮我|请)?(?:清理|删除|重命名|移动|复制|修改|改动|覆盖|更新)/iu;
export function newLocalProposal(text:string){
 const request=requestText(text,false);
 if(!localActionRequested(request)||negativeLocal.test(request))return false;
 const positive=request.replace(/(?:不要|不需要|不必|禁止|不准|不用|别|无需|不)(?:再|重新)?[^，,。；;\n]{0,64}/gu,'');
 if(!/(?:提案|方案|策划案|路演|合作建议|项目建议书|商业计划书|客户汇报|决策简报|项目汇报|合作计划|proposal)/iu.test(positive)
   ||!/(?:HTML?|网页|单页网站)/iu.test(positive)
   ||!/(?:写|制作|生成|创建|做|输出|交付|设计|整理成|保存|另存|制成|编写|导出|make|create|build)/iu.test(positive)
   ||/(?:网页|HTML)(?:的)?(?:教程|大纲|思路|建议|代码示例|草图|文案|开发计划|提示词)/iu.test(positive)
   ||existingPage.test(positive)||extraOutcome.test(positive)||multipleTargets.test(positive)||explicitWeb.test(positive))return false;
 const intent=artifactIntent(request);
 return !intent.forbidden.includes('oneHtml')&&!intent.required.some(id=>id!=='oneHtml');
}

/** Local files or an explicitly requested executor are the authority. An
 * aesthetic adjective, sample or model suggestion cannot activate a device. */
export function namedLocalProposal(text:string){
 const request=requestText(text,false);
 return newLocalProposal(request)&&(explicitLocalInput.test(request)||/(?:调用|用|让|交给|请|通过|使用|启用|指定|切换到|直接)(?:一下|本机|本地|\s)*codex\b/i.test(request));
}

export function proposalRestrictions(text:string){
 const request=requestText(text,false);
 if(noNetwork.test(request))throw new CoordinatorLocalError('local_proposal_offline',409);
}

export function proposalRequiresOriginal(text:string){
 const request=requestText(text,false).replace(/(?:不需要|不要|不必|无需|禁止|不用|别)(?:再|另外)?[^，,。；;\n]{0,48}/gu,'');
 return /(?:打开|查看|阅读|核验|读取|使用|处理|嵌入|放入|引用|对照|保留|以|核对|用|复制|插入|包含)(?:附带|这份|附件|上传|中的|本次|里的|图片|报价|底稿|的|高清|清晰|完整|全部|Excel|PDF|表格|\s){0,10}(?:原件|原表|源文件|原始(?:文档|文件|表格|图片|数据|附件)|原文件|原图|原版)|(?:必须|务必|只认|不接受摘要|不能用摘要)[^。,\n]{0,20}(?:原件|原图|原表|原始文件)|(?:原件|原图|原表|源文件)(?:为准|必须|不可替代)|(?:嵌入|插入|直接使用)[^。,\n]{0,12}(?:图片|照片|图标|标志|logo)/iu.test(request);
}

export function proposalStyle(text:string){
 const request=requestText(text,false);
 if(/(?:严格|照搬|完全|保留|按照|沿用|参照|不要改变|保持|遵守).{0,14}(?:模板|样稿|版式|布局|视觉规范|品牌规范|格式|样式)/u.test(request))return '按用户指定的样稿或版式。先查看样稿并只沿用视觉规范，不带入样稿的客户、金额或结论。没有拿到必要的样稿就先说明缺口。';
 if(/(?:简单|朴素|固定|常规|标准|普通|不要花哨|简洁|极简)/u.test(request))return '采用简洁的阅读结构，直接展示结论、依据和待确认项。保留用户明确要求的标准格式。';
 return '根据受众、提案目的和真实资料自由设计信息层次、排版和视觉表达。不要套用固定页面结构，不强行制作空数据图表，不用无依据的数字填版面。';
}

export type ProposalSource={ids:string[];query?:string;refinement?:string};
/** A quoted field value is literal data. Never use this projection to decide
 * whether working, reading, selecting a source or changing scope is allowed. */
export function proposalFieldText(text:string){
 const annotated=text.replace(/(项目名|关键字|关键词|资料标题|文件名|原件名)(?:称)?(?:是|为|[:：\s])*[“「『‘"']([\p{L}\p{N} _.-]{1,90})[”」』’"']/gu,
   (_match,label:string,value:string)=>label+'：'+value+'，');
 return requestText(annotated,false);
}
function proposalTerms(request:string){
 const plain=request.replace(/\b(?:https?|file):\/\/\S+|(?:[A-Za-z]:)?[/\\]\S+|[\w\u3400-\u9fff.-]+[.](?:xlsx?|pptx?|docx?|pdf|png|jpe?g|html?)\b|\S+@\S+|[A-Za-z0-9_-]{22,}|(?:密钥|密码|令牌|key|token|手机号|身份证|电话|账号).*/giu,' ')
  .replace(/[0-9]{5,}/gu,' ').replace(/^(?:请|麻烦|帮我|请帮我)/u,'').trim();
 const clauses=plain.split(/[，,。；;：:\n]/u).map(s=>s.trim()).filter(s=>s&&!noSource.test(s));
 const terms=clauses.filter(sourceRequested).map(clause=>clause.split(/(?:以及|结合|和|与|加上|并|附带)(?=[^，,。；;\n]{0,14}(?:本机|电脑|项目目录|文件夹|工作目录|附件))|(?:写|制作|生成|创建|做|输出|交付|设计|整理成|保存|导出).{0,38}(?:HTML|网页|提案|方案)/iu)[0]
  .replace(/(?:知识库|资料库|得到大脑|GetNote|Notion|用户指定|我指定的|的资料|里的|中的|我的|搜索|查询|查阅|检索|补查|使用|根据|结合|查找|读取|取材|请|用|从|参考|资料来源|客户资料|客户信息|知识来源|相关资料|资料|个人笔记|知识平台)/giu,' ').trim())
  .filter(term=>term.length>1&&!/(?:电脑|文件夹|目录|本机|附件)/u.test(term)).join(' ').slice(0,96);
 const subject=plain.match(/(?:给|面向|关于|针对|为)([^，,。；;：:\n]{2,24}?)(?=写|做|制作|生成|的|设计|准备|提供)/u)?.[1];
 const fallback=/(?:园区|产业园|科技园|商业街|社区|商场|展会|会议|项目合作|客户背景|合作方式|项目背景|客户需求|合作背景|业务背景|市场调研|合作条款)/u.exec(plain)?.[0];
 const topic=subject&&!/(?:附件|文件夹|目录|本机|电脑)/.test(subject)?subject:fallback;
 const keyword=Array.from(plain.matchAll(/(?:项目名|关键字|关键词|资料标题|补查|再查一下|重新检索|再检索)(?:是|为|[:：\s])*([^，,。；;：:\n]{2,30})/gu)).at(-1)?.[1];
 const query=[...new Set([keyword,topic,terms].filter((value):value is string=>Boolean(value)))].join(' ').trim().slice(0,120);
 if(query.length<2)throw new CoordinatorLocalError('local_proposal_query',409);
 return {query,refinement:keyword&&keyword!==query?keyword:topic&&terms&&topic!==terms?terms:undefined};
}

/** Resolve the exact connection from human text and the user's allowed
 * selection. A model's selected card, an uploaded file or an implicit list of
 * connected accounts are never a request to read from a private source. */
export function proposalSource(db:Database,scope:Owner,text:string,allowed?:readonly string[],continuation=false):ProposalSource{
 const request=requestText(text,false);
 const noRead={ids:[]};
 const policy=knowledgePolicy(db,scope,request,allowed);
 if(policy.declined||currentOnly.test(request))return noRead;
 const clauses=request.split(/[，,。；;\n]/u);
 const positive=clauses.filter(s=>!noSource.test(s)&&sourceRequested(s));
 const explicitSupplement=continuation&&clauses.some(s=>!noSource.test(s)&&/(?:补查|重新检索|再查一下|再检索)/u.test(s));
 if(!positive.length&&!explicitSupplement)return noRead;
 if(!positive.length&&(!allowed?.length||hasSource(request)))throw new CoordinatorLocalError('local_proposal_scope',409);
 const named=providerPatterns.filter(name=>positive.some(clause=>name.match.test(clause))).map(n=>n.id);
 if(named.length>1)throw new CoordinatorLocalError('local_proposal_scope',409);
 const declined=clauses.filter(s=>noSource.test(s)&&hasSource(s));
 if(declined.length&&(!named.length||declined.some(s=>providerPatterns.find(p=>p.id===named[0])!.match.test(s)||generic.test(s))))return noRead;
 const selected=knowledgePolicy(db,scope,'',allowed,named[0]??'all');
 if(!selected.sourceIds.length||selected.missing.length)throw new CoordinatorLocalError('local_proposal_connection',409);
 if(selected.sourceIds.length!==1)throw new CoordinatorLocalError('local_proposal_scope',409);
 return {ids:selected.sourceIds,...proposalTerms(proposalFieldText(text))};
}

/** A material reply may target only the latest, proven never-started local
 * proposal. No history scan for a similarly named project. User stops, unknown
 * effects and newer local attempts cannot be superseded by this bridge. */
export function proposalSupplement(db:Database,scope:Owner,taskId:string|undefined,content:string){
 if(!taskId||!localActionRequested(content,taskId)||!/(?:继续|接着|重试|补查|再查|重新制作)/u.test(requestText(content,false))
  ||!/(?:关键字|关键词|项目名|资料标题|文件名|原件|已放|补查|附件|只用|只参考|报价表|补充)/u.test(requestText(content,false))||negativeLocal.test(content))return;
 const own=(t:Owner)=>t.workspaceId===scope.workspaceId&&t.userId===scope.userId;
 const task=db.conversations.find(c=>own(c)&&c.id===taskId&&!c.archived);
 if(!task?.workPaused||task.workPauseReason!=='failed')return;
 const last=(db.chatOperations??[]).filter(o=>own(o)&&o.conversationId===taskId&&o.workRun).at(-1);
 const job=last?.workRun;
 if(!job?.localExecution||job.state!=='failed'||job.failureCode!=='task_local_not_started'||
   !last?.failure?.code.startsWith('local_proposal_')||last.executionCancelled||last.failure.outcome!=='not_started'||
   job.steps?.some(s=>s.state==='started'||s.state==='completed')||
   db.executionTasks?.some(t=>own(t)&&t.conversationId===taskId&&t.sourceMessageId===job.inputMessageId))return;
 const base=job.proposalBase??job.inputSource;
 if(!base)return;
 const original=resolveTaskInputSource(db,scope,base,{taskId,inputMessageId:base.inputMessageId});
 if(!newLocalProposal(original.content))return;
 return {base,jobId:last.id,request:proposalSupplementIntent(original.content,content),job};
}
export function proposalSupplementIntent(base:string,content:string){
 // A source block on the original message must not swallow a later ban.
 return requestText(base,false)+'\n本轮补充要求\n'+content;
}
export function replacesProposalInput(content:string){
 const request=requestText(content,false);
 return currentOnly.test(request)||/(?:只用|只参考|仅用|仅参考|不要用|不用|无需|改用|忽略)(?:本轮|之前|上次|这次|本机|新的|旧的|的|\s)*(?:材料|资料|文件|附件)/u.test(request);
}
