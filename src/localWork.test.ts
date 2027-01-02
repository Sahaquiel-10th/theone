import assert from 'node:assert/strict';
import test from 'node:test';
import {localWorkOwner,localWorkView,projectWorkNotice} from './fluid/localWork';
import {createPanelLifetime,type FluidPanelInputs} from './fluid/panelLifetime';

const scope={workspaceId:'space',userId:'user'};
const task={...scope,id:'work',conversationId:'chat',sourceMessageId:'first',status:'running',
  createdAt:'2027-01-01T13:00:00Z',startedAt:'2027-01-01T13:00:01Z',updatedAt:'2027-01-01T13:00:04Z'};
const next={...task,reportRound:1,roundInputMessageId:'execution_followup_work_1'};
const done={...task,status:'completed',finalResponse:'已经整理好表格。'};
const event={taskId:task.id,round:1,kind:'user_message',createdAt:'2027-01-01T13:00:02Z'};

test('local progress is owned by this user, workspace, device and observed conversation',()=>{
  for(const other of [{...task,userId:'other'},{...task,workspaceId:'other'},{...task,blocksCurrentDevice:false}]){
    assert.equal(localWorkOwner([other],scope,task.id),undefined);
  }
  assert.equal(localWorkOwner([done],scope,''),undefined);
  assert.equal(localWorkOwner([done],scope,task.id),done);
  assert.equal(localWorkOwner([done],scope,'',{id:task.id,round:1}),undefined);
  assert.equal(localWorkOwner([done],scope,'',{id:task.id,round:0}),done);
  const blocker={...task,status:'failed',requiresExecutionCheck:true,blocksCurrentDevice:true};
  assert.equal(localWorkOwner([blocker],scope,''),blocker);
  const second={...task,id:'work2',conversationId:'chat2'};
  assert.equal(localWorkOwner([task,second],scope,second.id)?.conversationId,'chat2');
});

test('queue and saved-folder validation stay quiet; an actual folder request gives directions',()=>{
  assert.equal(localWorkView({...task,status:'queued'}).reveal,false);
  const selecting={...task,status:'selecting_target'};
  const choice={...event,round:0,kind:'status',text:'请在电脑上选择工作文件夹'};
  assert.equal(localWorkView({...selecting,activity:[{...choice,text:'正在确认已选择的工作目录'}]}).reveal,false);
  assert.equal(localWorkView({...selecting,activity:[{...choice,round:1}]}).reveal,false);
  const view=localWorkView({...selecting,activity:[choice]});
  assert.equal(view.reveal,true);
  assert.match(view.text,/弹出.*文件夹/);
});

test('only confirmed starts and file events in this round produce progress',()=>{
  assert.equal(localWorkView(task).reveal,true);
  assert.notEqual(localWorkView(task).key,localWorkView(next).key);
  for(const suspect of [{...task,startedAt:undefined},{...task,startedAt:'?'},
    {...task,startedAt:'2027-01-02T00:00:00Z'},{...next,roundInputMessageId:'execution_followup_work_0'},
    {...next,activity:[event]}])assert.equal(localWorkView(suspect).reveal,false);
  assert.equal(localWorkView({...next,startedAt:event.createdAt,activity:[event]}).reveal,true);
  const change={...event,kind:'file_change'};
  assert.doesNotMatch(localWorkView({...task,activity:[change]}).text,/正在处理文件/);
  assert.doesNotMatch(localWorkView({...next,activity:[{...change,taskId:'other'}]}).text,/正在处理文件/);
  assert.match(localWorkView({...next,activity:[change]}).text,/正在处理文件/);
});

test('settled, pending, incomplete and failed turns never claim the wrong outcome',()=>{
  assert.equal(localWorkView(done).reveal,false);
  assert.equal(localWorkView(done).active,false);
  assert.match(localWorkView(done).text,/查看结果/);
  assert.match(localWorkView({...done,finalResponse:''}).text,/核对/);
  assert.match(localWorkView({...done,status:'failed'}).text,/没做完/);
  assert.match(localWorkView({...done,status:'cancelled'}).text,/已停止/);
  assert.match(localWorkView({...done,status:'cancelled',resultDeliveryPending:true}).text,/等电脑确认/);
  assert.match(localWorkView({...done,requiresExecutionCheck:true}).text,/别重复/);
  assert.match(localWorkView({...done,proposal:{}}).text,/网页还没核对/);
  assert.match(localWorkView(done,{id:done.id,round:0}).text,/补充/);
  assert.doesNotMatch(localWorkView(done,{id:done.id,round:1}).text,/补充/);
});

