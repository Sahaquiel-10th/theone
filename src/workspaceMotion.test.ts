import assert from 'node:assert/strict';
import test from 'node:test';
import {createWorkspaceCues,workspacePointer} from './workspaceMotion';

const running={id:'task',running:true,queued:0};
const result={id:'task:2',taskId:'task',state:'completed'};
const empty={notices:[]};

test('send icon stays within a two-pixel radius, including corner and off-target events',()=>{
  assert.deepEqual(workspacePointer(.5,.5),{x:0,y:0,light:50});
  assert.deepEqual(workspacePointer(-1,.5),{x:-2,y:0,light:0});
  for(let x=-.5;x<=1.5;x+=.05)for(let y=-.5;y<=1.5;y+=.05){
    const point=workspacePointer(x,y);
    assert.ok(Math.hypot(point.x,point.y)<=2+Number.EPSILON*2);
    assert.ok(point.light>=0&&point.light<=100);
  }
});

test('first snapshot, read receipts and reloads never replay completion',()=>{
  const observe=createWorkspaceCues();
  const existing={notices:[result],recentReportedReceiptIds:[result.id],pendingOperationId:'old'};
  assert.equal(observe(existing,[]),undefined);
  assert.equal(observe(empty,[]),undefined);
  assert.equal(observe({...existing,pendingOperationId:undefined},[]),undefined);
  assert.equal(observe({notices:[{...result,id:'r3',read:true}],recentReportedReceiptIds:['r3']},[]),undefined);
  const otherWorkspace=createWorkspaceCues();
  assert.equal(otherWorkspace(existing,[]),undefined);
  assert.equal(otherWorkspace({...empty,transfers:[running]},[])?.signal,undefined);
});

test('server acceptance blinks once and only the completed round returns a halo',()=>{
  const observe=createWorkspaceCues();
  observe(empty,[]);
  assert.equal(observe({...empty,pendingOperationId:'queued'},[])?.signal,'accepted');
  assert.equal(observe({...empty,pendingOperationId:'queued'},[]),undefined);
  assert.equal(observe({...empty,transfers:[running]},[]),undefined);
  assert.deepEqual(observe({notices:[result]},[]),{signal:'completed',delivered:[result.id]});
  assert.equal(observe({notices:[result],recentReportedReceiptIds:[result.id]},[]),undefined);
  assert.equal(observe({...empty,transfers:[running]},[])?.signal,'accepted');
  assert.equal(observe(empty,[]),undefined);
});

test('status changes and local failures cannot report successful delivery',()=>{
  for(const outcome of ['needs_input','failed','partial','cancelled','interrupted','reconciling']){
    const observe=createWorkspaceCues();
    observe({...empty,transfers:[running]},[]);
    assert.equal(observe({notices:[{...result,outcome}],recentReportedReceiptIds:[result.id]},[]),undefined);
    assert.equal(observe({notices:[{...result,state:outcome}],recentReportedReceiptIds:[result.id]},[]),undefined);
  }
});

test('fast jobs require the matching receipt, not the latest unrelated message',()=>{
  const observe=createWorkspaceCues();
  observe(empty,[]);
  assert.equal(observe({notices:[result],recentReportedReceiptIds:['other']},[]),undefined);
  assert.deepEqual(observe({notices:[result],recentReportedReceiptIds:[result.id]},[]),{signal:'completed',delivered:[result.id]});
});

test('only a matching active Skill can return a completion signal',()=>{
  const observe=createWorkspaceCues();
  const run=(status:string,operationId='skill')=>({status,operationId});
  observe(empty,[]);
  assert.equal(observe(empty,[run('completed')]),undefined);
  assert.equal(observe(empty,[run('pending')])?.signal,'accepted');
  assert.equal(observe(empty,[run('pending'),run('completed','old')]),undefined);
  assert.equal(observe(empty,[run('completed')])?.signal,'completed');
  assert.equal(observe(empty,[run('completed')]),undefined);
});
