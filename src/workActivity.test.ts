import assert from 'node:assert/strict';
import {test} from 'node:test';
import {buildDirectory} from './projectDirectory';
import {freshReceipts,runningEntry,updateActivityRun,workActivity} from './fluid/workActivity';

const scope={workspaceId:'this-workspace',userId:'owner'};
const createdAt='2027-01-01T09:00:00Z',updatedAt='2027-01-01T09:00:03Z';
const task={...scope,id:'t',conversationId:'guide',startedAt:createdAt,createdAt,updatedAt,sourceMessageId:'input',status:'running'};
const done={...task,status:'completed',finalResponse:'已制作导览牌。'};
const notice={taskId:'t',id:'t:'+updatedAt,conversationId:'guide',outcome:'completed'};
const transfer={id:'guide',running:true,queued:0,updatedAt:createdAt};
const project={id:'market',createdAt,name:'市集'};
const chat={id:'guide',title:'导览牌',createdAt,updatedAt,folderId:project.id,modelId:'m',messages:[],archived:false,projectChat:true};
const index=buildDirectory({projects:[project],conversations:[chat,{...chat,id:'other',title:'第二段'},
  {...chat,id:'archived',archived:true},{...chat,id:'orphan',folderId:'deleted'},{...chat,id:'main',coordinatorMain:true}]});
type Input=Parameters<typeof workActivity>[0];
const rows=(change:Partial<Input>)=>workActivity({scope,index,visible:'',tasks:[task],notices:[],...change});
const label=(t:Partial<Input['tasks'][number]>)=>rows({tasks:[{...task,...t}]})[0]?.label;
const receipt={id:'r',taskId:'guide',state:'completed',updatedAt};

test('one moving entry for actual work, including when another conversation needs attention',()=>{
  const closed={activityOpen:false,localOpen:false};
  const mix=rows({tasks:[task,{...task,id:'b',conversationId:'other',requiresExecutionCheck:true}]});
  assert.equal(runningEntry(mix,task.conversationId,closed),'activity');
  assert.equal(runningEntry(mix,task.conversationId,{...closed,activityOpen:true}),undefined);
  assert.equal(runningEntry(mix,task.conversationId,{...closed,localOpen:true}),undefined);
  const current=rows({visible:task.conversationId});
  assert.equal(runningEntry(current,task.conversationId,closed),'local');
  assert.equal(runningEntry(current,task.conversationId,{...closed,localOpen:true}),undefined);
  const pending=rows({tasks:[],transfers:[transfer]});
  assert.equal(runningEntry(pending,undefined,closed),'activity');
  for(const change of [{status:'queued'},{startedAt:undefined},{requiresExecutionCheck:true},
    {resultDeliveryPending:true},{status:'selecting_target'},done]){
    assert.equal(runningEntry(rows({tasks:[{...task,...change}],notices:[notice]}),undefined,closed),undefined);
  }
  assert.equal(runningEntry(rows({unavailable:true}),undefined,closed),undefined);
  assert.equal(runningEntry(rows({tasks:[],transfers:[{...transfer,reconciling:true}]}),undefined,closed),undefined);
});

test('one activity per conversation, including with overlapping transfers and older runs',()=>{
  const results=rows({tasks:[task,{...done,id:'earlier',updatedAt:createdAt}],notices:[notice],transfers:[transfer,transfer],receipts:[receipt]});
  assert.equal(results.length,1);
  assert.equal(results[0].group,'working');
  assert.equal(results[0].project,'市集');
  assert.equal(results[0].title,'导览牌');
  assert.equal(rows({visible:'guide',transfers:[transfer],receipts:[receipt]}).length,0);
  assert.equal(rows({tasks:[done],transfers:[transfer]}).length,0);
  assert.equal(rows({tasks:[done],receipts:[{...receipt,sourceId:done.id,updatedAt:updatedAt+'1'}]}).length,0);
});
test('never pull in other owners or missing, archived or unaddressable links',()=>{
  for(const change of [{workspaceId:'x'},{userId:'y'},{conversationId:'archived'},{conversationId:'orphan'},
    {conversationId:'gone'},{conversationId:'main'}]){
    assert.deepEqual(rows({tasks:[{...task,...change}]}),[]);
    assert.deepEqual(rows({tasks:[{...done,...change}],notices:[notice]}),[]);
  }
});
test('waiting, requests for input and file writes have distinct meanings',()=>{
  assert.equal(label({status:'queued'}),'等待电脑开始');
  assert.equal(label({status:'selecting_target'}),'正在检查文件夹');
  assert.match(label({status:'selecting_target',activity:[{taskId:'t',kind:'status',createdAt,text:'请在电脑上选择工作文件夹'}]}),/请在电脑上选择/);
  assert.match(label({status:'completed',resultDeliveryPending:true}),/等电脑/);
  assert.match(label({requiresExecutionCheck:true}),/核对/);
  assert.equal(rows({tasks:[done],waiting:{id:'t',round:0}})[0].group,'action');
  assert.equal(rows({tasks:[done],waiting:{id:'t',round:1}}).length,0);
  assert.equal(rows({unavailable:true})[0].group,'action');
  assert.doesNotMatch(label({activity:[{taskId:'t',kind:'file_change',text:'请求写入：PRIVATE',createdAt}]}),/PRIVATE|已保存|有改动/);
});
test('only unseen terminal events from the latest live round turn into results',()=>{
  assert.equal(rows({tasks:[done]}).length,0);
  assert.equal(rows({tasks:[done],notices:[notice]})[0].group,'done');
  assert.equal(rows({tasks:[done],notices:[{...notice,read:true}]}).length,0);
  assert.equal(rows({tasks:[done],notices:[{...notice,id:'older'}]}).length,0);
  assert.equal(rows({tasks:[{...done,finalResponse:''}],notices:[notice]})[0].group,'action');
  assert.equal(rows({tasks:[{...task,status:'failed'}],notices:[{...notice,outcome:'failed'}]})[0].group,'action');
});
test('server results do not refill activity with history on sign-in, view, manual dismissal or the next poll',()=>{
  const first=freshReceipts(undefined,[receipt],new Set(),'');
  assert.equal(first.size,0);
  const extra={...receipt,id:'r2',taskId:'other',state:'needs_input'};
  const next=freshReceipts([receipt],[receipt,extra],first,'');
  assert.deepEqual([...next],['r2']);
  assert.equal(freshReceipts([receipt,extra],[receipt,extra],next,'other').size,0);
  assert.equal(freshReceipts([receipt,extra],[receipt,extra],new Set(),'').size,0);
  assert.equal(rows({tasks:[],receipts:[extra]})[0].group,'action');
  assert.equal(rows({tasks:[],receipts:[{...extra,read:true}]}).length,0);
});
test('skills use their operation id, never replaying a historical result',()=>{
  const f={name:'复核',operationId:'guide',status:'pending'},result={...f,status:'completed'};
  assert.deepEqual(updateActivityRun([],result),[]);
  assert.deepEqual(updateActivityRun([f],result,'guide'),[]);
  assert.deepEqual(updateActivityRun([result],f),[result]);
  const combined=rows({features:[f,f]});
  assert.equal(combined.length,2);
  assert.deepEqual(combined.map(row=>row.source),['chat','skill']);
  assert.equal(rows({features:[f],openFeature:'guide'}).length,1);
});
