import assert from 'node:assert/strict';
import test from 'node:test';
import {assistantWork} from './assistantWork';

const task=(taskId:string,state:string)=>({id:taskId+'_'+state,taskId,title:'示例任务',state});
test('a dispatched local job counts once while other work waits independently',()=>{
 const items=[task('a','queued'),{...task('a','running'),local:true},task('b','waiting'),task('c','reconciling'),task('d','completed')];
 const result={running:2,queued:1,label:'2 件进行中 · 1 件等待中'};
 assert.deepEqual(assistantWork(items),result);
 assert.deepEqual(assistantWork(items.reverse()),result);
});
test('waiting for user authorization, failure and delivery never look like background execution',()=>{
 const states=['paused','prepared_local','selecting_target','needs_input','failed','interrupted','returned','cancelled','partial','completed'];
 assert.equal(assistantWork([...states.map(state=>task(state,state)),task('paused','running'),{...task('other','running'),followUp:true}]).label,'');
});
