import test from 'node:test';
import assert from 'node:assert/strict';
import {checkGoalPlan} from './goalDispatch.js';
import type {PlannedTask} from './dispatchPlan.js';
const task=(...featureIds:string[]):PlannedTask=>({taskId:null,title:'示例',instruction:'请交付',featureIds,dependsOn:[],executorId:'general',outputKind:'text'});
const fileTools=(id:string)=>id==='sheet'?['oneWorkbook']:['oneHtml'];
test('a multi-task batch must keep the selected file maker on the matching deliverable',()=>{
  const sheet=task('sheet'),page=task('page');
  const goal='做一个网页，另给一份 Excel';
  checkGoalPlan(goal,[sheet,page],['page','sheet'],fileTools);
  assert.deepEqual(sheet.requiredTools,['oneWorkbook']);
  assert.deepEqual(page.requiredTools,['oneHtml']);
  assert.throws(()=>checkGoalPlan(goal,[task('sheet'),task('other')],['page','sheet'],fileTools));
  assert.throws(()=>checkGoalPlan('做一个网页，不要Excel',[task('sheet'),task('page')],[],fileTools));
});
test('a manual selection does not make an optional output mandatory',()=>{
  for(const goal of ['先讨论怎么做网页','做一份文字摘要，如果方便再做网页','参考网页里的资料，提取时间']){
    const plan=task();
    checkGoalPlan(goal,[plan],['page'],fileTools);
    assert.deepEqual(plan.featureIds,[]);
    assert.equal(plan.requiredTools,undefined);
  }
});
