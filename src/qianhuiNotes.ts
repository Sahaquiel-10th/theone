// The editor previews the same source choice the server uses for plain text requests.
// A quoted example or a pasted transcript isn't itself an instruction to read notes.
const named = /得到大脑|得到笔记|get\s*(?:note|笔记)/i;
const recording = /录音|语音笔记|(?<![记登目收摘])录(?:下(?:来)?|制|好|完|过)?的(?!视频|短片|画面)|录了(?:一段|一条|个)(?!视频)/;
const dates = /今天|今日|昨天|昨日|前天|(?<!\d)(?:20\d{2}[-/.年]\d{1,2}[-/.月]\d{1,2}|\d{1,2}月\d{1,2}|\d{1,2}\/\d{1,2})(?:日|号)?(?!\d)/g;
const relativeRange = /上周|本周|这周|最近|上个月|本月|近[一二三四五六七八九十几\d]+天/;

export function noteIntent(topic: string) {
  const request = topic.normalize('NFKC').split(/(?:正文|原文|引用|示例|材料|录音内容|转写稿)(?:如下|内容)?:/)[0]
    .replace(/“[^”]*”|「[^」]*」|"[^"]*"|《[^》]*》|^>.*$/gm, ' ').trim();
  const recordingsOnly = recording.test(request);
  const datesFound = [...new Set(request.replace(/\s+/g,'').replace(/(?:今天|今日)(?=帮我|给我|替我|麻烦|请你)/g,'').match(dates) ?? [])];
  const range = relativeRange.test(request);
  const declined = /(?:不要|不用|无需|不必|别|禁止|不需要|不去|不查|不读|不调用|不参考|不要用)[^，,。;\n]{0,14}(?:得到大脑|得到笔记|get\s*(?:note|笔记)|知识库|笔记|录音|录的)|(?:只|仅)(?:用|按|依据|参考)(?:以下|下方|这段|原文|我给的)/i.test(request);
  const requested = !declined && (named.test(request) || recordingsOnly && (datesFound.length > 0 || range));
  const moments = /(?:写|发|生成|整理|改)(?:成|为|一|个|条|篇|份|下|则|段|出){0,3}朋友圈/.test(request)
    && !/选题|不要写|不用写/.test(request);
  return { requested, declined, recordingsOnly, moments, date: datesFound[0], ambiguous: datesFound.length > 1 || range };
}

export function wantsNotes(topic: string, useNotes?: boolean) {
  const intent = noteIntent(topic);
  return !intent.declined && (useNotes ?? intent.requested);
}
