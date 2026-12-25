import type { api } from './oneApi';

export type WorkspaceApi = typeof api;
export type QianhuiKind = 'topics' | 'speech' | 'article' | 'moments';
export type Revision = 'shorten' | 'opening' | 'colloquial';
export type GenerateInput = {
  kind: QianhuiKind;
  topic: string;
  style?: string;
  length?: string;
  count?: number;
  parentId?: string;
  revision?: Revision;
  useNotes?: boolean;
  retryOf?: string;
};
export type QianhuiWork = {
  id: string;
  kind: QianhuiKind;
  title: string;
  content: string;
  topic: string;
  topics?: {title: string; angle: string; hook: string}[];
  originalTopics?: QianhuiWork['topics'];
  updatedAt: string;
  createdAt: string;
  sourceTitles: string[];
  sourceNotice?: string;
};
export type QianhuiSource = {
  ready: boolean;
  libraryName: string | null;
  libraryId?: string;
  fileName?: string;
  canConfigure: boolean;
  libraries: {id: string; name: string}[];
  message: string;
};

export const formats = {
  topics: { label: '找选题', action: '推荐选题', optionLabel: '选题方向', options: ['综合推荐', '创始人故事', '客户痛点', '行业观察'], placeholder: '例如：制造业老板第一次做短视频。也可以直接推荐。' },
  speech: { label: '写口播', action: '生成口播稿', optionLabel: '口播时长', options: ['短口播', '长口播'], placeholder: '想对镜头讲什么？输入话题，或选一个已有选题。' },
  article: { label: '写公众号', action: '生成公众号文章', optionLabel: '文章类型', options: ['深度观点', '人物故事', '招募介绍'], placeholder: '这篇文章想讲什么？可以写一个主题或粘贴素材。' },
  moments: { label: '写朋友圈', action: '生成朋友圈文案', optionLabel: '文案类型', options: ['观点分享', '项目考察', '人物故事', '润色改稿'], placeholder: '例如，帮我把今天录的东西写个朋友圈。也可以直接粘贴原文。' }
} as const;
export const qianhuiKinds = Object.keys(formats) as QianhuiKind[];
export function errorText(error: unknown) {
  return error instanceof Error ? error.message : '操作未完成，请重试。';
}
export const qianhuiBase = '/api/qianhui';
