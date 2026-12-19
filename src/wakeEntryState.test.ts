import {test} from 'node:test';
import assert from 'node:assert/strict';
import {interruptWake,launcherEntry} from './wakeEntryState';
import {reconcileRuntime,type RuntimeUpdateStatus} from './runtimeUpdateState';

test('only a newly redeemed launcher entry at the workspace can wake ONE',()=>{
  assert.ok(launcherEntry(true,'/','navigate'));
  assert.ok(launcherEntry(true,'/')); // older webviews without navigation timing
  for(const type of ['reload','back_forward'])assert.equal(launcherEntry(true,'/',type),false);
  for(const path of ['/','/learn','/workbenches/trade','/s/public']){
    assert.equal(launcherEntry(false,path,'navigate'),false);
    if(path!=='/')assert.equal(launcherEntry(true,path,'navigate'),false);
  }
});
test('an error, active update recovery or intervening navigation immediately returns control',()=>{
  const normal={startup:'workspace' as const,issue:false,update:{busy:false,issue:''},otherDestination:false};
  assert.equal(interruptWake(normal),false);
  assert.equal(interruptWake({...normal,startup:'loading'}),false);
  for(const startup of ['retry','legacy'] as const)assert.ok(interruptWake({...normal,startup}));
  for(const flag of ['issue','otherDestination'])assert.ok(interruptWake({...normal,[flag]:true}));
});

test('a confirmed connection can still show an unread notice without requiring recovery',()=>{
  const connected:RuntimeUpdateStatus={
    configured:true,supported:true,available:false,connectionState:'connected',
    current:{platform:'macos',architecture:'arm64',version:'0.4.31',updateProtocol:1},
    confirmation:{requestId:'previous-update',version:'0.4.31'}
  };
  const home={startup:'workspace' as const,issue:false,otherDestination:false};
  const receipt=reconcileRuntime(connected);
  assert.ok(receipt.confirmed);
  assert.equal(interruptWake({...home,update:receipt}),false);
  const recovering=reconcileRuntime({...connected,confirmation:undefined,connectionState:'reconnecting'});
  assert.equal(interruptWake({...home,update:recovering}),true);
  for(const pending of [{busy:true},{waiting:{version:'0.4.32'}},{installError:'需要检查'},{issue:'连接中断'}]){
    assert.ok(interruptWake({...home,update:{busy:false,issue:'',...pending}}));
  }
});
