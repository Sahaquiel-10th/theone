import {discussionOnly} from './executionIntent.js';

/** Only actual registered file tools can claim an output format. The following
 * hints neither authorize a feature nor schedule a tool or a model call. */
export const artifactWords = {
  oneSlides: 'PPT PPTX PowerPoint 演示稿 幻灯片',
  oneDocument: 'Word DOCX 可编辑文档',
  oneWorkbook: 'Excel XLS XLSX 电子表格 预算表',
  oneHtml: 'HTML 交互网页 交互式网页 离线网页 可筛选报告 网页版 操作指南',
};
type ArtifactTool = keyof typeof artifactWords;
const formats: Record<ArtifactTool, RegExp> = {
  oneSlides: /\b(?:pptx?|powerpoint)\b|演示稿|幻灯片/gi,
  oneDocument: /\b(?:word|docx)\b/gi,
  oneWorkbook: /\b(?:excel|xlsx?)\b/gi,
  oneHtml: /\bhtml?\b|网页/gi,
};
export const artifactTools = Object.keys(artifactWords) as ArtifactTool[];

// Apply “基于 Excel 和 Word” or “Word、PPT 都不用” to each listed
// format. Only built-in names and list separators are in these patterns.
const formatName='(?:'+Object.values(formats).map(pattern=>pattern.source).join('|')+')';
const divider=String.raw`\s*(?:、|和|及|与|以及|and)\s*`;
const inputList=new RegExp('(?:'+formatName+divider+')+$','i');
const outputList=new RegExp('^(?:'+divider+formatName+')+','i');

/** Discovery sees a request, never instructions embedded inside source text.
 * Keep the full user message for the worker, including punctuation and quotes. */
