import {OrchestrationInputError,type OrchestrationTool} from './taskOrchestrator.js';
import {artifactResultLinks} from './artifactLinks.js';
import {visualDocumentSchema,renderVisualDiagram,renderVisualPage} from './visualDocument.js';
import {htmlInputSchema, validateVisualInput, type VisualArtifactDocument} from './visualInput.js';
import {ReportCorrection,reportInputGuidance} from './reportDocument.js';
import {renderReportPage} from './reportRenderer.js';

export const visualToolPresets=[
  {id:'oneFlowchart',name:'完整流程图',description:'当步骤、分工、资料流向或几个场景需要一张图讲清楚时使用。输入结构化说明，生成可缩放的私有 SVG 全图；不是只有图片提示词。'},
  {id:'oneHtml',name:'交互说明网页',description:'把已有资料做成可打开和下载的私有 HTML 网页。按读者需求编排客户方案、诊断报告、操作指南或个人说明。简单短答无需生成网页。'}
];
export type SaveVisual=(doc:VisualArtifactDocument,format:'html'|'svg')=>Promise<{id:string;name:string}>;
const visualInputGuidance='参数直接传平铺对象：version=1、title(最多100字)、intro(最多300字)、scenes(2–6个)。不要套document/dataJson，不传HTML或SVG代码。每个scene必须有id、title、situation、feature、advantage、benefit、evidence、steps、prompt、capabilityIds；id以英文字母开头且仅含字母数字下划线连字符，每个id唯一。title最多45字，situation/advantage/benefit/evidence最多180字，feature最多160字，steps为2–5个非空字符串且每条最多120字，prompt最多400字，capabilityIds无关联能力时传空数组。先按工具schema修正参数再调用，不要将格式问题说成工具无权限。';
const htmlGuidance = reportInputGuidance + ' 仅旧式场景说明或指定报刊沿用 version=1、title、intro 和 scenes，报刊设 presentation=newspaper。两种版本不要混用。';

export async function createVisualArtifact(
  doc: VisualArtifactDocument,
  format: 'html' | 'svg',
  save: (name: string, bytes: Buffer, mime: string, doc: VisualArtifactDocument) => Promise<{ id: string; name: string }>,
  assets?: { image?: string; context?: import('./welcomeNewspaper.js').NewspaperContext },
) {
  const html = format === 'html';
  const valid = validateVisualInput(html ? 'oneHtml' : 'oneFlowchart', doc);
  if (valid.version === 2 && assets?.context) throw new Error('个人使用说明需要原版场景文档');
  const output = valid.version === 2 ? renderReportPage(valid, assets?.image)
    : html ? renderVisualPage(valid, assets?.image, undefined, assets?.context) : renderVisualDiagram(valid);
  const name = valid.title.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'').slice(0,90) || 'ONE';
  return save(name + '.' + format, Buffer.from(output), html ? 'text/html' : 'image/svg+xml', valid);
}

export function visualTool(id: string, description: string, verify: () => Promise<void>, save?: SaveVisual): OrchestrationTool {
  if (!visualToolPresets.some(x => x.id === id)) throw new Error('未知的视觉工具');
  const html = id === 'oneHtml';
  const guidance = html ? htmlGuidance : visualInputGuidance;
  const validate = (raw: unknown) => {
    try { return validateVisualInput(id, raw); }
    catch(error) { throw new OrchestrationInputError(error instanceof ReportCorrection?error.message:guidance); }
  };
  return {
    name: id, description: description + '\n' + guidance, label: html ? '整理网页' : '整理流程图', effect: 'artifact',
    run: async () => { throw new Error('请提供完整的结构化说明'); },
    structured: {
      schema: html ? htmlInputSchema : visualDocumentSchema, validate,
      run: async raw => {
        await verify();
        if (!save) throw new Error('网页与流程图存储暂时不可用');
        const format = html ? 'html' : 'svg';
        const file = await save(validate(raw), format);
        await verify();
        return { status: 'completed', file: { ...file, ...artifactResultLinks(file.id, true) }, format,
          message: '已生成私有成果文件；查看或下载请使用返回的 openUrl / downloadUrl，不要猜测地址。未公开发布。' };
      },
    },
  };
}
