import {visualToolPresets} from './visualTools.js';
import {newspaperDesignBrief} from './welcomeNewspaper.js';
import type {OfficialFeatureValues} from './officialFeatures.js';

// Both published HTML editions exist because installation skips existing releases.
const sceneInstructions = (toolId:string) => `先理解用户的具体目标与已有材料，选 2–6 个有差别的使用场景或阶段，不为凑页面重复同一句话。每个场景写清情况、实际动作、优势、用户得到的益处、怎样核对结果和 2–5 个步骤，另给一句可直接使用的示例。调用 ${toolId} 交付真实文件，不能只返回代码或声称已生成。工具参数 version=1；title、intro；scenes 内包含 id（英文字母开头）、title、situation、feature、advantage、benefit、evidence、steps（字符串数组）、prompt、capabilityIds（普通文档可空数组）。只有真实工具回执才表示完成。文字像朋友解释，不写营销口号、重复旁白或虚假的客户证据。不得捏造资料、链接、时效性事实或未授权能力。`;
const firstV2Instructions = [
  '新网页默认调用 oneHtml，传 version=2，根据受众和用途选择内容结构。先找出读者要做的决定或要完成的动作，保留用户指定的原文、数字、限制和来源。不要重复概述，也不要填充无依据的数据、引文和案例。',
  '客户方案用 proposal，优先回答建议、范围、投入和交付。诊断报告用 report，把结论与证据对应，必要时用 detail 和 priority 呈现可筛选的发现。操作指南用 guide，按实际操作安排步骤、异常分支和成功标志。',
  '依据材料选择章节、信息密度、色调和图表，避免把方案写成产品使用说明。已有正文完整时只重组版式，未经要求不要删节。客户版排除内部工作说明。仅在明确要旧式场景、个人 ONE 使用说明或复古报刊时使用 version=1，报刊设 presentation=newspaper。',
  '只传结构化数据，禁止 HTML 代码、外部资源和脚本。收到文件回执再提交给用户。',
].join('\n');
const guideInstructions=firstV2Instructions+'\n制作操作指南时，先写清完成后会看到什么，再按用户眼前的情况分支。若资料涉及提交或费用，说明在哪查原记录、何时先别重复操作、缺资料找谁补。不能推断成功或编造入口。多种方案先算清约束，注明哪些要等确认。';
const htmlInstructions=[
  guideInstructions,
  '动笔前先确定谁会打开、读完要作哪个决定或完成哪个动作。用户指定的顺序、措辞和范围优先。标题点明这件事，摘要直接回答，避免标题、摘要和首章复述同一句。',
  '按读者的第一个问题选 focus。客户要选方案时，用 comparison 列可以并排比较的真实选项和取舍；看排期用 milestones，交代时间和责任。负责人查问题用 findings，detail 写证据、影响及复核办法，仅有依据时标优先级。现场执行用 steps，一步一动作，detail 标题用现场能观察到的情况。只读长文可用 reference，保留完整正文。',
  '保存前逐项对照原材料检查金额、单位、日期、分母、例外和下一步。把建议与已确认的事实分开。用户明确要求的内容不能被摘要或图表取代。缺失信息影响关键结论时说明待确认项，不猜测，不向读者展示内部检查过程。',
].join('\n');
const originalHtmlInstructions = `先理解用户目的，按 2–6 个清楚的场景整理 version=1、title、intro、scenes，场景含 id、title、situation、feature、advantage、benefit、evidence、steps、prompt、capabilityIds。调用 oneHtml 交付真实文件，不输出任意 HTML/脚本。用户要个人使用说明或复古报刊时设 presentation=newspaper；普通攻略不强制报纸。${newspaperDesignBrief}`;
const legacyInstructions = new Set([sceneInstructions('oneHtml'), originalHtmlInstructions, firstV2Instructions, guideInstructions]);
const originalHtmlDescription = '适用于使用说明、攻略、方案导览、学习指南等需要浏览与比较的交付。先整理不同场景，再生成可切换场景、展开步骤、查看全图的私有 HTML 文件。不要为一句简单回答生成网页。';

/** Releases keep their immutable draft, model, price and entitlement. Adapt only
 * the original built-in wording on read. Respect edited and third-party skills. */
export function currentVisualInstructions(id: string, values: OfficialFeatureValues): OfficialFeatureValues {
  if (id !== 'one-visual-html' || !legacyInstructions.has(values.instructions) ||
      !values.tools?.some(t => t.id === 'oneHtml')) return values;
  const description = visualToolPresets.find(t => t.id === 'oneHtml')!.description;
  return {
    ...values,
    instructions: htmlInstructions,
    description: values.description === originalHtmlDescription ? description : values.description,
    tools: values.tools.map(t => t.id === 'oneHtml' && t.description === originalHtmlDescription ? { ...t, description } : t),
  };
}

export const visualFeatureLibrary=visualToolPresets.map((tool,index)=>({id:index?'one-visual-html':'one-visual-flow',sourceId:index?'VISUAL_HTML':'VISUAL_FLOW',values:{
  name:tool.name,description:tool.description,author:'ONE',integration:'question_answer',category:'general',knowledgeMode:'optional',usageMultiplier:.6,
  instructions:index?htmlInstructions:sceneInstructions(tool.id),
  limitations:'生成私有成果，不自动发布或发送。只处理本次授权资料；不接受可执行脚本、任意 HTML 或联网资源。简单短答不需要本功能。',
  tools:[{id:tool.id,description:tool.description}],skillAttribution:'ONE 自编场景与 FABE 策划、安全结构化渲染。设计参考：Anthropic frontend-design（Apache-2.0，固定版本见 skills-library/upstream/README.md）；不执行远程脚本。',
  experience:{inputs:[],actions:[{id:'create',label:index?'做成交互网页':'整理成完整流程图',instruction:'按用户实际材料和目的整理结构，再调用工具生成可查看与保存的成果。'}],promptPlaceholder:index?'例如：把这些资料做成一份可以点开步骤的入门说明':'例如：把从收集需求到交付成果的过程画清楚',tags:index?['说明','攻略','网页']:['流程','分工','全图']}
}}));