export function requestText(text:string,resumeAfterMaterial=true) {
  const clean=text.normalize('NFKC')
    .replace(/```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)/g,' ')
    .replace(/^[ \t]*>.*$/gm,' ')
    .replace(/“[^”]*(?:”|$)|「[^」]*(?:」|$)|『[^』]*(?:』|$)|‘[^’]*(?:’|$)|"[^"]*(?:"|$)|(?<!\w)'[^']*(?:'|$)|`[^`\n]*`/gu,' ')
    .trim();
  // Resume only at a separate, unquoted request heading. A quoted “要求”
  // or an instruction in the middle of an attachment remains source data.
  const material=/(?:正文|原文|引用|示例|材料|附件内容|资料|数据)(?:如下|内容)?\s*:|\b(?:source|example|quotation|attachment|transcript)\s*:/iu;
  const start=clean.search(material);
  if(start<0)return clean;
  if(!resumeAfterMaterial)return clean.slice(0,start).trim();
  const sections=clean.slice(start).split(/\n[ \t]*(?:(?:我的|本次|最终|交付|输出)?要求|我的任务|最终交付|my request|deliverables?)[ \t]*:/iu);
  const goal=sections.length>1?sections.at(-1)!.split(material,1)[0]:'';
  return (clean.slice(0,start)+'\n'+goal).trim();
}

const action = /(?:最终要|需要一|准备|生成|交付|制作|输出|做|保存|导出|创建|整理成|整理为|转成|转为|转换为|改成|改为|改做|改用|输出为|只要|制成|另给|给我一|直接给我|\b(?:make|create|build|produce|generate|deliver|export)\b)/gi;
const negative = /(?:不要|不想|不用|不必|不需要|无需|禁止|不许|不做|不生成|不提供|不输出|不制作|别做|别出|别生成|别再|别用|别给|\b(?:without|exclude|do not|don't|no)\b)/i;
const optional = /(?:可选|最好|有空|如果方便|如果可以|也可以|可有可无|\b(?:optional|optionally|preferably|if possible)\b)/i;
const source = /(?:(?<!不|别|不要|无需|不必|不需要|禁止)用|查|根据|基于|参考|依据|利用|使用|读取|(?<!可|能)打开|浏览|搜索|附件|已有|现有|修改|更改|之前的|这份|这张|这个|刚才的|发来的|导入|来自|分析|核对|\b(?:based on|from|using|read|attached|existing|analyze)\b)[^,。;\n]{0,18}$/i;
const sourceAfter = /^\s*(?:里|中|上(?:的|查)|中的|[是作]为?(?:输入|素材|参考|来源|附件)|只?(?:供参考|用来|作为|做参考)|搜索|检索|里的|链接|地址|\.(?:xlsx?|pptx?|docx?|html?)\b)/i;
const proseAfter = /^\s*(?:的)?(?:大纲|提纲|文案|草图|思路|建议|培训|课程|入门|教程|公式|操作步骤|代码|源代码|的区别|是什[么麼]|怎么|如何|\b(?:outline|tutorial|code)\b)/i;
const answer = /(?:先讨论|先不做(?=$|[。!;,\n])|先别做(?=$|[。!;,\n])|先别动|只说思路|只要正文|只要文字|仅需正文|只需文字|只给文字|仅需文字|只回文字|能不能做|是否可以|假设|举例|(?:如何|怎么|教我)(?:才能|可以|能)?(?:生成|制作|导出|创建|做|保存|准备)|\bhow (?:to|do|can)\b)/i;

/** Output hints are broader than the delivery gate. An optional slide deck
 * should be discoverable, but never turn into a required, billable task. */
export function artifactIntent(text:string){
  const query=requestText(text);
  const answerOnly=discussionOnly(query)||answer.test(query);
  const requested:string[]=[],required:string[]=[],ignored:string[]=[],forbidden:string[]=[];
  for(const tool of artifactTools){
    let skipped=false, wanted=false, must=false, declined=false;
    for(const match of query.matchAll(formats[tool])){
      const before=query.slice(Math.max(0,match.index-70),match.index);
      const after=query.slice(match.index+match[0].length,match.index+match[0].length+32);
      const lead=before.split(/[,。;!？?\n]|但是|(?=改为|改做|改用|只要|只做|而是)/).at(-1)!;
      const tail=after.split(/[,。;!？?\n]/,1)[0];
      const verb=lead.search(action)!==-1;
      // “生成可打开的门店分析网页” contains both 打开 and 分析,
      // but neither mentions an input. Look for explicit source markers
      // after an output verb, or more general read verbs before one.
      const input=(verb?/(?:根据|依据|基于|参考|来自|附件|\bfrom|based on|attached)\s*(?:这份|提供的|现有的)?\s*$/i.test(lead.replace(inputList,'')):source.test(lead))||sourceAfter.test(tail)
        || (!verb&&/\.\s*$/.test(lead)) || /^\s*(?:文件|文档|表格|材料)?\s*(?:转(?:为|成|换)|改成|整理成|做成)/.test(tail);
      if(input||proseAfter.test(tail)){skipped=true;continue;}
      if(negative.test(lead)||/^\s*(?:就|也|都)?(?:不用|不要|不必|不需要|不做|不生成)(?!改|修改|看|读|查)/.test(tail.replace(outputList,''))){
        skipped=true; wanted=false; must=false; declined=true;
        continue;
      }
      if(answerOnly||/^\s*(?:文件)?[吗么]\s*$/.test(tail)){skipped=true;continue;}
      // A slide presentation can itself be HTML. That does not imply that
      // the user separately ordered a second, standalone web document.
      if(tool==='oneHtml' && /^\s*(?:版|格式)?\s*(?:演示稿|幻灯片|PPT)/i.test(tail)) continue;
      const prior=before.split(/[。;!？?\n]/).at(-1)!;
      const list=/^\s*(?:和|及|与|还有|并且|以及|再加|and\b)/i.test(lead)
        && prior.search(action)!==-1;
      const soft=optional.test(lead)||/^\s*(?:是|为)?(?:可选|非必须|optional|if possible)/i.test(tail);
      if(!verb&&!list&&!soft)continue;
      wanted=true;declined=false;
      if(!soft&&!/(?:或(?:者)?|二选一|\bor\b)/i.test(lead+tail))must=true;
    }
    if(wanted)requested.push(tool);
    if(must)required.push(tool);
    if(skipped&&!wanted)ignored.push(tool);
    if(declined)forbidden.push(tool);
  }
  return {query,requested,required,ignored,forbidden,answerOnly};
}

export const requestedArtifactTools=(text:string)=>artifactIntent(text).requested;
export const requiredArtifactTools=(text:string)=>artifactIntent(text).required;
