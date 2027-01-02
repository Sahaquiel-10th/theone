import {createHash} from 'node:crypto';
import type {Conversation,Database,Message} from './types.js';
import type {ChatOperation} from './chatOperations.js';
import {executionHasCurrentTerminal} from './executionService.js';
import {executionRoundAnchor} from './executionContinuation.js';
import {executionAnswerMissing,executionExplicitlyUnfinished} from './executionResultState.js';
import {executionProjectKey} from './projectFolder.js';
import type {WorkRun} from './coordinatorTypes.js';
import type {WorkScope} from './coordinatorService.js';
import {CoordinatorError} from './executorProfiles.js';
import {OrchestrationInputError} from './taskOrchestrator.js';
import {notionDeliveryNote} from './notionCompletion.js';

const own=(item:{workspaceId:string;userId:string},scope:WorkScope)=>item.workspaceId===scope.workspaceId&&item.userId===scope.userId;
const articleHash=(value:string)=>createHash('sha256').update(value).digest('hex');
const missingDraft=()=>new CoordinatorError('无法核对这一轮的完整正文，尚未保存到 Notion。请先在原对话确认结果，或贴出要保存的原文。');
function boundArticle(conversationId:string,operationId:string,message:Message,content:string,source?:WorkRun['notionArticleSource']){
  const binding={conversationId,operationId,messageId:message.id!,messageDigest:articleHash(message.content),digest:articleHash(content)};
  if(source&&(Object.keys(binding) as (keyof typeof binding)[]).some(key=>binding[key]!==source[key]))throw new CoordinatorError('原文章或来源已变化，尚未保存。请先核对最新原文。',409);
  return {source:binding,content};
}

