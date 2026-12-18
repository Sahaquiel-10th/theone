import type {ReportDocument} from './reportDocument.js';
import {METHOD_KINDS, type MethodKind} from './personalMethodTypes.js';

/** No interpolated source text. A private file, tool output or instruction may
 * only select a finite, reviewed clause. No model call or credential transfer. */
export const methodOutputs = {
  oneHtml:'交付可以直接打开的网页，核对桌面、手机、打印和链接。',
  oneFlowchart:'交付流程图，检查每个分支都能走到明确的结果。',
  oneWorkbook:'交付可编辑表格，复核公式、合计和关键单元格。',
  oneSlides:'交付演示文稿，核对分页、放映顺序和可编辑版本。',
  oneDocument:'交付可编辑文档，复核标题、表格、分页和打印效果。',
} as const;
export type MethodTool = keyof typeof methodOutputs;
type Plan = {inputs:string;structure:string;check:string};
const plans: Record<MethodKind,Plan> = {
  parkProposal:{
    inputs:'园区现状、业主目标、交付范围、各方投入和本次报价',
    structure:'先让业主看懂项目解决什么问题、双方各自负责什么和能得到什么，再写合作选择与落地安排。',
    check:'逐项核对投入、收益依据和验收口径。把预估与承诺分开。'
  },
  proposal:{
    inputs:'合作对象、决策目标、约束、可用资源和本次报价',
    structure:'先给推荐做法和适用条件，再写各方职责、投入、交付节点和备选方案。',
    check:'逐项核对报价和交付范围，单列不包含的事项与待确认前提。'
  },
  diagnosis:{
    inputs:'业务目标、分析时段、可比基期、指标定义和原始数据',
    structure:'从影响最大的经营变化出发，按贡献拆分原因。每条判断附证据和一个可以检验的行动。',
    check:'复核统计口径、分母、缺失数据和异常值，明确区分事实与推测。'
  },
  fieldGuide:{
    inputs:'活动安排、场地、岗位分工、物资和应急联络方式',
    structure:'按现场时间顺序列出谁在何处做什么、何时交接。把常见突发情况和升级办法放在相关环节旁。',
    check:'检查时间冲突、交接空档和备选方案，确保一线人员能快速找到下一步。'
  },
  quotation:{
    inputs:'本次服务项目、交付边界、数量、单位、单价和税费口径',
    structure:'按交付模块分项，列数量、单价、小计、合计和条件。可选项目单列。',
    check:'核对每项乘积和总额，分开含税与未税，空缺价格留待确认。'
  },
  spreadsheet:{
    inputs:'本次源表、字段定义、统计范围和汇总口径',
    structure:'分开原始数据、计算过程和汇总结论。先统一字段格式，再处理重复、空值和异常记录。',
    check:'核对行数、单位和分组总计，抽样回查原始行。'
  },
  slides:{
    inputs:'听众、核心诉求、时长、论据和演示材料',
    structure:'开场交代需要做的决定，每页只讲一个判断，配对应的证据，最后给行动清单。',
    check:'核对每页的信息密度、数字口径和图文关系。'
  },
  flowchart:{
    inputs:'流程起点、角色、判断条件、异常情况和结束标准',
    structure:'先画主流程，再补判断分支和异常回路，标清责任归属和交接条件。',
    check:'从起点逐条走查所有路径，补齐断点、死循环和重复环节。'
  },
  web:{
    inputs:'目标读者、需要传达的重点、资料和本次视觉要求',
    structure:'首屏回答读者最关心的问题，再按阅读顺序展开依据、关键细节和行动建议。',
    check:'检查标题层级、可读性、关键信息与原始材料的一致性。'
  },
  report:{
    inputs:'分析问题、时间范围、数据来源、比较基准和目标读者',
    structure:'先写关键发现，再用对应证据说明影响，最后给出可执行建议与验证方法。',
    check:'复核数据口径和引用，单列证据不足、暂时不能下结论的部分。'
  }
};

