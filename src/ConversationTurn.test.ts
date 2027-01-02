import test from 'node:test';
import {registerHooks} from 'node:module';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ConversationTurns,indexConversationTurns,type ConversationTurn} from './ConversationTurn';
import {ConversationReply} from './ConversationReply';
import {TaskRecoveryGuidance} from './TaskRecoveryGuidance';
import {matchesTimeoutReceipt,timeoutReceipt} from './taskMessagePresentation';
import type {ConversationRunTurn} from '../server/conversationTurns';
import {CoordinatorConversation} from './preview/CoordinatorConversation';
import type {Message} from './preview/dispatchPreviewState';

const css=registerHooks({load(url,context,next){
 return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,context);
}});
const {ThingsPanel}=await import('./ThingsPanel');
css.deregister();

const question:Message={id:'q',role:'user',text:'先看资料，再写一封邮件'};
const base:ConversationTurn={id:'job',inputMessageId:'q',taskId:'doc',state:'running'};
const render=(turn:Partial<ConversationTurn>)=>renderToStaticMarkup(createElement(ConversationTurns,{turns:[{...base,...turn}]}));
const chat=(messages:Message[],turns:ConversationTurn[])=>renderToStaticMarkup(createElement(CoordinatorConversation,{messages,tasks:[],turns,pending:false,onOpen:()=>{}}));

test('only an anchored failed timeout and its exact report can share a disclosure',()=>{
 const latest={id:'job',resultMessageId:'answer',state:'failed',resultOutcome:'failed',userReport:'卡在“整理完整成果”：等待模型回复超时。'};
 const recovery={kind:'retry' as const,modelTimeout:true as const,attachment:true as const,sourceJobId:'job',requestId:'work_123',message:'没有收到完整回复。'};
 const receipt=timeoutReceipt(latest,recovery);
 const turn={...base,state:'failed',timeoutReceipt:receipt,actions:'查看本次处理记录'};
 const {timeouts}=indexConversationTurns([question],[turn]);
 const message={id:'answer',requestId:'work_123',role:'assistant',finishReason:'stop',content:latest.userReport};
 assert.equal(matchesTimeoutReceipt(message,timeouts.get('answer')),true);
 for(const extra of [{role:'user'},{id:'other'},{requestId:'work_other'},{requestId:undefined},{finishReason:'length'},
  {rejectedSubmission:{}},{content:latest.userReport+'\n已返回的正文'}]){
   assert.equal(matchesTimeoutReceipt({...message,...extra},receipt),false);
 }
 for(const extra of [{state:'running'},{state:'completed'},{resultOutcome:'partial'},{resultMessageId:undefined},{userReport:''},{id:'earlier-job'}]){
   assert.equal(timeoutReceipt({...latest,...extra},recovery),undefined);
 }
 assert.equal(timeoutReceipt(latest,{...recovery,modelTimeout:undefined}),undefined);
 assert.equal(timeoutReceipt(latest,{...recovery,kind:'review_notion'}),undefined);
 assert.equal(indexConversationTurns([], [turn]).timeouts.size,0);
 assert.equal(indexConversationTurns([question],[{...turn,actions:null}]).timeouts.size,0);
});

test('the main chat folds only the redundant failure text and preserves source warnings, reply actions and partial content',()=>{
 const run:ConversationRunTurn={taskId:'task',originMessageId:'q',topicId:'',jobId:'job',inputMessageId:'input',operationId:'operation',
  title:'写摘要',updatedAt:'2026-12-30',state:'failed',canStop:false,resultOutcome:'failed',resultMessageId:'answer',userReport:'原始超时记录',
  recovery:{kind:'support',sourceJobId:'job',modelTimeout:true,requestId:'work_123',message:'超时'},
  resultMessage:{id:'answer',role:'assistant',requestId:'work_123',finishReason:'stop',content:'原始超时记录',createdAt:'2026-12-30',attachmentWarning:'已按问题选取相关片段'}};
 const reply=(patch:Partial<ConversationRunTurn>)=>renderToStaticMarkup(createElement(ConversationReply,{run:{...run,...patch},controls:()=>'反馈'}));
 const html=reply({});
 assert.match(html,/<details><summary>查看本次处理记录<\/summary><p>原始超时记录<\/p><\/details>/);
 assert.match(html,/已按问题选取相关片段.*反馈/);
 for(const patch of [{resultOutcome:'partial' as const},{recovery:undefined},{local:true as const},
  {resultMessage:{...run.resultMessage!,content:'已写出的正文'}}]){
  assert.doesNotMatch(reply(patch),/查看本次处理记录/);
  assert.match(reply(patch),/原始超时记录|已写出的正文/);
 }
});

