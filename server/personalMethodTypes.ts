/** Shared, data-only contract. Do not import task records or model bindings here. */
export const METHOD_KINDS = {
  parkProposal:'园区合作提案', proposal:'合作提案', diagnosis:'经营诊断', fieldGuide:'活动现场指南',
  quotation:'报价表', spreadsheet:'数据表格', slides:'演示文稿', flowchart:'流程图', web:'网页方案', report:'分析报告',
} as const;
export type MethodKind = keyof typeof METHOD_KINDS;

export const METHOD_STYLES = {
  takeaway:'先说结论，再展开依据',
  plain:'用日常语言解释专业概念',
  compare:'选项并排对照，注明各自限制',
  evidence:'标出资料出处和待确认项',
  action:'末尾列出下一步、负责人和时间',
} as const;
export type MethodStyle = keyof typeof METHOD_STYLES;
export type PersonalMethod = {
  id:string;kind:MethodKind;name:string;instructions:string;version:string;
  revision:number;createdAt:string;updatedAt:string;deletedAt?:string;
};
export type MethodCandidate = {
  taskId:string;messageId:string;version:string;kind:MethodKind;name:string;deliveredAt?:string;part?:boolean;method?:PersonalMethod;
};
export type MethodPreference = {
  kind:MethodKind;styles:MethodStyle[];revision:number;updatedAt:string;
};
export type PersonalMethodLibrary = {methods:PersonalMethod[];preferences:MethodPreference[]};