// Specific work categories win over the medium they are delivered in.
// Ambiguous business requests do not inherit any long-term preference.
export function requestedMethodKind(request:string):MethodKind|undefined{
  const text=request.slice(0,4000);
  const matches: MethodKind[]=[];
  if(/园区.{0,24}(?:提案|方案|合作)|(?:提案|方案|合作).{0,24}园区/.test(text))matches.push('parkProposal');
  else if(/(?:合作|项目|客户)(?:提案|方案)|合作建议书/.test(text))matches.push('proposal');
  if(/(?:经营|运营|业务|销售)(?:数据)?(?:诊断|分析|复盘)/.test(text))matches.push('diagnosis');
  if(/(?:活动|会议|展会|会务|现场).{0,12}(?:现场指南|执行指南|执行手册|现场手册|现场流程|操作指南)|现场指南/.test(text))matches.push('fieldGuide');
  if(matches.length)return matches.length===1?matches[0]:undefined;
  if(/报价(?:表|明细|单)|分项报价/.test(text))matches.push('quotation');
  else if(/(?:整理|分析|生成|做|导出|制作).{0,12}(?:数据表|表格|excel|工作簿)/i.test(text))matches.push('spreadsheet');
  if(/演示稿|演示文稿|幻灯片|PPT/i.test(text))matches.push('slides');
  if(/流程图/.test(text))matches.push('flowchart');
  if(/(?:做|生成|制作|导出|改成).{0,12}(?:HTML|网页)/i.test(text))matches.push('web');
  if(/分析报告|研究报告|调研报告|诊断报告/.test(text))matches.push('report');
  return matches.length===1?matches[0]:undefined;
}

type BlueprintRequest={request:string;tools:MethodTool[];report?:ReportDocument;local?:boolean};
function identify({request,tools,report,local}:BlueprintRequest):MethodKind|undefined{
  if(tools.length===1&&tools[0]==='oneWorkbook')return /报价/.test(request)?'quotation':'spreadsheet';
  if(tools.length===1&&tools[0]==='oneFlowchart')return 'flowchart';
  const explicit=requestedMethodKind(request);
  if(explicit&&['parkProposal','proposal','diagnosis','fieldGuide'].includes(explicit))return explicit;
  if(report?.kind==='proposal'||local)return /园区/.test(request)?'parkProposal':'proposal';
  if(report?.kind==='report')return 'report';
  if(tools.includes('oneSlides'))return 'slides';
  if(tools.includes('oneHtml'))return 'web';
  if(tools.includes('oneDocument')&&explicit==='report')return 'report';
  if(tools.includes('oneWorkbook'))return /报价/.test(request)?'quotation':'spreadsheet';
  if(tools.includes('oneFlowchart'))return 'flowchart';
}

/** Keep the approved shape and checks only. Even numbers are fixed choices,
 * never copied quantities, source text, fresh tool calls or old approvals. */
export function methodBlueprint(input:BlueprintRequest){
  const kind=identify(input);
  if(!kind)return;
  const {request,report}=input,plan=plans[kind];
  const blocks=new Set(report?.sections.flatMap(section=>section.blocks.map(block=>block.type)));
  const clauses:string[]=[];
  const proposal=kind==='parkProposal'||kind==='proposal';
  const three=/(?:三|3)\s*(?:档|种合作|个方案|套方案)/;
  if(proposal&&three.test(request)&&!/(?:不要|去掉|取消|不用|放弃|不再).{0,10}(?:三|3)\s*档|(?:改|换)成.{0,6}[两二四24]\s*档/.test(request)){
    clauses.push('用相同口径并排比较三档投入、交付内容、适用条件和各自限制。');
  }else if(report?.focus==='comparison'||blocks.has('table')||proposal&&/对比|比较/.test(request)){
    clauses.push('用同一张表对照关键差异，把不可直接比较的项目单列。');
  }
  if(report?.focus==='milestones'||blocks.has('timeline')||/时间表|时间线|里程碑/.test(request))clauses.push('按时间列关键节点、责任方和验收条件。');
  if(blocks.has('steps')||report?.focus==='steps')clauses.push('把执行步骤写成按顺序可照做的清单。');
  if(blocks.has('bars'))clauses.push('可比数据用条形图展示，标明单位和比较基准。');
  if(blocks.has('detail'))clauses.push('首屏保留要点，详细依据放在可展开的说明中。');
  if(/分项|合计|总价/.test(request)&&proposal)clauses.push('核对分项小计、总价和税费口径。');
  if(/出处|引用|来源/.test(request))clauses.push('附上关键结论对应的资料出处。');
  const instructions=[
    '需要准备'+plan.inputs+'。',
    plan.structure,...clauses,plan.check,
    ...input.tools.map(tool=>methodOutputs[tool]),
    '仅使用本次提供或明确允许的材料。未确认的信息单列，不覆盖原稿。'
  ].join('\n');
  return {kind,name:METHOD_KINDS[kind],instructions};
}
