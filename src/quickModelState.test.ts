import test from 'node:test';
import assert from 'node:assert/strict';
import type {ModelPreference} from './modelPreference';
import {quickModelState} from './quickModelState';

const catalogue:ModelPreference={
  models:[{id:'a',name:'助理甲',kind:'chat'},{id:'b',name:'助理乙',kind:'chat'},{id:'c',name:'图像',kind:'image'}],
  oneChatModelId:'a',oneTaskModelId:'b',defaultModelId:'b',selection:'one',phase:'idle',
};

test('assistant picker distinguishes the assistant route, ordinary task model and explicit choice',()=>{
  const state=quickModelState(catalogue);
  assert.equal(state.label,'助理甲');
  assert.equal(state.selected,'');
  assert.deepEqual(state.choices.map(m=>m.id),['a','b']);
  const chosen=quickModelState({...catalogue,selection:'chosen',phase:'confirmed'});
  assert.equal(chosen.label,'助理乙');
  assert.equal(chosen.selected,'b');
  assert.equal(chosen.one,'助理甲');
});

test('an unconfirmed save never appears as a successful switch',()=>{
  const value={...catalogue,requestedId:'b'};
  assert.equal(quickModelState({...value,phase:'saving'}).busy,true);
  assert.equal(quickModelState({...value,phase:'checking'}).busy,true);
  for(const phase of ['unknown','unavailable'] as const){
    const state=quickModelState({...value,phase});
    assert.ok(state.unresolved&&state.feedback);
    assert.doesNotMatch(state.label,/助理[甲乙]/);
  }
  const rejected=quickModelState({...value,phase:'unchanged'});
  assert.equal(rejected.label,'助理甲');
  assert.ok(rejected.feedback);
});

test('a withdrawn choice and a missing assistant default are not presented as explicit preferences',()=>{
  const fallback=quickModelState({...catalogue,selection:'unavailable'});
  assert.equal(fallback.selected,undefined);
  assert.equal(fallback.label,'助理甲');
  assert.ok(fallback.feedback);
  const empty=quickModelState({...catalogue,oneChatModelId:'',models:[catalogue.models[2]]});
  assert.equal(empty.choices.length,0);
  assert.equal(empty.current,undefined);
  assert.ok(empty.feedback);
});
