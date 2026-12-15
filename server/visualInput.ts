import { reportDocumentSchema, validateReportDocument, type ReportDocument } from './reportDocument.js';
import { visualDocumentSchema, validateVisualDocument, type VisualDocument } from './visualDocument.js';

export type VisualArtifactDocument = VisualDocument | ReportDocument;

/** Keep the model-facing tool root an object. The actual input is always
 * checked against just one complete version, including unknown-key checks. */
export const htmlInputSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    ...visualDocumentSchema.properties,
    ...reportDocumentSchema.properties,
    version: { type: 'integer', enum: [2, 1], description: '新方案、报告和指南使用 2。旧式场景说明或报刊使用 1。' },
  },
  required: ['version', 'title'],
};

// The dispatch planner sees this on every turn. It may pass through an
// already structured document. Composition happens in the full feature tool.
export const directVisualSchema = {
  ...htmlInputSchema,
  description: '仅直接交付已有结构化材料。oneHtml 新网页用 version=2、kind、title、summary、sections，oneFlowchart 和旧说明用 version=1、title、intro、scenes。还需策划或写作时交给对应功能，不填 direct。',
  properties: { ...htmlInputSchema.properties, sections: { type: 'array', items: { type: 'object' } } },
};

export function validateVisualInput(tool: string, raw: unknown): VisualArtifactDocument {
  if (tool === 'oneHtml' && raw && typeof raw === 'object' && 'version' in raw && raw.version === 2) {
    return validateReportDocument(raw);
  }
  if (tool !== 'oneHtml' && tool !== 'oneFlowchart') throw new Error('未知的视觉工具');
  return validateVisualDocument(raw);
}
