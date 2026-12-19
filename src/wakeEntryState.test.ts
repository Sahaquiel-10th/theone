import {test} from 'node:test';
import assert from 'node:assert/strict';
import {interruptWake,launcherEntry} from './wakeEntryState';

test('only a newly redeemed launcher entry at the workspace can wake ONE',()=>{
  assert.ok(launcherEntry(true,'/','navigate'));
  assert.ok(launcherEntry(true,'/')); // older webviews without navigation timing
  for(const type of ['reload','back_forward'])assert.equal(launcherEntry(true,'/',type),false);
  for(const path of ['/','/learn','/workbenches/trade','/s/public']){
    assert.equal(launcherEntry(false,path,'navigate'),false);
    if(path!=='/')assert.equal(launcherEntry(true,path,'navigate'),false);
  }
});
test('an error, update receipt or intervening navigation immediately returns control',()=>{
  const normal={startup:'workspace' as const,issue:false,recovery:false,otherDestination:false};
  assert.equal(interruptWake(normal),false);
  assert.equal(interruptWake({...normal,startup:'loading'}),false);
  for(const startup of ['retry','legacy'] as const)assert.ok(interruptWake({...normal,startup}));
  for(const flag of ['issue','recovery','otherDestination'])assert.ok(interruptWake({...normal,[flag]:true}));
});
