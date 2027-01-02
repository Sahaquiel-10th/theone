import assert from 'node:assert/strict';
import test, {type TestContext} from 'node:test';
import {
  createPanelLifetime, FLUID_PANEL_IDLE_MS, FLUID_TASK_RETURN_MS, FLUID_WORK_RETURN_MS,
  type FluidPanelInputs, type FluidPanelKind,
} from './fluid/panelLifetime';

const live = {hasActivity:true,activityLive:true,activityProtected:true,activitySignal:'chat:active'};
const unread = {hasActivity:true,activityLive:false,activityProtected:false,activitySignal:'chat:done'};
const start = {localWorkRound:'task:1',localWorkReveal:true,localWorkFinished:false,localProtected:true};
const finish = {localWorkReveal:false,localWorkFinished:true,localProtected:false};

function fixture(t:TestContext) {
  t.mock.timers.enable({apis:['setTimeout']});
  const events:FluidPanelKind[] = [];
  const panel = createPanelLifetime({onAttention:kind=>events.push(kind)});
  t.after(()=>panel.dispose());
  const inputs:FluidPanelInputs = {
    enabled:true,hasActivity:false,activityLive:false,activityProtected:false,
    activitySignal:'',localSignal:'',localProtected:false,localWorkFinished:false,
  };
  const update = (next:Partial<FluidPanelInputs>) => panel.setInputs(Object.assign(inputs,next));
  return {panel,update,events,tick:(ms:number)=>t.mock.timers.tick(ms)};
}

test('a live list folds once when all work is over, even with an unread result',t=>{
  const {panel,update,events,tick}=fixture(t);
  update(live);
  update({activitySignal:'chat:needs_input'});
  tick(FLUID_PANEL_IDLE_MS*2);
  assert.equal(panel.snapshot().activityOpen,true);
  update(unread);
  tick(FLUID_TASK_RETURN_MS-1);
  update({activitySignal:'another:done'});
  assert.equal(panel.snapshot().activityOpen,true);
  tick(1);
  assert.equal(panel.snapshot().activityOpen,false);
  assert.deepEqual(events,['activity']);
  panel.toggle('activity');
  update(unread);
  tick(FLUID_TASK_RETURN_MS);
  assert.equal(panel.snapshot().activityOpen,true,'an explicit inspection gets normal reading time');
  update({hasActivity:false,activitySignal:''});
  tick(FLUID_TASK_RETURN_MS);
  assert.equal(panel.snapshot().activityOpen,false);
});

test('unread results and list churn never interrupt the user or reverse a manual close',t=>{
  const {panel,update,events}=fixture(t);
  update(unread);
  assert.equal(panel.snapshot().activityOpen,false);
  update(live);
  panel.toggle('activity');
  update({activitySignal:'chat:another'});
  update(unread);
  update({...live,quietActivity:true});
  update({quietActivity:false});
  assert.equal(panel.snapshot().activityOpen,false);
  assert.deepEqual(events,['activity']);
});

test('more work or an important decision prevents the previous result from closing the list',t=>{
  const {panel,update,tick}=fixture(t);
  update(live);
  update(unread);
  tick(100);
  update({...live,activitySignal:'chat:confirm'});
  tick(FLUID_PANEL_IDLE_MS*2);
  assert.equal(panel.snapshot().activityOpen,true);
  update(unread);
  panel.interact('activity');
  tick(FLUID_TASK_RETURN_MS);
  assert.equal(panel.snapshot().activityOpen,true);
});

test('a local start takes priority and changing conversation does not open two panels',t=>{
  const {panel,update,events,tick}=fixture(t);
  update({...live,...start});
  assert.deepEqual(panel.snapshot(),{activityOpen:false,localOpen:true});
  update({hasActivity:false,activityLive:false,activityProtected:false});
  update(live);
  update({...unread,...finish});
  tick(FLUID_WORK_RETURN_MS-1);
  update(finish);
  assert.equal(panel.snapshot().localOpen,true);
  tick(1);
  assert.deepEqual(panel.snapshot(),{activityOpen:false,localOpen:false});
  assert.deepEqual(events,['local']);
  panel.toggle('local');
  update(finish);
  tick(FLUID_WORK_RETURN_MS);
  assert.equal(panel.snapshot().localOpen,true);
});

test('a new round cancels a stale finish and local updates and manual reading are preserved',t=>{
  const {panel,update,tick}=fixture(t);
  update(start);
  update(finish);
  tick(100);
  update({...start,localWorkRound:'task:2'});
  tick(FLUID_WORK_RETURN_MS);
  assert.equal(panel.snapshot().localOpen,true);
  update({...finish,localProtected:true});
  tick(FLUID_PANEL_IDLE_MS*2);
  assert.equal(panel.snapshot().localOpen,true);
  update(finish);
  panel.interact('local');
  tick(FLUID_WORK_RETURN_MS);
  assert.equal(panel.snapshot().localOpen,true);
  update({...start,localWorkRound:'task:3'});
  update({...finish,localSignal:'runtime:install'});
  tick(FLUID_WORK_RETURN_MS);
  assert.equal(panel.snapshot().localOpen,true);
});

test('a hand-opened work panel does not disappear shortly after a result arrives',t=>{
  const {panel,update,tick}=fixture(t);
  update(start);
  panel.toggle('local');
  panel.toggle('local');
  update(finish);
  tick(FLUID_WORK_RETURN_MS);
  assert.equal(panel.snapshot().localOpen,true);
});

test('compact alerts are opt-in and widening the page does not replay them',t=>{
  const {panel,update,events}=fixture(t);
  update({...start,...live,compact:true});
  update({localSignal:'connection:waiting'});
  update({compact:false});
  assert.deepEqual(events,[]);
  update({compact:true});
  panel.toggle('activity');
  assert.equal(panel.snapshot().activityOpen,true);
  update({hasActivity:false,activityLive:false,activityProtected:false});
  assert.equal(panel.snapshot().activityOpen,false);
});
