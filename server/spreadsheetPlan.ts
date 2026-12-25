import { requestText } from './artifactIntent.js';
import { discussionOnly } from './executionIntent.js';
import type { SheetPlan } from './spreadsheetProcessing.js';
import type { Attachment } from './types.js';

const banks=['银行','农信社','信用社','农商行','工行','建行','农行','中行','交行','招行','浦发','民生银行','光大银行','邮储','bank'];
const finance=[...banks,'金融','证券','保险','基金','信托','期货','财险','人寿','融资租赁','资产管理','资管','财富管理','理财','银联','消费金融','小额贷款','投资银行','securities','insurance','finance','financial'];
const action=/清洗|整理|优化|去重|筛选?|找出|找到|挑出|提取|列出|查找|选出|合并|分析|处理|修改|统计|导出|生成|排序|补齐|拆分|分类|转换/;
const negativeLocal=/(?:不|别|无需|禁止|拒绝|不要|不能|不用|不许|未授权|不允许|不需要)[^,。;\n]{0,14}(?:codex|本机|电脑|本地|文件夹)|(?:codex|本机|电脑|本地)[^,。;\n]{0,8}(?:不要|不用|别用|禁用|不允许)|(?:do not|don't|never|without)\s+.{0,10}codex/i;
const explanation=/为什么|为啥|原因|解释|说明一下|告诉我|教我|举例|假设|如果|只讨论|仅说明|如何|怎么|是否|能不能|可不可以|支持吗|进度|失败了吗|[吗么呢][?？。]?$/;
export function sheetLocalDeclined(text:string){
  const goal=requestText(text);
  return negativeLocal.test(goal)||explanation.test(goal)||discussionOnly(goal);
}
const filter=/筛选?|找出|找到|挑出|提取|列出|查找|选出/;
export function isSheetFile(file?:Attachment){
  return file?.kind==='spreadsheet'&&file.status==='ready'&&/\.(?:xlsx?|csv)$/i.test(file.originalName);
}
// Only user instructions count. A filename, cell or pasted example never requests a local action.
export function isSheetAction(text:string){
  const goal=requestText(text);
  return action.test(goal)&&!sheetLocalDeclined(goal)&&!/(?:先不|不要|不用|无需|别|不必|禁止|不允许|不需要)(?!去重|覆盖|删|改动原)/.test(goal);
}
export function localSheetRequested(text:string){
  if(!isSheetAction(text))return false;
  const goal=requestText(text).replace(/\s+/g,'');
  return /(?:用|让|由|叫|调|交给|通过|请|委托|^)(?:本机的?)?codex(?!.{0,3}(?:是什么|能否))|(?:交给|保存到|放到|写入|导出到|存到|存入)(?:我的|已授权的?)?(?:电脑|本机|工作文件夹|本地)/i.test(goal)||
    /(?:^|在|通过|用|让|请)(?:我的|这台)?(?:本机|本地电脑|本地|电脑上|工作文件夹)(?:上|里|中|执行|直接|帮我|来)*[^,。;]{0,20}(?:清洗|整理|优化|去重|筛|找出|合并|分析|处理|修改|统计|导出|生成|排序|补齐|拆分|分类|转换)/.test(goal);
}

// This small deterministic path may satisfy the whole request only. Preserve
// complex joins, column predicates, other destinations and deliverables for planning.
export function spreadsheetPlan(text:string):SheetPlan|undefined {
  const goal=requestText(text).replace(/\s+/g,'');
  if(!isSheetAction(text)||localSheetRequested(text)||goal.length>150||goal!==text.normalize('NFKC').replace(/\s+/g,'')
     ||/排除|剔除|除了|以外|之外|不含|不包含|不相关|非金融|非银行|删除|删掉|指定|格式|保留.{0,5}列|仅|只|不能|不要(?!去重)|不做|暂不|不筛|不导出|按.{1,12}去重|根据.{1,12}去重|分组|分表|分类|补齐|合并|拆分|排序|汇总|分析|对比|统计|计算|公式|美化|高亮|颜色|透视|重复项|发给|发送|搜索|联网|查证|核实|报告|文案|网页|图表|摘要|总结|写入|同步|邮件|notion|得到大脑|word|ppt|html|pdf|csv|>|<|=|[0-9]/i.test(goal))return;
  const deduplicate=/去重/.test(goal)&&!/(?:不要|不用|无需|不必|别|不)去重/.test(goal);
  const mode=filter.test(goal)?'filter':'clean';
  // Decline unrecognised qualifiers (places, roles, other industries, etc.)
  // instead of reporting a partial match as a completed multi-condition request.
  const remainder=(value:string)=>value.replace(/通讯录|通信录|联系人|人员|客户|同事|名单|清单|表格|工作簿|工作表|原表|电子表格|表中|表里|信息|数据|附件|文件|记录|excel|xlsx?|请|麻烦|帮忙|帮助|帮|我|一下|这个|这份|这张|这本|这批|这|当前|上传|所有|全部|相关|有关|关系|包括|包含|并且|然后|同时|其中|里面|出来|完整|一份|逐行|下载|导出|生成|返回|整理|优化|清洗|去重|筛选|筛出|筛|找出|找到|查找|查出|选出|挑出|列出|提取|给|来|把|将|等|与|跟|和|的|并|及|或|在|是|从|中|里|出|有|到|人|表|行|做|为|成|[.(),。!、:;~]/gi,'');
  const normalized=goal.replace(/(?:不要|不用|无需|不必|别|不)去重/g,'');
  if(mode==='clean'){
    if(!/清洗|整理|优化|去重/.test(normalized)||remainder(normalized))return;
    return {mode,terms:[],deduplicate};
  }
  const criteria=normalized.replace(/[,。;]?(?:并且|并|然后)?(?:去重|导出(?:为|成)?(?:excel|xlsx?)?)[。.!]?$/i,'');
  const literal=criteria.match(/(?:包含|含有|关键词(?:为|是)?[:]?)([\p{L}]{2,16}?)(?:的(?:所有|全部)?(?:行|人员|联系人|记录|数据|信息|客户))?[。.！!]?$/u);
  if(literal&&!remainder(criteria.slice(0,literal.index))&&!/和|或|且|相关|有关|以及|的行|并|去重|导出|然后|筛选|提取|包含/.test(literal[1]))
    return {mode,terms:[literal[1]],deduplicate};
  if(/包含|含有|关键词/.test(normalized))return;
  const category=normalized.includes('金融');
  const terms=category?finance:normalized.includes('银行')?banks:[];
  const supported=category?/金融(?:行业|机构|领域|类)?|银行(?:业|机构)?|保险|证券|基金|信托|期货/g:/银行(?:业|机构)?/g;
  if(terms.length&&!remainder(normalized.replace(supported,'')))return {mode,terms,deduplicate};
}
