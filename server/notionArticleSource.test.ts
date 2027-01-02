import assert from 'node:assert/strict';
import test from 'node:test';
import type {Database,ExecutionTask} from './types.js';
import {existingNotionArticle} from './notionArticleSource.js';
import {saveExecutionInput,saveExecutionFollowUp,saveExecutionReceipt} from './executionService.js';
import {acceptTerminalReceipt,recordExecutionAttempt,terminalReceiptHash,type TerminalReceipt} from './executionTerminalReceipt.js';

const owner={userId:'user',workspaceId:'space'},device={...owner,deviceId:'key',installationId:'a'.repeat(32)};
const chat='chat',targetName='/Users/private/work',stamp='2027-01-02T00:00:00Z';
function fixture(){
  const db={users:[{id:owner.userId,enabled:true}],workspaces:[{id:owner.workspaceId,status:'active'}],
    workspaceMembers:[{...owner,role:'owner',status:'active'}],oneKeyDevices:[{...owner,id:device.deviceId,status:'active'}],
    conversations:[{...owner,id:chat,projectChat:true,folderId:'project',archived:false,messages:[
      {id:'old',role:'assistant',content:'旧版普通答复',createdAt:stamp}]}],
    conversationFolders:[{...owner,id:'project'}],messages:[],executionTasks:[],executionEvents:[],auditLogs:[],
    chatOperations:[{...owner,id:'old-op',conversationId:chat,assistantMessageId:'old',status:'completed'}]} as unknown as Database;
  function submit(){
    const round=db.executionTasks.length?(db.executionTasks[0].reportRound??0)+1:0;
    const operationId='project_operation_'+round;
    const task:ExecutionTask=db.executionTasks[0]??{...device,id:'task',projectId:'project',conversationId:chat,provider:'codex',targetName,
      status:'queued',createdAt:stamp,updatedAt:stamp,dispatchOperationId:operationId,instruction:'写一篇短文',
      sourceMessageId:saveExecutionInput(db,owner.workspaceId,owner.userId,chat,operationId,'写一篇短文',stamp)};
    task.reportRound=round;
    if(!round)db.executionTasks.push(task);
    else{
      task.preparationOperationId=operationId;
      task.terminalReceipt=undefined;task.finalResponse=undefined;task.status='queued';
      saveExecutionFollowUp(db,task,'换一个结尾',stamp);
    }
    db.chatOperations!.push({...owner,id:'op_'+round,operationId,conversationId:chat,projectCodex:{taskId:task.id,round},
      status:'completed',requestId:'req',payloadHash:'hash',createdAt:stamp,updatedAt:stamp});
    recordExecutionAttempt(db,task,'attempt_'+round,stamp);
    db.executionEvents.push({...owner,id:'tool_'+round,taskId:task.id,kind:'message',round,text:'工具返回 secret-tool-log',createdAt:stamp});
    return (answer:string)=>{
      const receipt:TerminalReceipt={...device,type:'execution_terminal_receipt',schemaVersion:1,receiptId:'receipt_'+round,
        receiptHash:'',taskId:task.id,attemptId:task.deliveryAttempt!.id,round,outcome:'completed',finalResponse:answer,
        targetName,providerThreadId:'thread'};
      receipt.receiptHash=terminalReceiptHash(receipt);
      assert.equal(acceptTerminalReceipt(db,device,receipt,stamp)?.disposition,'accepted');
    };
  }
  return {db,submit};
}

test('an exact project article follows the latest accepted turn, never the previous draft or the receipt envelope',()=>{
  const {db,submit}=fixture();
  assert.equal(existingNotionArticle(db,owner,chat)?.content,'旧版普通答复');
  const finish=submit();
  assert.throws(()=>existingNotionArticle(db,owner,chat),/尚未保存/);
  finish('第一篇完整原稿。');
  const first=existingNotionArticle(db,owner,chat)!;
  assert.equal(first.content,'第一篇完整原稿。');
  const next=submit();
  assert.throws(()=>existingNotionArticle(db,owner,chat),/尚未保存/);
  const body='# 新稿\n\n[引用](https://example.com/article)\n\n'+'完整内容。'.repeat(1100)+'结尾 🐈';
  next(body);
  assert.match(db.messages.at(-1)!.content,/secret-tool-log/);
  const result=existingNotionArticle(db,owner,chat)!;
  assert.equal(result.content,body);
  assert.equal(result.source.messageId,'execution_receipt_task_1');
  assert.equal(result.source.operationId,'op_1');
  assert.doesNotMatch(JSON.stringify(result),/secret-tool-log|private|工作位置|本机执行回执|旧版|第一篇/);
  assert.deepEqual(existingNotionArticle(structuredClone(db),owner,chat,result.source),result);
  assert.deepEqual(existingNotionArticle(db,owner,chat,undefined,result.source.messageId),result);
  assert.throws(()=>existingNotionArticle(db,owner,chat,first.source),/尚未保存/);
  assert.throws(()=>existingNotionArticle(db,owner,chat,undefined,'old'),/尚未保存/);
  assert.throws(()=>existingNotionArticle(db,owner,chat,undefined,first.source.messageId),/尚未保存/);
});