test('project chat keeps the exact original report once, with files and attachment warnings still visible',()=>{
 const latest={id:'job',resultMessageId:'answer',state:'failed',resultOutcome:'failed',userReport:'原始超时记录'};
 const recovery={kind:'retry' as const,modelTimeout:true as const,attachment:true as const,sourceJobId:'job',requestId:'work_123',message:'没有收到完整回复。'};
 const turn={...base,state:'failed',timeoutReceipt:timeoutReceipt(latest,recovery),actions:createElement('section',{},
  createElement(TaskRecoveryGuidance,{recovery}),
  createElement('details',{},createElement('summary',{},'查看本次处理记录'),latest.userReport))};
 const answer={id:'answer',role:'assistant',content:latest.userReport,requestId:'work_123',finishReason:'stop'};
 const renderProject=(message:typeof answer&{attachmentWarning?:string;attachments?:{id:string;originalName:string}[]})=>
  renderToStaticMarkup(createElement(ThingsPanel,{items:[{id:'doc',title:'资料',updatedAt:'2026-12-31',messages:[
   {id:'q',role:'user',content:'整理资料'},message]}],selectedId:'doc',inline:{blocked:false,localLabel:'本机执行'},
   drafts:{doc:'未发出的草稿'},turns:[turn],onSelect:()=>{},onSend:()=>assert.fail(),onDraftChange:()=>{},onWorkbench:()=>{},onMore:()=>{},hasMore:false,loadingMore:false}));
 const html=renderProject(answer);
 assert.equal(html.match(/原始超时记录/g)?.length,1);
 assert.match(html,/没有收到完整回复.*查看本次处理记录.*原始超时记录.*未发出的草稿/);
 assert.doesNotMatch(html,/<article class="assistant"/);
 const withFile=renderProject({...answer,attachmentWarning:'部分内容未读取',attachments:[{id:'file',originalName:'已返回的文件.pdf'}]});
 assert.match(withFile,/已返回的文件.pdf.*部分内容未读取/);
 assert.equal(withFile.match(/原始超时记录/g)?.length,1);
 assert.match(renderProject({...answer,content:'付费模型返回的部分内容'}),/付费模型返回的部分内容/);
});

test('live state and stop remain available without a workflow, and terminal status needs actual delivery',()=>{
 const onStop=async()=>{};
 const waiting=render({onStop});
 assert.match(waiting,/正在思考/);
 assert.match(waiting,/停止本次处理/);
 assert.doesNotMatch(waiting,/<details|使用的工具/);
 assert.match(render({phase:'正在查找资料'}),/正在查找资料/);
 assert.match(render({state:'completed'}),/结果待核对/);
 assert.doesNotMatch(render({state:'failed',delivered:true,onStop}),/已完成|停止本次处理/);
 assert.match(render({state:'cancelled',onStop}),/已停止/);
 assert.equal(render({state:'completed',delivered:true}),'','plain replies have no redundant completed banner');
 const blocked=render({state:'needs_input',actions:createElement('button',{},'补充资料')});
 assert.match(blocked,/等你补充/);
 assert.match(blocked,/补充资料/);
});

test('workflow is closed by default, shows safe recovery details and leaves all actions outside the disclosure',()=>{
 const step={id:'1',title:'查找资料',state:'waiting' as const,recovery:{state:'scheduled' as const,attempt:2,nextRetryAt:'2026-12-30T00:00:00Z'},args:'private-argument',tool:'private-tool'};
 const html=render({
  workflow:{version:1,phase:'private-phase',steps:[step],next:'整理正文'},
  tools:['Notion','Notion'],progress:{completed:['duplicate'],pending:[]},
  result:'初步结果',actions:'补充资料',execution:'选择文件夹',onStop:async()=>{},
 });
 assert.match(html,/<summary>.*正在自动恢复：查找资料.*Notion.*<\/summary>/);
 assert.match(html,/第 2 次重试/);
 assert.match(html,/下一步：整理正文/);
 assert.match(html,/<\/details>.*停止本次处理.*初步结果.*补充资料.*选择文件夹/);
 assert.doesNotMatch(html,/<details[^>]* open|private-|duplicate|Notion、Notion/);
 const done=render({state:'completed',delivered:true,tools:['Codex'],workflow:{version:1,phase:'private',steps:[{...step,state:'completed'}]}});
 assert.match(done,/<summary>.*已完成 1 步.*Codex.*<\/summary>/);
 assert.doesNotMatch(done,/重试|private/);
});

test('a legacy progress list keeps unfinished steps visible even after a completion signal',()=>{
 const html=render({state:'completed',delivered:true,progress:{completed:['查阅资料'],pending:['撰写文案']}});
 assert.match(html,/结果待核对/);
 assert.match(html,/查阅资料.*已完成.*撰写文案.*待处理/);
 assert.doesNotMatch(html,/使用的工具/);
});

test('parallel work stays with its original request even if an identical question follows',()=>{
 const html=chat([question,{...question,id:'q2'}],[{...base,title:'资料摘录',result:'第一轮资料'},{...base,id:'job2',title:'邮件正文',actions:'补充日期'}]);
 assert.match(html,/先看资料，再写一封邮件.*资料摘录.*第一轮资料.*邮件正文.*补充日期.*先看资料，再写一封邮件/);
});

