import assert from 'node:assert/strict';
import test from 'node:test';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ApiError} from './oneApi';
import {confirmLogout,keyLoginFailure,retryKeyLogin,sameWorkspaceSession,startKeyLogin} from './keySession';
import {KeyLogin} from './KeyLogin';
import {WorkspaceStartup} from './WorkspaceStartup';

test('switches and online events during login wait for the one-time code, then check the current identity once',async()=>{
  const calls:string[]=[];
  let finish!:(id:string)=>void;
  const exchange=startKeyLogin(
    ()=>new Promise<string>(resolve=>{calls.push('redeem');finish=resolve;}),
    async()=>{calls.push('read');return 'current-account';}
  );
  exchange.verifyOnReturn();exchange.verifyOnReturn();exchange.verifyOnReturn();
  await Promise.resolve();
  assert.deepEqual(calls,['redeem']);
  finish('redeemed-account');
  assert.equal(await exchange.result,'current-account');
  assert.deepEqual(calls,['redeem','read']);
});

test('an uninterrupted sign-in makes no extra reads and a rejected code never adopts an old session',async()=>{
  let reads=0;
  const read=async()=>{reads++;return 'previous';};
  const normal=startKeyLogin(async()=>'key-owner',read);
  assert.equal(await normal.result,'key-owner');
  const expired=new ApiError('一次性登录码已过期或已使用 · 编号 test',undefined,400,'REQUEST_FAILED');
  const failed=startKeyLogin(async()=>{throw expired;},read);
  failed.verifyOnReturn();
  await assert.rejects(failed.result,expired);
  assert.equal(reads,0);
  assert.equal(keyLoginFailure(expired,true),'expired');
  assert.equal(keyLoginFailure(new ApiError('未登录',undefined,401),false,'expired'),'expired');
});

test('a failed identity check after switching tabs cannot fall back to the redeemed workspace',async()=>{
  const issue=new ApiError('session missing',undefined,401);
  const exchange=startKeyLogin(async()=>'other-space',async()=>{throw issue;});
  exchange.verifyOnReturn();
  await assert.rejects(exchange.result,issue);
});

test('Key login separates missing identity, disconnected Key, deployment update and uncertain network outcomes',()=>{
  assert.equal(keyLoginFailure(new ApiError('未登录',undefined,401),false),'start');
  assert.equal(keyLoginFailure(new ApiError('未登录',undefined,401),false,'signed-out'),'signed-out');
  assert.equal(keyLoginFailure(new ApiError('private',undefined,428,'ONE_KEY_REQUIRED'),false),'disconnected');
  assert.equal(keyLoginFailure(new ApiError('private',undefined,428,'ONE_KEY_REQUIRED'),true),'unknown');
  assert.notEqual(keyLoginFailure(new ApiError('private',undefined,428,'ONE_KEY_LOGIN_REQUIRED'),false),'disconnected');
  assert.equal(keyLoginFailure(new ApiError('private',undefined,428,'ONE_KEY_UPGRADE_REQUIRED'),false),'upgrade');
  assert.equal(keyLoginFailure(new ApiError('private',undefined,401,'ACCOUNT_UNAVAILABLE'),true),'unavailable');
  assert.equal(keyLoginFailure(new TypeError('private'),false),'offline');
  assert.equal(keyLoginFailure(new TypeError('private'),true),'unknown');
  const page=renderToStaticMarkup(createElement(KeyLogin,{state:'start',update:'',onCheck(){},onAdmin(){}}));
  for(const expected of ['ONE for Mac','ONE for Windows','已插入 Key','登录链接已过期或已使用','还没有 ONE Key','领取绑定到自己账号'])assert.ok(page.includes(expected));
  assert.doesNotMatch(page,/type="password"/);
});

test('refreshing during a Key disconnect rechecks serially, backs off, stops and offers an explicit check',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  let visible=false,calls=0,exhausted=false;
  const stop=retryKeyLogin(async()=>{calls++;},()=>visible,()=>{exhausted=true;});
  t.mock.timers.tick(1200);
  assert.equal(calls,0);
  visible=true;
  for (const wait of [1200,2400,4000,8000,12000,15000]){
    const before:number=calls;
    t.mock.timers.tick(wait-1);
    assert.equal(calls,before);
    t.mock.timers.tick(1);
    assert.equal(calls,before+1);
    await Promise.resolve();
  }
  assert.equal(exhausted,true);t.mock.timers.tick(120000);assert.equal(calls,6);
  stop();
  const markup=(retriesExhausted:boolean)=>renderToStaticMarkup(createElement(KeyLogin,{state:'disconnected',retriesExhausted,update:'',onCheck(){},onAdmin(){}}));
  assert.match(markup(false),/自动打开，无需重启/);
  assert.match(markup(true),/如果启动器已退出/);
  let finish!:()=>void;
  const cancel=retryKeyLogin(()=>new Promise<void>(resolve=>{calls++;finish=resolve;}),()=>true,()=>assert.fail('disposed'));
  t.mock.timers.tick(1200);t.mock.timers.tick(60000);assert.equal(calls,7);
  cancel();finish();await Promise.resolve();t.mock.timers.tick(60000);assert.equal(calls,7);
});

test('an administrator missing Key proof gets a physical reopening route and an explicit sign-out',()=>{
  const html=renderToStaticMarkup(createElement(WorkspaceStartup,{scene:'silver',failure:'key',onRetry:async()=>{},onLogout:async()=>{}}));
  assert.match(html,/管理员身份已确认/);
  assert.match(html,/双击 ONE for Mac 或 ONE for Windows/);
  assert.match(html,/退出并返回登录/);
  assert.doesNotMatch(html,/立即重试|网络异常/);
});

test('logout requires an explicit success receipt and never automatically resubmits after a failed request',async()=>{
  let count=0;
  const request=async(path:string,init:RequestInit)=>{
    count++;
    assert.equal(path,'/api/auth/logout');assert.equal(init.method,'POST');assert.ok(init.signal);
    if(count===1)throw new ApiError('private',undefined,503);
    return {ok:true};
  };
  await assert.rejects(confirmLogout(request),ApiError);assert.equal(count,1);
  for(const value of [undefined,null,'',{},false,{ok:false},{ok:'true'}]){
    await assert.rejects(confirmLogout(async()=>value),/退出未确认/);
  }
  await confirmLogout(request);assert.equal(count,2);
});

test('a reopened Key can keep a draft only within the same confirmed active account and workspace',()=>{
  const user={id:'person',defaultWorkspaceId:'personal',role:'user',enabled:true};
  const access={workspaceId:'team',kind:'company',role:'employee'};
  const owner={...user,access};
  assert.equal(sameWorkspaceSession(owner,user,{...access}),true);
  assert.equal(sameWorkspaceSession(user,user),true);
  for(const change of [{id:'another'},{defaultWorkspaceId:'other'},{role:'admin'},{enabled:false}]){
    assert.equal(sameWorkspaceSession(owner,{...user,...change},access),false);
  }
  for(const change of [undefined,{...access,workspaceId:'other'},{...access,role:'company_admin'}]){
    assert.equal(sameWorkspaceSession(owner,user,change),false);
  }
  assert.equal(sameWorkspaceSession(null,user),false);
});
