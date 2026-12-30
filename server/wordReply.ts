import type {ChatOperation} from './chatOperations.js';
import type {Conversation,Database} from './types.js';
import {CoordinatorError} from './executorProfiles.js';
import {taskInputContentDigest} from './taskInputSource.js';
import {resolvedTextTimeout} from './feasibilityReply.js';

export class WordSourceUnavailable extends CoordinatorError {
 constructor(){super('没有找到可直接导出的上一条完整文字回复。请在需要的回复下点“导出 Word”，或粘贴需要整理的正文。',409);}
}

type Scope={workspaceId:string;userId:string};
export type WordReplySource={operationId:string;messageId:string;digest:string};
const own=(item:Scope,s:Scope)=>item.workspaceId===s.workspaceId&&item.userId===s.userId;

// An explicit format-only follow-up, never a request to write/research something
// new, save on this computer, or send the result to another person.
export function wordReplyRequested(text:string){
 if(text.length>160)return false;
 const request=text.normalize('NFKC').replace(/[ \t]/g,'').trim();
 return /^(?:好的?[,。]?)?(?:请|麻烦)?(?:你)?(?:帮我|给我)?(?:再|直接|原样)?(?:把|将)?(?:刚才的?|上面(?:的|这份|这段)?|以上的?|上述的?|上(?:一)?(?:条|轮|份|段)(?:的)?|这(?:个|段|份|些))?(?:回复|回答|结果|内容|文字|清单|采购清单|表格|文案|原文)?(?:整理[成为]|转换?[成为]|导出(?:[成为])?|生成|做[成为]|保存[成为]|排版[成为]|制[成为])(?:一[份个])?(?:可编辑的?)?\.?(?:word|docx)(?:版(?:本)?|格式)?(?:文档|文件|表格)?(?:给我|下载)?(?:[,。]?(?:我(?:需要|要|想)?|方便我|用于)(?:发给|交给|给|拿给|转给)(?:采购(?:部|员|同事|人员)?|领导|同事|客户|老板|团队)(?:看|使用|用|核对)?)?(?:吧|谢谢)?[。!~]*$/iu.test(request);
}

export function wordCandidate(chat:Conversation,op:ChatOperation){
 const run=op.workRun;
 if(!chat.projectChat||chat.archived||chat.agentId||chat.notionDocument||!run||op.status!=='completed'||
    op.failure||op.executionCancelled||run.state!=='completed'||!['completed','returned'].includes(run.resultOutcome??'')||
    run.kind==='image'||run.notionTarget||run.localExecution||run.directWord||run.directSpreadsheet||
    !op.assistantMessageId||run.resultMessageId!==op.assistantMessageId)return false;
 return chat.messages.some(m=>m.id===op.assistantMessageId&&m.role==='assistant'&&!m.attachments?.length&&
   !m.rejectedSubmission&&!m.imageUrl&&m.requestId===op.requestId&&m.finishReason==='stop'&&m.content.trim());
}

// Only an exact reply with both a completed operation and a matching stored
// message is eligible. No guessing from display text, summaries or files.
export function readWordReply(db:Database,s:Scope,chat:Conversation,messageId?:string){
 if(!own(chat,s)||!chat.projectChat||chat.archived||chat.agentId||chat.notionDocument||!messageId)return;
 const messages=chat.messages.filter(m=>m.id===messageId);
 const rows=db.messages.filter(m=>own(m,s)&&m.conversationId===chat.id&&m.id===messageId);
 const jobs=(db.chatOperations??[]).filter(o=>own(o,s)&&o.conversationId===chat.id&&o.assistantMessageId===messageId);
 const [msg]=messages,[row]=rows,[op]=jobs;
 if(messages.length!==1||rows.length!==1||jobs.length!==1||!wordCandidate(chat,op)||
    row.role!=='assistant'||row.requestId!==op.requestId||row.attachmentIds?.length||
    row.imageUrl||row.rejectedSubmission||row.finishReason!=='stop'||msg.content!==row.content)return;
 return {source:{operationId:op.id,messageId,digest:taskInputContentDigest(row.content)},content:row.content};
}

export function previousWordSource(db:Database,s:Scope,chat:Conversation,failed?:ChatOperation){
 const last=chat.messages.at(-1);
 if(failed){
   const run=failed.workRun;
   if(!run||last?.id!==run.resultMessageId||chat.messages.at(-2)?.id!==run.inputMessageId||
      !wordReplyRequested(run.instruction)||!resolvedTextTimeout(db,s,chat,failed,'word'))return;
 }else if(chat.workPaused)return;
 const answered=readWordReply(db,s,chat,failed?chat.messages.at(-3)?.id:last?.id);
 if(!answered)return;
 const jobs=(db.chatOperations??[]).filter(o=>own(o,s)&&o.conversationId===chat.id&&o.workRun);
 if(jobs.at(failed?-2:-1)?.id===answered.source.operationId)return answered.source;
}
