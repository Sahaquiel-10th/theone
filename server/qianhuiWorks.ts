import { createHash, randomUUID } from 'node:crypto';
import type { Store } from './db.js';
import type { Database } from './types.js';
import { industryChatModel, IndustryModelError } from './industryModel.js';
import { privateIndustryState, IndustryError, type IndustryActor } from './industryState.js';
import { callModelWithTools } from './modelGateway.js';
import { runBilledModel } from './modelBilling.js';
import { OneKeyPresenceError } from './oneKeyPresence.js';
import { PowerAvailabilityError } from './powerBilling.js';
import { assertQianhuiAccess, QianhuiSourceError, type QianhuiSourceService } from './qianhuiSource.js';
import { noteRequest, readNotes, type NoteSearch } from './qianhuiNotes.js';
import { noteBinding } from './knowledge/knowledgeService.js';
import { wantsNotes } from '../src/qianhuiNotes.js';
import { contentMessages, draftFromUserFacts, extractDraft, kindLabels, needsEvidence, parseInput, QianhuiError, textField, topicBody, type QianhuiWork } from './qianhuiContent.js';

type Status = 'running'|'completed'|'failed'|'uncertain'|'deleted';
export type QianhuiEntry = {
  id:string; userId:string; workspaceId:string; requestKey:string; digest:string; instance:string; status:Status;
  work?: QianhuiWork; message?: string; startedAt?:string;
};
const instance = randomUUID();
type Source = Pick<QianhuiSourceService,'search'|'verifySnapshot'>;
function entries(db: Database, actor:IndustryActor, create = false) {
  assertQianhuiAccess(db,actor);
  const state = privateIndustryState(db,actor,create);
  if (!state) return [];
  if (create) state.qianhuiWorks ??= [];
  return state.qianhuiWorks ?? [];
}
function owned(db:Database, actor:IndustryActor) {
  return entries(db,actor).filter(item=>item.workspaceId===actor.workspaceId && item.userId===actor.id);
}
function requireWork(db:Database, actor:IndustryActor, id:string) {
  const entry = owned(db,actor).find(item=>item.id===id && item.work && item.status==='completed');
  if (!entry?.work) throw new QianhuiError('未找到这篇作品',404,'QIANHUI_WORK_NOT_FOUND');
  return {entry,work:entry.work};
}
function receipt(entry?:QianhuiEntry) {
  if (!entry) return {status:'missing' as const};
  if (entry.status==='running' && entry.instance!==instance) return {status:'uncertain' as const,message:'服务重启，原任务结果待核对。'};
  return {status:entry.status,message:entry.message,work:entry.work?structuredClone(entry.work):undefined};
}
export function publicQianhuiError(error: unknown) {
  if (error instanceof QianhuiError || error instanceof QianhuiSourceError || error instanceof IndustryError || error instanceof IndustryModelError) return error;
  if (error instanceof OneKeyPresenceError) return new QianhuiError(error.message,428,error.code);
  if (error instanceof PowerAvailabilityError) return new QianhuiError(error.message,402,error.code);
  return new QianhuiError('本次操作未完成，请核对原请求结果',502,'QIANHUI_UNAVAILABLE');
}
export class QianhuiWorks {
  constructor(private store:Store, private source:Source, private call=callModelWithTools, private notes?:NoteSearch) {}
  async list(actor:IndustryActor) {
    return owned(await this.store.read(),actor).flatMap(item=>item.work?[structuredClone(item.work)]:[])
      .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
  }
  async request(actor:IndustryActor,key:string) {
    return receipt(owned(await this.store.read(),actor).find(item=>item.requestKey===key));
  }
  async edit(actor:IndustryActor,id:string,body:Record<string,unknown>) {
    if (!body || (!Object.hasOwn(body,'title') && !Object.hasOwn(body,'content'))) throw new QianhuiError('请填写需要保存的修改');
    const title=body.title===undefined?undefined:textField(body.title,160,'标题');
    const content=body.content===undefined?undefined:textField(body.content,20000,'正文');
    return this.store.mutate(db=>{
      const {work}=requireWork(db,actor,id);
      if (body.expectedUpdatedAt!==work.updatedAt) throw new QianhuiError('作品已更新，请重新打开后修改',409);
      if (title!==undefined) work.title=title;
      if (content!==undefined && content!==work.content) {
        // A free-form revision cannot update individual cards. Keep the original
        // server-generated set with the work, never trust cards from an edit.
        const cards=work.topics ?? work.originalTopics;
        if (work.kind==='topics' && cards?.length) {
          if (content===topicBody(cards)) {
            work.topics=cards;
            delete work.originalTopics;
          } else {
            work.originalTopics=cards;
            delete work.topics;
          }
        }
        work.content=content;
      }
      work.updatedAt=new Date(Math.max(Date.now(),Date.parse(work.updatedAt)+1)).toISOString();
      return structuredClone(work);
    });
  }
  async remove(actor:IndustryActor,id:string) {
    await this.store.mutate(db=>{
      const {entry}=requireWork(db,actor,id);
      entry.status='deleted'; delete entry.work;
    });
  }
  async generate(actor:IndustryActor, keyId:string, raw:Record<string,unknown>, verifyKey:()=>Promise<void>, requireBrand=()=>{}) {
    const input=parseInput(raw), digest=createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const scope={workspaceId:actor.workspaceId,userId:actor.id};
    const fetchNotes=!input.revision && wantsNotes(input.topic,input.useNotes);
    const verifyActor=(db:Database)=>{
      assertQianhuiAccess(db,actor);
      if (!db.oneKeyDevices.some(d=>d.id===keyId && d.workspaceId===actor.workspaceId && d.userId===actor.id && d.status==='active')) throw new QianhuiError('请重新连接 ONE Key',428,'ONE_KEY_REQUIRED');
    };
    const begun=await this.store.mutate(db=>{
      verifyActor(db);
      const rows=owned(db,actor);
      const prior=rows.find(item=>item.requestKey===input.key);
      if (prior) {
        if (digest!==prior.digest) throw new QianhuiError('同一提交编号已经用于另一项创作',409);
        const result=receipt(prior);
        if (result.work) return {replay:result.work} as const;
        throw new QianhuiError(result.message|| (result.status==='running'?'作品正在生成，请稍后查看':'原作品已删除或原请求已结束'),409);
      }
      const parent=input.parentId?structuredClone(requireWork(db,actor,input.parentId).work):undefined;
      if (input.revision && parent?.kind!==input.kind) throw new QianhuiError('请选择与当前类型相同的原稿');
      if (rows.filter(item=>item.status==='running' && item.instance===instance).length>=3) throw new QianhuiError('已有创作正在进行，请稍后再试',429);
      if (rows.length>=10000) throw new QianhuiError('创作记录已满，请联系管理员',429);
      let startedAt=new Date().toISOString();
      if (fetchNotes && raw.retryOf!==undefined) {
        const original=rows.find(row=>row.requestKey===raw.retryOf && row.status==='failed');
        if (!original || original.digest!==createHash('sha256').update(JSON.stringify({...input,key:original.requestKey})).digest('hex')) {
          throw new QianhuiError('无法核对上次的创作要求，请返回编辑。',409);
        }
        startedAt=original.startedAt??startedAt;
      }
      const entry:QianhuiEntry={id:'qhw_'+randomUUID(),requestKey:input.key,userId:actor.id,workspaceId:actor.workspaceId,digest,instance,status:'running',startedAt};
      entries(db,actor,true).push(entry);
      const history=fetchNotes || parent?.noteSource ? [] : rows.flatMap(item=>item.work && !item.work.noteSource?[item.work]:[]).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)).slice(0,30)
        .flatMap(w=>w.topics?.map(t=>t.title+'：'+t.angle.slice(0,130))||[w.title]);
      return {id:entry.id,parent,history,startedAt,binding:fetchNotes?noteBinding(db,scope):undefined} as const;
    });
    if ('replay' in begun && begun.replay) return begun.replay;
    if (input.revision && begun.parent) {
      input.style=begun.parent.style ?? input.style;
      input.length=begun.parent.length ?? input.length;
      input.count=begun.parent.count ?? input.count;
    }
    const requestId=begun.id!;
    let called=false, returned=false;
    try {
      // Only fixed method terms may enter the shared brand's provider search.
      // The reader's actual topic is matched in the pinned file locally.
      const methodQuery=({
        综合推荐:'创始人 商业洞察 客户案例', 创始人故事:'创业经历 转折', 客户痛点:'客户咨询 服务交付',
        行业观察:'行业观察 商业洞察', 深度观点:'商业洞察', 人物故事:'人物故事 创业经历',
        招募介绍:'活动招募 交付', 观点分享:'商业洞察', 项目考察:'项目考察', 润色改稿:'朋友圈',
      }[input.style] ?? '创始人 口播');
      const localQuery=(input.topic || begun.parent?.topic || begun.parent?.title || methodQuery).slice(0,400);
      await verifyKey();
      const noteSource=fetchNotes?noteRequest(input.topic,begun.startedAt!):input.revision?begun.parent?.noteSource:undefined;
      let items:{title:string;content:string}[],sourceNotice:string|undefined,sourceTitles:string[];
      let verifySource:((db:Database)=>void)|undefined;
      if (noteSource && !input.revision) {
        const found=await readNotes(this.notes,scope,input.topic,noteSource,begun.binding);
        items=found.items; verifySource=found.verify; sourceNotice=found.notice;
        sourceTitles=items.map(item=>item.title);
      } else if (noteSource && begun.parent) {
        // A quick rewrite uses the saved work. In particular, "today" must not roll over.
        items=[]; sourceTitles=begun.parent.sourceTitles;
        sourceNotice='根据原稿修改，未重新检索。'+(begun.parent.sourceNotice??'').replace(/^根据原稿修改，未重新检索。/,'');
      } else {
        requireBrand();
        const brand=await this.source.search(actor,methodQuery,localQuery);
        items=brand.items.slice(0,6).map(s=>({title:s.title,content:s.content.slice(0,4000)}));
        verifySource=db=>{requireBrand();this.source.verifySnapshot(db,actor,brand.binding);};
        sourceTitles=[...new Set(items.map(item=>item.title))];
        if (!items.length) sourceNotice='本次检索没有匹配素材，稿件依据输入内容生成。';
      }
      const useInputFacts=!items.length && needsEvidence(input) && !input.revision;
      if (useInputFacts && !input.topic) throw new QianhuiError('素材库没有找到支撑这篇稿件的案例，请换一个具体关键词。',422,'QIANHUI_EVIDENCE_REQUIRED');
      const guard=(db:Database)=>{
        verifyActor(db);
        verifySource?.(db);
        if (input.parentId && requireWork(db,actor,input.parentId).work.updatedAt!==begun.parent!.updatedAt) throw new QianhuiError('原作品已修改，请重新选用',409);
      };
      await verifyKey();
      const db=await this.store.read(); guard(db);
      const model=industryChatModel(db,scope);
      const messages=contentMessages(input,items,begun.history!,begun.parent,noteSource);
      if (db.settings.safetyRules) messages.unshift({role:'system', content:db.settings.safetyRules});
      const maxOutputTokens=input.kind==='article'||input.length==='长口播'?6500:3500;
      const result=await runBilledModel(this.store,{
        ...scope,model,input:{messages},activity:'qianhui_text',requestId,maxOutputTokens,
        beforeReserve:(fresh)=>{
          guard(fresh);
          const current=fresh.models.find(m=>m.id===model.id && m.enabled);
          if (!current || current.apiKey!==model.apiKey || current.model!==model.model || current.protocol!==model.protocol || current.baseUrl!==model.baseUrl) throw new QianhuiError('模型配置已更新，请重试',409);
          if (fresh.modelUsageRecords.some(row=>row.requestId===requestId)) throw new QianhuiError('该请求已有模型回执，请核对原结果',409);
        },
      },async selected=>{called=true;return this.call(selected,messages,[],requestId,{maxOutputTokens});});
      returned=true;
      if (result.toolCalls.length || result.finishReason==='length' || result.finishReason==='filtered') throw new QianhuiError('本次稿件未生成完整，请核对后重新生成',502);
      if (noteSource && /^\s*(?:```(?:json)?\s*)?\{\s*"missingFacts"\s*:/.test(result.content)) {
        throw new QianhuiError('读到的笔记不足以写这个主题，请换个日期或补充相关素材。',422,'QIANHUI_EVIDENCE_REQUIRED');
      }
      const draft=extractDraft(useInputFacts ? draftFromUserFacts(result.content,input) : result.content,input), now=new Date().toISOString();
      const work:QianhuiWork={...draft,id:requestId,kind:input.kind,topic:input.topic||begun.parent?.topic||kindLabels[input.kind],createdAt:now,updatedAt:now,
        style:input.style || undefined,length:input.length||undefined,count:input.kind==='topics'?input.count:undefined,
        sourceTitles,sourceNotice,noteSource,
      };
      return await this.store.mutate(fresh=>{
        guard(fresh);
        const record=owned(fresh,actor).find(item=>item.id===requestId);
        if (!record || record.status!=='running') throw new QianhuiError('原请求状态已改变，请核对作品列表',409);
        record.work=work; record.status='completed';
        return structuredClone(work);
      });
    } catch (error) {
      const safe=publicQianhuiError(error);
      await this.store.mutate(db=>{
        const record=db.users.find(u=>u.id===actor.id)?.industry?.qianhuiWorks?.find(item=>item.id===requestId && item.userId===actor.id && item.workspaceId===actor.workspaceId);
        if (record?.status==='running') {
          record.status=called&&!returned?'uncertain':'failed';
          record.message=returned?safe.message+' 本次已调用模型，重新生成将作为一次新请求。'
            :called?'模型调用已发起，结果待核对。':safe.message;
        }
      });
      throw safe;
    }
  }
}