function fixture(){
  const seen:string[]=[];
  let timer:undefined|(()=>void);
  const panel=createPanelLifetime({schedule:fn=>{timer=fn;return 1},cancel:()=>{timer=undefined},
    onAttention:(kind,signal)=>{if(kind==='local'&&signal)seen.push(signal)}});
  const update=(work:Parameters<typeof localWorkView>[0],extra:Partial<FluidPanelInputs>={})=>{
    const view=localWorkView(work);
    panel.setInputs({enabled:true,activityProtected:false,localProtected:view.active,activitySignal:'',localSignal:'',
      localWorkRound:view.key,localWorkReveal:view.reveal,...extra});
    return panel.snapshot().localOpen;
  };
  return {panel,seen,update,expire:()=>timer?.()};
}

test('desktop shows one start per round, preserves explicit dismissal across navigation and keeps independent runtime notices',()=>{
  const f=fixture();
  assert.equal(f.update({...task,status:'queued'}),false);
  assert.equal(f.update(task),true);
  f.expire();
  assert.equal(f.panel.snapshot().localOpen,true);
  f.panel.toggle('local');
  assert.equal(f.update(task,{enabled:false}),false);
  assert.equal(f.update(task),false);
  assert.equal(f.update(done),false);
  assert.equal(f.seen.length,1);
  assert.equal(f.update(next),true);
  assert.equal(f.update({...done,reportRound:1}),true);
  f.expire();
  assert.equal(f.panel.snapshot().localOpen,false);
  assert.equal(f.update(task),false);
  assert.equal(f.update(task,{localSignal:'runtime:update'}),true);
  assert.equal(f.seen.length,3);
});

test('narrow screens and manual closure before start prevent surprise reveals',()=>{
  const f=fixture();
  assert.equal(f.update(task,{compact:true}),false);
  assert.equal(f.update(task),false);
  assert.equal(f.update({...next,status:'queued'}),false);
  f.panel.toggle('local');
  assert.equal(f.panel.snapshot().localOpen,true);
  f.panel.toggle('local');
  assert.equal(f.update(next),false);
  assert.equal(f.seen.length,0);
});

test('other conversation alerts follow the current receipt and never resurrect a read, archived, foreign or uncertain round',()=>{
  const n={taskId:task.id,conversationId:'chat',id:task.id+':'+done.updatedAt,outcome:'completed'};
  const chat={id:'chat',folderId:'project',archived:false};
  const alert=(value:Parameters<typeof projectWorkNotice>[1][number])=>projectWorkNotice(n,[value],scope,'other',chat);
  assert.equal(alert(done),'查看结果');
  assert.equal(alert({...done,finalResponse:''}),'查看并核对结果');
  assert.equal(projectWorkNotice(n,[done],scope,'other',chat,{id:task.id,round:0}),'需要你补充信息');
  for(const change of [{workspaceId:'other'},{userId:'other'},{updatedAt:'later'},{status:'running'},{conversationId:'other'},
    {requiresExecutionCheck:true},{resultDeliveryPending:true}])assert.equal(alert({...done,...change}),undefined);
  assert.equal(projectWorkNotice(n,[done],scope,'chat',chat),undefined);
  assert.equal(projectWorkNotice({...n,read:true},[done],scope,'other',chat),undefined);
  assert.equal(projectWorkNotice(n,[done],scope,'other',{...chat,archived:true}),undefined);
  assert.equal(projectWorkNotice(n,[done],scope,'other',{...chat,folderId:undefined}),undefined);
  for (const [status,label] of [['failed','没做完，查看原因'],['cancelled','已停止，查看进度']]){
    assert.equal(projectWorkNotice({...n,outcome:status},[{...done,status}],scope,'other',chat),label);
  }
});
