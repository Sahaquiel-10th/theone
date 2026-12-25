import {noteIntent} from '../src/qianhuiNotes.js';
import {addDays, calendarDay} from './runtimeContext.js';
import {validCalendarDay} from './knowledge/temporal.js';
import {noteBinding, type KnowledgeService} from './knowledge/knowledgeService.js';
import type {IndustryScope} from './industryState.js';
import type {Database} from './types.js';
import {QianhuiError, type QianhuiWork} from './qianhuiContent.js';

export type NoteSearch = Pick<KnowledgeService, 'recallNotes'>;
type NoteSource = NonNullable<QianhuiWork['noteSource']>;

export function noteRequest(topic:string, at:string):NoteSource {
  if (!topic.trim()) throw new QianhuiError('请补充要查找的笔记主题或录音日期。');
  const {date,recordingsOnly,ambiguous}=noteIntent(topic);
  const dateError=new QianhuiError('请指定一个笔记创建日，例如“今天录的”或“3 月 8 日的录音”。日期按北京时间计算。',422,'QIANHUI_NOTE_DATE');
  if (ambiguous || recordingsOnly && !date) throw dateError;
  if (!date) return {recordingsOnly};
  const today=calendarDay(at,'Asia/Shanghai');
  let day:string;
  if (/今天|今日/.test(date)) day=today;
  else if (/昨天|昨日/.test(date)) day=addDays(today,-1);
  else if (date==='前天') day=addDays(today,-2);
  else {
    const fields=date.match(/\d+/g)!;
    if (fields.length===2) fields.unshift(today.slice(0,4));
    day=fields.map(s=>s.padStart(2,'0')).join('-');
    if (!validCalendarDay(day)) throw dateError;
  }
  return {day,recordingsOnly};
}

export async function readNotes(service:NoteSearch|undefined, scope:IndustryScope,
  topic:string, request:NoteSource, binding?:string) {
  const required=new QianhuiError('请先在当前空间的「知识连接」中连接得到大脑，或取消勾选后粘贴素材。',409,'QIANHUI_NOTES_REQUIRED');
  if (!service || !binding) throw required;
  const verify=(db:Database)=>{
    if (noteBinding(db,scope)!==binding) throw new QianhuiError('得到大脑授权已变化，请检查连接后重新生成。',409,'QIANHUI_NOTES_CHANGED');
  };
  const result=await service.recallNotes(scope,topic.slice(0,1000),{...request,expectedBinding:binding}).catch(()=>{
    throw new QianhuiError('无法读取当前空间的得到大脑，请检查授权或稍后重试。',409,'QIANHUI_NOTES_UNAVAILABLE');
  });
  if (result.status==='not_connected') throw required;
  const {day,recordingsOnly}=request;
  const label=recordingsOnly?'录音转写':'笔记正文';
  const when=day?day+'（北京时间，按笔记创建日）':'';
  const available=result.chunks.filter(c=>c.content.trim() && c.content.trim()!==c.title.trim());
  if (!available.length || !['used','partial'].includes(result.status)) {
    throw new QianhuiError(result.failures[0]?.message ||
      '得到大脑本次未找到'+when+'可用的'+label+'。请确认日期、换个关键词，或取消勾选后直接粘贴素材。',422,'QIANHUI_NOTES_EMPTY');
  }
  // Bound each contribution without starving later recordings. Never persist transcripts or provider links.
  const limit=Math.floor(32_000/available.length);
  const items=available.map((c,i)=>({title:c.title.trim().slice(0,120)||'素材 '+(i+1),content:c.content.slice(0,limit)}));
  const partial=result.status==='partial'||available.length!==result.chunks.length||available.some(c=>c.content.length>limit);
  const notice='已参考得到大脑'+when+'的 '+items.length+' 条'+label+'。'+
    (partial?'仅使用了部分内容。'+(result.failures[0]?.message??''):'');
  return {items,notice,verify};
}