test('an accepted recovered answer stays bound when the Notion worker inserts a new operation',()=>{
  const {db,submit}=fixture(),finish=submit(),task=db.executionTasks[0];
  task.status='failed';task.lastError='电脑断开';
  task.transportInterruption={attemptId:task.deliveryAttempt!.id,round:0,reason:'socket_close',at:stamp};
  saveExecutionReceipt(db,task);
  assert.throws(()=>existingNotionArticle(db,owner,chat),/尚未保存/);
  finish('连接恢复后补回的唯一正文');
  const article=existingNotionArticle(db,owner,chat)!;
  assert.match(article.source.messageId,/^execution_receipt_task_0_recovery_/);
  assert.equal(article.content,'连接恢复后补回的唯一正文');
  db.chatOperations!.push({...owner,id:'save-notion',operationId:'save_original_article',requestId:'req',
    payloadHash:'hash',status:'pending',conversationId:chat,createdAt:stamp,updatedAt:stamp});
  assert.deepEqual(existingNotionArticle(db,owner,chat,article.source),article);
});

test('project articles fail closed on a moved, unverified or ambiguous result, including rechecks',()=>{
  const {db,submit}=fixture();submit()('今天的短文。');
  const original=existingNotionArticle(db,owner,chat)!;
  for(const change of [{workspaceId:'foreign'},{userId:'other'}])
    assert.throws(()=>existingNotionArticle(db,{...owner,...change},chat,original.source),/尚未保存/);
  const changes:Array<(d:Database)=>unknown>=[
    d=>d.chatOperations!.pop(),d=>d.chatOperations!.at(-1)!.userId='other',
    d=>d.chatOperations!.push({...d.chatOperations!.at(-1)!}),d=>d.messages.at(-1)!.finishReason='length',
    d=>d.messages.at(-2)!.workspaceId='other',
    d=>d.messages.at(-1)!.workspaceId='other',d=>d.messages.at(-1)!.conversationId='wrong',
    d=>d.messages.push({...d.messages.at(-1)!}),d=>d.messages.at(-1)!.localDelivery=undefined,
    d=>d.messages.at(-1)!.localDelivery!.answerStart++,d=>d.messages.at(-1)!.localDelivery!.inputMessageId='wrong',
    d=>d.conversations[0].folderId='other',d=>d.conversations[0].messages.at(-1)!.content+='changed',
    d=>d.executionTasks[0].userId='other',d=>d.executionTasks[0].status='failed',
    d=>d.executionTasks[0].terminalReceipt!.disposition='supplemental',d=>d.executionTasks[0].terminalReceipt=undefined,
    d=>d.executionTasks[0].executionSafetyHold='command_unconfirmed',d=>d.executionTasks[0].deliveryAttempt!.round++,
    d=>d.executionTasks[0].finalResponse='替换文本',d=>d.oneKeyDevices[0].status='revoked',
  ];
  for(const change of changes){
    const changed=structuredClone(db);change(changed);
    assert.throws(()=>existingNotionArticle(changed,owner,chat),/尚未保存/,String(change));
    assert.throws(()=>existingNotionArticle(changed,owner,chat,original.source),/尚未保存/,String(change));
  }
});

test('an exact Notion save never publishes a private path or an explicit failure embedded in an answer',()=>{
  for(const text of ['/Users/user/file.md','[本地](file:///tmp/file.md)','文稿在 C:\\Users\\name\\doc.md','%2FVolumes%2FWork%2Fdoc.md',
      '报告 ~/Desktop/report.md','这是本轮工具回传','尚未完成原稿。']){
    const {db,submit}=fixture();submit()(text);
    assert.throws(()=>existingNotionArticle(db,owner,chat),/尚未保存/,text);
  }
});