test('only the matching linked report branch is replaced, with a fallback for unloaded requests',()=>{
 const handoff:Message={id:'ack',role:'assistant',text:'已分派。',taskId:'doc'};
 const report:Message={id:'report_work',role:'assistant',text:'资料：已完成。旧结果。\n[查看这件事](/?task=doc)',taskIds:['doc']};
 const turn={...base,state:'completed',delivered:true,result:'完整结果',handoffMessageId:handoff.id,reportMessageId:report.id};
 const single=chat([question,handoff,report],[turn]);
 assert.match(single,/完整结果/);
 assert.doesNotMatch(single,/已分派/);
 assert.match(chat([question,{...handoff,id:'explain',text:'我先看资料。'}],[turn]),/我先看资料。/);
 assert.match(chat([question,{...handoff,attachmentWarning:'有附件未读取'}],[turn]),/有附件未读取/);
 assert.doesNotMatch(single,/打开对话|旧结果|coordinator-system-report/);
 const missing=chat([handoff,report],[turn]);
 assert.match(missing,/打开对话：资料/);
 assert.doesNotMatch(missing,/完整结果/);
 const mixed=chat([question,handoff,{...report,taskIds:['doc','letter'],text:report.text+'\n\n邮件：需要你确认。缺少日期。\n[查看这件事](/?task=letter)'}],[turn]);
 assert.match(mixed,/完整结果.*打开对话：邮件/);
 assert.doesNotMatch(mixed,/打开对话：资料/);
 assert.match(chat([question,{...report,id:'report_earlier'}],[turn]),/打开对话：资料/);
});

test('a confirmed automatic retry can be inspected without a workflow but stops with the run',()=>{
 const retryProgress={attempt:1,maxRetries:2,nextRetryAt:'2026-12-31T00:00:01Z'};
 assert.match(render({retryProgress}),/正在自动恢复.*重试 · 1\/2/);
 assert.doesNotMatch(render({retryProgress,state:'cancelled'}),/自动重试|自动恢复/);
});

test('only a current, fully projected report can suppress its exact attachment and image set',()=>{
 const file={id:'file-A',originalName:'已交付.pdf'};
 const report:Message={id:'report_1',role:'assistant',text:'资料：已完成。文档已返回。\n[查看这件事](/?task=doc)',taskIds:['doc'],files:[file],imageUrl:'/api/attachments/img1/content'};
 const turn={...base,state:'completed',delivered:true,result:'原位结果',reportMessageId:report.id,deliveredFileIds:['file-A'],deliveredImageUrl:report.imageUrl};
 const once=chat([question,report],[turn]);
 assert.match(once,/原位结果/);
 assert.doesNotMatch(once,/coordinator-system-report|已交付.pdf|下载图片/);
 for(const patch of [{inputMessageId:'other'},{delivered:false},{deliveredFileIds:[]},{deliveredImageUrl:'/api/attachments/img2/content'},{reportMessageId:'report_other',previousReportMessageIds:[report.id]}]){
  assert.match(chat([question,report],[{...turn,...patch}]),/已交付.pdf/);
 }
 for(const extra of [{files:[file,{...file,id:'file-B'}]},{attachmentWarning:'不完整'},{sources:[{title:'出处',url:'',snippet:'资料'}]},{taskIds:['doc','extra']},{text:report.text+' · [打开 Notion](https://www.notion.so/example)'}]){
  assert.match(chat([question,{...report,...extra}],[turn]),/coordinator-system-report/);
 }
 const old={...report,files:undefined,imageUrl:undefined};
 assert.doesNotMatch(chat([question,old],[{...turn,reportMessageId:'report_other',previousReportMessageIds:[old.id]}]),/coordinator-system-report/);
});

test('combined reports cannot borrow a matching file from a different branch or receipt',()=>{
 const report:Message={id:'report_both',role:'assistant',text:'资料：已完成。文件。\n[查看这件事](/?task=doc)\n\n邮件：已完成。正文。\n[查看这件事](/?task=letter)',taskIds:['doc','letter'],files:[{id:'file',originalName:'原件.pdf'}]};
 const doc={...base,state:'completed',delivered:true,reportMessageId:report.id,result:'资料'};
 const letter={...doc,id:'job2',taskId:'letter',deliveredFileIds:['file'],result:'邮件'};
 assert.doesNotMatch(chat([question,report],[doc,letter]),/coordinator-system-report/);
 for(const group of [[letter],[doc,{...letter,reportMessageId:'report_other'}],[doc,{...letter,taskId:'unexpected'}],[doc,letter,{...letter,id:'job3'}]]){
   assert.match(chat([question,report],group),/coordinator-system-report.*原件\.pdf/s);
 }
});