// A submitted project operation is only an acceptance, never the article.
// Recheck the exact accepted round and its server-owned answer span on every
// read, including the worker's last read before a Notion save.
function projectArticle(db:Database,s:WorkScope,chat:Conversation,op:ChatOperation|undefined,source?:WorkRun['notionArticleSource'],selected?:string){
  if(!chat.projectChat||!chat.folderId||chat.coordinatorMain||!op?.projectCodex||op.status!=='completed'||op.failure||op.executionCancelled)throw missingDraft();
  const {taskId,round}=op.projectCodex;
  if(db.chatOperations?.filter(o=>own(o,s)&&o.conversationId===chat.id&&o.projectCodex?.taskId===taskId&&o.projectCodex.round===round).length!==1)throw missingDraft();
  const tasks=db.executionTasks.filter(t=>own(t,s)&&t.conversationId===chat.id&&t.id===taskId);
  const task=tasks[0],terminal=task?.terminalReceipt;
  if(tasks.length!==1||task.provider!=='codex'||task.projectId!==chat.folderId||task.proposal||task.status!=='completed'
    ||task.executionSafetyHold||task.transportInterruption||task.lastError||task.executorFailure||(task.reportRound??0)!==round
    ||(round?task.preparationOperationId:task.dispatchOperationId)!==op.operationId||!executionHasCurrentTerminal(task)
    ||terminal?.disposition!=='accepted'||terminal.outcome!=='completed'||!terminal.receiptMessageId)throw missingDraft();
  try{executionProjectKey(db,task);}catch{throw missingDraft();}
  const {inputMessageId,receiptMessageId}=executionRoundAnchor({...task,roundReceiptMessageId:terminal.receiptMessageId});
  if(terminal.receiptMessageId!==receiptMessageId||selected&&selected!==receiptMessageId)throw missingDraft();
  const records=db.messages.filter(m=>own(m,s)&&m.conversationId===chat.id&&m.id===receiptMessageId);
  const replies=chat.messages.filter(m=>m.id===receiptMessageId);
  const record=records[0],message=replies[0],span=record?.localDelivery;
  const input=chat.messages.find(m=>m.id===inputMessageId&&m.role==='user');
  if(records.length!==1||replies.length!==1||record.role!=='assistant'||message.role!=='assistant'||message.imageUrl||message.attachments?.length
    ||record.imageUrl||record.attachmentIds?.length||[message,record].some(m=>m.rejectedSubmission||m.finishReason==='length'||m.finishReason==='filtered')
    ||record.content!==message.content||record.createdAt!==message.createdAt||message.createdAt!==terminal.receivedAt
    ||!span||span.executionId!==taskId||span.state!=='completed'||span.round!==round||span.inputMessageId!==inputMessageId
    ||!input||chat.messages.indexOf(input)>=chat.messages.indexOf(message)
    ||!db.messages.some(m=>own(m,s)&&m.conversationId===chat.id&&m.id===inputMessageId&&m.role==='user'&&m.content===input.content)
    ||!Number.isSafeInteger(span.answerStart)||!Number.isSafeInteger(span.answerLength)||span.answerStart<0||span.answerLength<1
    ||span.answerLength>50000||span.answerStart+span.answerLength>record.content.length)throw missingDraft();
  const content=record.content.slice(span.answerStart,span.answerStart+span.answerLength);
  if(content!==task.finalResponse?.trim()||executionAnswerMissing(content)||executionExplicitlyUnfinished(content))throw missingDraft();
  // Never silently redact an "exact original". Refuse local references in
  // the answer itself, including Markdown links, even after URL encoding.
  const plain=content.replace(/%2f/ig,'/').replace(/%5c/ig,'\\').replace(/%3a/ig,':');
  if(task.targetName&&plain.includes(task.targetName)||/【本机执行回执|本轮工具回传|工作位置：|file:\/|(?:~|\$HOME|%USERPROFILE%)[\\/]|[a-z]:[\\/](?!\/)|\\\\[^\\]+\\|\/(?:Users|Volumes|private|Library|Applications|home|root|tmp|mnt|var|etc|opt)\/|(?:^|[\s(（："'])\/[^/\s]+\//iu.test(plain))
    throw new CoordinatorError('正文含本机路径或执行记录，尚未保存到 Notion。请去掉这些内容后再保存。');
  return boundArticle(chat.id,op.id,message,content,source);
}

/** Exact stored text, not a summary selected by another model. Only the known
 * server-appended delivery suffix is separated from the authored content. */
export function existingNotionArticle(db:Database,s:WorkScope,conversationId:string,source?:WorkRun['notionArticleSource'],selectedMessageId?:string):{source:NonNullable<WorkRun['notionArticleSource']>;content:string}|undefined{
  const conversation=db.conversations.find(c=>own(c,s)&&c.id===conversationId&&!c.archived);
  if(!conversation)throw new CoordinatorError('原文章不属于当前账号或已不可用，尚未保存。',403);
  const operations=(db.chatOperations??[]).filter(op=>own(op,s)&&op.conversationId===conversationId);
  const candidate=source?operations.find(op=>op.id===source.operationId):operations.at(-1);
  const replyId=source?.messageId??conversation.messages.filter(m=>m.role==='assistant').at(-1)?.id;
  if(candidate?.projectCodex||replyId?.startsWith('execution_receipt_')||selectedMessageId?.startsWith('execution_receipt_')){
    if(!source&&(!replyId||selectedMessageId&&selectedMessageId!==replyId))throw missingDraft();
    return projectArticle(db,s,conversation,candidate,source,selectedMessageId??replyId);
  }
  const eligible=operations.filter(op=>!op.failure&&(
    op.workRun?.resultMessageId&&['completed','failed'].includes(op.workRun.state)&&['completed','partial','returned'].includes(op.workRun.resultOutcome??'')
    ||!op.workRun&&op.status==='completed'&&op.assistantMessageId&&!op.dispatchedTaskId&&!op.dispatchedTaskIds?.length));
  const selected=conversation.coordinatorMain?(selectedMessageId?eligible.filter(op=>op.assistantMessageId===selectedMessageId):eligible):eligible;
  if(!source&&conversation.coordinatorMain&&selected.length>1)throw new OrchestrationInputError('主对话中有多份已有回复，不能猜哪一份是要保存的文章。请先用 read_context 的 messageId 读取那条原文，再交接保存；不要复制最近的普通答复或用摘要代替。');
  const operation=source?operations.find(op=>op.id===source.operationId):selected.at(-1);
  if(!operation)return;
  if(operation.workRun?.notionArticleSource&&!source)return existingNotionArticle(db,s,operation.workRun.notionArticleSource.conversationId,operation.workRun.notionArticleSource);
  const messageId=operation.workRun?.resultMessageId??operation.assistantMessageId;
  const message=conversation.messages.find(message=>message.id===messageId&&message.role==='assistant'&&!message.imageUrl&&!message.attachments?.length&&message.finishReason!=='length'&&message.finishReason!=='filtered');
  if(!message?.content.trim()||message.content.length>50000)return;
  let content=message.content;
  if(operation.workRun?.notionTarget){
    // Delivery facts can advance after the message was persisted. Match only
    // finite server-owned suffixes for this exact page, then let an existing
    // source binding choose by its immutable original body hash.
    const pageId=operation.workRun.notionReceipt?.pageId??operation.workRun.notionTarget.pageId;
    const url=pageId&&/^[a-f0-9]{32}$/i.test(pageId.replaceAll('-',''))?`https://www.notion.so/${pageId.replaceAll('-','')}`:undefined;
    const suffixes=[notionDeliveryNote(operation.workRun.notionReceipt,operation.workRun.notionTarget.pageId),'\n\n本轮尚未确认保存到 Notion。',...(url?['已保存到 Notion · 已回读核对','已保存到 Notion','打开 Notion 原文'].map(label=>`\n\n[${label}](${url})`):[])];
    const candidates=[content];
    // Earlier workflow results could receive the same server link twice.
    // Bound the compatibility path to those two known append sites.
    for(let depth=0;depth<2;depth++)for(const candidate of [...candidates])for(const suffix of suffixes)if(candidate.endsWith(suffix)){
      const stripped=candidate.slice(0,-suffix.length);if(!candidates.includes(stripped))candidates.push(stripped);
    }
    if(source){const matches=candidates.filter(candidate=>articleHash(candidate)===source.digest);if(matches.length!==1)throw new CoordinatorError('原文章或来源已变化，尚未保存。请先核对最新原文。',409);content=matches[0];}
    else content=candidates.at(-1)!;
  }
  if(!content.trim())return;
  return boundArticle(conversationId,operation.id,message,content,source);
}
