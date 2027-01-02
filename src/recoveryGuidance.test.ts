import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {recoveryGuidance} from './recoveryGuidance';
import {CheckTimeoutResult,TaskRecoveryGuidance} from './TaskRecoveryGuidance';
import type {TaskWorkflowView} from './taskWorkflowView';
import {taskRecovery} from './taskRecovery';

const workflow:TaskWorkflowView={version:1,phase:'failed',steps:[
 {id:'draft',title:'写好文章',state:'completed',resultAvailable:true},
 {id:'save',title:'保存并核对',state:'failed'},
]};
test('a confirmed timeout names the step once, offers read-back and exposes only a safe copyable reference',()=>{
 const recovery={kind:'support' as const,message:'请联系 ONE 检查模型连接。',requestId:'work_123',modelTimeout:true as const};
 const html=renderToStaticMarkup(createElement(TaskRecoveryGuidance,{workflow,recovery,compact:true}));
 assert.match(html,/已完成.*写好文章.*停在.*保存并核对/);
 assert.match(html,/回复超时.*没有收到完整回复.*核对已有结果.*work_123.*复制编号/);
 assert.doesNotMatch(html,/检查模型连接|内部问题|自动恢复|未扣|消耗电力|重新生成|下一步/);
 let reads=0;
 const check=renderToStaticMarkup(createElement(CheckTimeoutResult,{onCheck:async()=>{reads++;},disabled:false}));
 assert.match(check,/type="button".*核对已有结果/);
 assert.equal(reads,0);
 const unsafe=renderToStaticMarkup(createElement(TaskRecoveryGuidance,{recovery:{...recovery,requestId:'https://secret.invalid'}}));
 assert.doesNotMatch(unsafe,/secret|复制编号/);
});

test('only the approved attachment retry explains use of the original file and possible new charges',()=>{
 const recovery={kind:'retry' as const,attachment:true as const,modelTimeout:true as const,sourceJobId:'job',requestId:'work_123',message:'未收到完整回复。原附件已保留，无需重新上传。'};
 const html=renderToStaticMarkup(createElement(TaskRecoveryGuidance,{recovery}));
 assert.match(html,/原附件.*无需重新上传.*重新生成可能消耗电力.*work_123/);
 assert.doesNotMatch(html,/自动恢复|没有扣|未扣|检查模型连接/);
 assert.match(recoveryGuidance({recovery:{...recovery,message:'上次未扣电力。'}}).reason,/上次未扣电力。重新生成可能消耗电力/);
 assert.doesNotMatch(recoveryGuidance({recovery:{...recovery,kind:'support'}}).reason,/原附件|消耗电力/);
});
test('a confirmed write is completed while its remaining stage is named body verification',()=>{
 const recovery={kind:'review_notion' as const,message:'已存入 Notion，但正文核对仍有差异。',writeAcknowledged:true};
 const guide=recoveryGuidance({workflow,recovery});
 assert.deepEqual(guide.completed,['写好文章','保存到 Notion']);assert.equal(guide.step,'核对 Notion 正文');
 assert.equal(guide.statusLabel,'正文待核对');assert.equal(guide.automatic,false);
 const original=recoveryGuidance({workflow,recovery:{...recovery,writeAcknowledged:undefined}});
 assert.deepEqual(original.completed,['写好文章']);assert.equal(original.step,'保存并核对');
});
test('one recovery explanation preserves completed stages and names the actual blocked stage and human action',()=>{
 const guide=recoveryGuidance({workflow,recovery:{kind:'connection',message:'连接在保存前中断，保存尚未发出。'}});
 assert.deepEqual(guide.completed,['写好文章']);assert.equal(guide.step,'保存并核对');
 assert.equal(guide.automatic,false);assert.equal(guide.actionLabel,'继续这件事');assert.match(guide.next,/重新检查.*断点/);
 assert.doesNotMatch(guide.next,/重新生成文章|确认.*预算/);
});
test('automatic recovery says no action, while an old scheduled step cannot override a terminal support decision',()=>{
 const recovering:TaskWorkflowView={...workflow,phase:'waiting',steps:[workflow.steps[0],{id:'save',title:'核对原页',state:'waiting',waitingFor:'result',recovery:{state:'scheduled',attempt:2}}]};
 const active=recoveryGuidance({workflow:recovering,recovery:{kind:'reconciling',message:'正在读取同一原页。'}});
 assert.equal(active.automatic,true);assert.equal(active.actionLabel,undefined);assert.match(active.next,/不用你操作/);
 const stopped=recoveryGuidance({workflow:recovering,recovery:{kind:'support',message:'内部格式修正已耗尽。'}});
 assert.equal(stopped.automatic,false);assert.equal(stopped.actionLabel,undefined);assert.match(stopped.next,/已停止.*支持人员.*不用操作/);
});
test('unknown file effects remain protected with a clear stopped state instead of an executable generic retry',()=>{
 const recovery=taskRecovery([{id:'original',state:'failed',steps:[{effect:'artifact',state:'failed',operation:{execution:'unknown'}}]}]);
 assert.equal(recovery.kind,'support');assert.equal(recovery.sourceJobId,undefined);assert.match(recovery.message,/已暂停.*不会自动重新制作/);
});
test('real recovery component shows facts and safe internal issue ID without inventing completed output',()=>{
 const html=renderToStaticMarkup(createElement(TaskRecoveryGuidance,{workflow,recovery:{kind:'support',message:'这一步内部参数未通过。',requestId:'coord_public123'}}));
 assert.match(html,/已完成.*写好文章/);assert.match(html,/停在.*保存并核对/);assert.match(html,/支持人员.*不用操作/);assert.match(html,/coord_public123/);
 const empty=renderToStaticMarkup(createElement(TaskRecoveryGuidance,{recovery:{kind:'input',message:'请上传要填写的 XLSX 模板。',requestId:'https://secret.invalid/token'}}));
 assert.doesNotMatch(empty,/已完成|secret.invalid/);assert.match(empty,/补充.*资料/);
});

test('a question timeout offers an explicit new answer and explains the new usage',()=>{
 const recovery={kind:'retry' as const,question:true as const,message:'未收到答案。这次没有扣电力。',requestId:'work_12345'};
 const markup=renderToStaticMarkup(createElement(TaskRecoveryGuidance,{recovery}));
 assert.match(markup,/重新回答这个问题/);assert.match(markup,/按正常用量计费/);assert.match(markup,/work_12345/);
 assert.doesNotMatch(markup,/正在自动恢复|需要 ONE 支持人员|内部问题/);
});

test('a confirmed Word timeout offers direct conversion of the previous reply, with no power charge',()=>{
 const recovery={kind:'retry' as const,word:true as const,message:'文字生成超时，Word 尚未导出。',requestId:'work_12345'};
 const markup=renderToStaticMarkup(createElement(TaskRecoveryGuidance,{recovery}));
 assert.match(markup,/用上一条回复导出 Word/);assert.match(markup,/不消耗电力/);
 assert.doesNotMatch(markup,/重新回答|正在自动恢复|内部问题/);
});
