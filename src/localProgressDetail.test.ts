import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {createElement,type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {localWorkView} from './fluid/localWork';
const css=registerHooks({load(url,context,next){
  return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,context);
}});
const {LocalProgressDetail}=await import('./LocalProgressDetail');
css.deregister();

type Props=ComponentProps<typeof LocalProgressDetail>;
type Task=Props['task'];
const task:Task={id:'job',workspaceId:'space',userId:'owner',conversationId:'chat',sourceMessageId:'m1',
  status:'running',createdAt:'2026-12-31T11:59:56Z',startedAt:'2026-12-31T12:00:00Z',updatedAt:'2026-12-31T12:01:00Z'};
const event=(kind:string,text:string,round=0)=>({kind,text,taskId:task.id,round,createdAt:'2026-12-31T12:00:03Z'});
const render=(task:Task,props:Partial<Props>={})=>renderToStaticMarkup(createElement(LocalProgressDetail,{
  task,progress:localWorkView(task),onStop(){assert.fail('stop must be explicit')},...props
}));
const tools=[event('status','开始执行 · 工作位置：/PRIVATE/project'),event('status','Codex 会话已建立'),
  event('command','正在运行：PRIVATE_COMMAND'),event('command','工具返回：\nPRIVATE_OUTPUT')];

test('a local progress bubble only displays observed steps, with fixed labels and no command, path, model or error body',()=>{
  const empty=render(task);
  assert.match(empty,/正在处理你的要求/);
  assert.doesNotMatch(empty,/<ol|已连接|正在使用工具/);
  const first=render({...task,activity:tools.slice(0,3)},{label:'市集 · 摊主清单',onOpen(){},onFolder(){}});
  assert.match(first,/市集 · 摊主清单.*已连接项目文件夹.*已连接 Codex.*正在使用工具.*回到对话.*停止工作/);
  assert.doesNotMatch(first,/PRIVATE|已收到工具回复|>项目文件夹</);
  const current=render({...task,activity:[...tools,tools[3],event('file_change','执行器报告文件变更：\nPRIVATE_PATH')]},{onFolder(){}});
  assert.equal((current.match(/<li>/g)??[]).length,2);
  assert.equal((current.match(/已收到工具回复/g)??[]).length,1);
  assert.match(current,/正在处理文件.*项目文件夹.*停止工作/);
  assert.doesNotMatch(current,/PRIVATE|文件有了改动|已修改|已保存/);
  const raw=render({...task,activity:[{...event('user_message','PRIVATE_INPUT'),createdAt:task.createdAt},event('status','PRIVATE_DETAIL'),event('message','PRIVATE_MSG'),event('error','PRIVATE_ERROR')]});
  assert.match(raw,/遇到问题/);
  assert.doesNotMatch(raw,/PRIVATE/);
});

test('events outside this account, conversation work item, round or observed clock interval never supply a step',()=>{
  const read=event('status','正在读取：PRIVATE_PATH',1);
  const wrong=[{...read,workspaceId:'foreign'},{...read,userId:'other'},{...read,taskId:'other'},
    {...read,createdAt:task.createdAt},{...read,createdAt:'unknown'},{...read,createdAt:'2027-01-01T00:00:00Z'},
    {...read,round:0},{...read,round:undefined}];
  const resumed={...task,reportRound:1,roundInputMessageId:'execution_followup_job_1',activity:[...tools,...wrong]};
  assert.doesNotMatch(render(resumed),/PRIVATE|已连接|正在读取|<ol/);
  assert.match(render({...resumed,activity:[read]}),/正在读取文件/);
  assert.equal(render(resumed,{progress:localWorkView(task)}),'');
  assert.equal(render({...task,blocksCurrentDevice:false}),'');
  assert.doesNotMatch(render({...task,activity:tools,startedAt:undefined}),/已连接|已收到/);
});

test('pending file requests and reported failures never render as successful edits',()=>{
  const attempt=event('file_change','请求修改：PRIVATE_PATH');
  const request=render({...task,activity:[attempt]});
  assert.match(request,/正在请求修改文件/);
  assert.doesNotMatch(request,/PRIVATE|文件有了改动|已修改|已保存|<ol/);
  const failed=render({...task,activity:[attempt,event('status','工具返回 · replace_in_file\n错误：PRIVATE')]});
  assert.match(failed,/遇到问题/);
  assert.doesNotMatch(failed,/PRIVATE|已收到工具回复|已修改|已保存|<ol/);
});

test('live, stopping, uncertain and finished states expose only relevant actions',()=>{
  const live={...task,activity:tools};
  assert.match(render(live),/停止工作/);
  assert.doesNotMatch(render(live,{onStop:undefined}),/停止工作/);
  for(const [props,word] of [[{requiresExecutionCheck:true},'别重复发送'],[{resultDeliveryPending:true},'等电脑'],
    [{status:'failed'},'没做完'],[{status:'cancelled'},'已停止'],[{status:'completed'},'需要核对'],
    [{status:'completed',finalResponse:'整理了表格。'},'查看结果']] as const){
    const html=render({...live,...props},{onOpen(){}});
    assert.ok(html.includes(word));
    assert.match(html,/回到对话/);
    assert.doesNotMatch(html,/停止工作|<ol|已收到工具回复/);
  }
  const stopping=render(live,{stopping:true});
  assert.match(stopping,/已请求停止/);
  assert.doesNotMatch(stopping,/停止工作|<ol/);
});
