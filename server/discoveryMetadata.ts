/** Reviewed public routing hints. Never copy prompts, examples of actual user
 * work, credentials or permissions into this projection. */
export type DiscoveryMetadata = {
  industries?: string[];
  scenarios?: string[];
  aliases?: string[];
  avoidWhen?: string;
  examples?: string[];
  acceptance?: string[];
};

export const discoveryLines = {
  examples: {count:3, length:100, label:'成果样例'},
  acceptance: {count:4, length:100, label:'验收标准'},
} as const;

export function validateDiscoveryMetadata(raw: unknown): DiscoveryMetadata | undefined {
  if (raw === undefined) return;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('能力发现信息无效');
  const value = raw as Record<string, unknown>;
  const lists = ['industries', 'scenarios', 'aliases', 'examples', 'acceptance'] as const;
  if (Object.keys(value).some(key => ![...lists, 'avoidWhen'].includes(key))) throw new Error('能力发现只支持行业、场景、别名、不适用说明、成果样例和验收标准');
  const result: DiscoveryMetadata = {};
  for (const key of lists) {
    const list = value[key];
    if (list === undefined) continue;
    const limit = key === 'examples' || key === 'acceptance' ? discoveryLines[key] : {count:12, length:60, label:'每组关键词'};
    if (!Array.isArray(list) || list.length > limit.count || list.some(item => typeof item !== 'string' || !item.trim() || item.length > limit.length)) {
      throw new Error(`${limit.label}最多 ${limit.count} 项，每项不超过 ${limit.length} 字`);
    }
    if ((key==='examples'||key==='acceptance') && list.some(item=>/[\r\n]/.test(item))) {
      throw new Error(`${limit.label}请每行填写一条`);
    }
    result[key] = [...new Set(list.map(item => item.trim()))];
  }
  if (value.avoidWhen !== undefined) {
    if (typeof value.avoidWhen !== 'string' || value.avoidWhen.length > 500) throw new Error('不适用说明最多 500 字');
    result.avoidWhen = value.avoidWhen.trim();
  }
  return result;
}
