import assert from "node:assert/strict";
import test from "node:test";
import fs from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {KeyLogin} from './KeyLogin';
import { runtimeUpdateView, runtimeUpdateConfirmed, runtimeRecoveryMessage, reconcileRuntime, runtimeHeadline, type RuntimeUpdateStatus } from "./runtimeUpdateState.js";

const now = Date.now();
const status: RuntimeUpdateStatus = { configured: true, supported: true, available: true, progress: { requestId: "upd-a", status: "requested", version: "0.3.9", updatedAt: new Date(now).toISOString() } };

test('disconnected login retains authenticated Mac installation instructions, not an insert-Key dead end', () => {
  const installed: RuntimeUpdateStatus = { ...status, current: { platform: 'macos', architecture: 'arm64', version: '0.4.7', updateProtocol: 1 }, connectionState: 'reconnecting', progress: { ...status.progress!, status: 'completed', version: '0.4.9' } };
  assert.match(runtimeRecoveryMessage(installed), /重新双击同一枚/);
  assert.match(runtimeRecoveryMessage(installed), /无需拔插/);
  assert.match(runtimeRecoveryMessage(installed), /0.4.9/);
  assert.equal(runtimeRecoveryMessage({ ...installed, configured: false }), '');
  assert.equal(runtimeRecoveryMessage({ ...installed, supported: false }), '');
  assert.equal(runtimeRecoveryMessage({ ...installed, progress: undefined }), '');
  assert.equal(runtimeRecoveryMessage({ ...installed, progress: { ...installed.progress!, status: 'failed' } }), '');
  assert.equal(runtimeRecoveryMessage({ ...installed, available: false, connectionState: 'connected', current: { ...installed.current!, version: '0.4.9' }, confirmation: { requestId: 'upd-a', version: '0.4.9' } }), '');
  const source = fs.readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
  assert.match(source, /setUpdateRecovery\(runtimeRecoveryMessage\(runtime\)\)/);
  assert.match(source, /<KeyLogin state=\{loginState\} update=\{updateRecovery\}/);
  const html=renderToStaticMarkup(createElement(KeyLogin,{state:'disconnected',update:runtimeRecoveryMessage(installed),onCheck(){},onAdmin(){}}));
  assert.match(html, /重新打开 ONE，完成更新/);
  assert.match(html, /重新双击同一枚/);
  assert.match(html, /我已重新打开，检查连接/);
  assert.match(source, /void boot\(true\)/);
});

test('Mac installed files ask for a fresh launch immediately, not endless automatic handoff', () => {
  const result: RuntimeUpdateStatus = { ...status, current: { platform: 'macos', architecture: 'arm64', version: '0.4.5', updateProtocol: 1 }, connectionState: 'reconnecting', progress: { ...status.progress!, status: 'completed', version: '0.4.7' } };
  const view = runtimeUpdateView(result, true, now);
  assert.equal(view.busy, false);
  assert.match(view.issue, /重新双击同一枚/);
  assert.match(view.issue, /无需再次安装/);
  assert.equal(runtimeUpdateConfirmed(result), false);
});

test("update UI resumes polling an active install after a page refresh", () => {
  assert.equal(runtimeUpdateView(status, false, now).busy, true);
});
test('Mac handoff without a completed receipt explains reopening immediately without asserting success', () => {
  for (const phase of ['requested', 'downloading', 'verifying', 'installing'] as const) {
    for (const connection of [{ connectionState: 'reconnecting' as const }, { recoveryRequired: true }]) {
      const result: RuntimeUpdateStatus = {
        ...status,
        current: { platform: 'macos', architecture: 'arm64', version: '0.4.13', updateProtocol: 1 },
        connectionState: 'connectionState' in connection ? connection.connectionState : 'connected',
        progress: { ...status.progress!, status: phase, recoveryRequired: 'recoveryRequired' in connection },
      };
      for (const time of [now, now + 100_000]) {
        const view = runtimeUpdateView(result, false, time);
        assert.equal(view.busy, false);
        assert.match(view.issue, /结果尚未确认/);
        assert.match(view.issue, /若安装已结束，请重新双击同一枚/);
        assert.match(view.issue, /无需拔插或重复安装/);
        assert.doesNotMatch(view.issue, /已安装|已完成|更新成功/);
        assert.equal(runtimeUpdateConfirmed(result), false);
      }
    }
  }
  const mac = { ...status, current: { platform: 'macos' as const, architecture: 'arm64', version: '0.4.13', updateProtocol: 1 } };
  assert.equal(runtimeUpdateView(mac, false, now).busy, true);
  assert.deepEqual(runtimeUpdateView({ ...mac, available: false, connectionState: 'connected', current: { ...mac.current, version: '0.4.14' }, confirmation: { requestId: 'upd-a', version: '0.4.14' }, progress: { ...status.progress!, recoveryRequired: true } }, true, now), { busy: false, issue: '' });
  assert.deepEqual(runtimeUpdateView({ ...mac, progress: { ...status.progress!, status: 'failed' } }, false, now), { busy: false, issue: '' });
});
test("stale prepare/download/reconnect stages never leave the update button busy forever", () => {
  for (const phase of ["requested", "downloading", "verifying", "installing", "completed"] as const) {
    const result = runtimeUpdateView({ ...status, progress: { ...status.progress!, status: phase } }, true, now + 60 * 60_000);
    assert.equal(result.busy, false);
    assert.ok(result.issue);
  }
});
test("reconnected launchers without a progress record stop the old spinner", () => {
  assert.equal(runtimeUpdateView({ ...status, progress: undefined }, true).busy, false);
  assert.ok(runtimeUpdateView({ ...status, progress: undefined }, true).issue);
  assert.deepEqual(runtimeUpdateView({ ...status, progress: undefined }, false), { busy: false, issue: "" });
});
test("current version and explicit failure clear the pending state", () => {
  assert.deepEqual(runtimeUpdateView({ ...status, available: false }, true), { busy: false, issue: "" });
  assert.deepEqual(runtimeUpdateView({ ...status, progress: { ...status.progress!, status: "failed" } }, true), { busy: false, issue: "" });
});
test('restored ambiguous updates never become an ordinary update button after refresh', () => {
  const restored = { ...status, progress: { ...status.progress!, recoveryRequired: true } };
  const view = runtimeUpdateView(restored, false, now);
  assert.equal(view.busy, false);
  assert.match(view.issue, /勿重复安装/);
  assert.deepEqual(runtimeUpdateView({ ...restored, available: false }, true, now), { busy: false, issue: '' });
});
test('manual update checks expose feedback and identity without dispatching installation', () => {
  const source = fs.readFileSync(new URL('./main.tsx', import.meta.url), 'utf8');
  const check = source.split('async function refreshRuntimeUpdate(manual = false)')[1].split('async function installRuntimeUpdate()')[0];
  assert.ok(check.includes('setRuntimeChecking(true)'));
  assert.ok(check.includes('setRuntimeChecking(false)'));
  assert.match(check, /已检查/);
  assert.ok(check.includes('catch (checkError)'));
  assert.doesNotMatch(check, /method: "POST"/);
  assert.ok(source.includes('当前账号：<bdi>{accountName}</bdi>'));
  assert.match(source, /当前账号：[^\n]*formatOneNumber\(user.oneNumber\)/);
  const css = fs.readFileSync(new URL('./one-beta.css', import.meta.url), 'utf8');
  const rule = css.match(/.one-runtime-update small {([^}]+)}/)![1];
  assert.match(rule, /white-space: normal/);
  assert.doesNotMatch(rule, /ellipsis/);
});
test('handoff polls without claiming success or asking for a new installation', () => {
  const view = runtimeUpdateView({ ...status, connectionState: 'reconnecting' }, true, now);
  assert.match(view.issue, /自动确认结果/);
  assert.equal(view.busy, false);
  assert.deepEqual(runtimeUpdateView({ ...status, available: false, connectionState: 'connected', progress: undefined }, true, now), { busy: false, issue: '' });
  assert.match(runtimeUpdateView({ ...status, connectionState: 'reconnecting' }, true, now + 100_000).issue, /插回同一枚/);
  assert.match(runtimeUpdateView({ ...status, connectionState: 'reconnecting' }, true, now + 100_000).issue, /修复启动器/);
});

test('success requires a connected matching runtime receipt, not completed installation or absent catalog', () => {
  const confirmed: RuntimeUpdateStatus = { ...status, available: false, connectionState: 'connected', current: { platform: 'macos', architecture: 'arm64', version: '0.3.13', updateProtocol: 1 }, confirmation: { requestId: 'upd-a', version: '0.3.13' } };
  assert.equal(runtimeUpdateConfirmed(confirmed), true);
  assert.equal(runtimeUpdateConfirmed({ ...confirmed, connectionState: 'reconnecting' }), false);
  assert.equal(runtimeUpdateConfirmed({ ...confirmed, confirmation: undefined }), false);
  assert.equal(runtimeUpdateConfirmed({ ...confirmed, configured: false }), false);
  assert.equal(runtimeUpdateConfirmed({ ...confirmed, current: { ...confirmed.current!, version: '0.3.10' } }), false);
  assert.equal(runtimeUpdateConfirmed({ ...confirmed, available: true }), false);
  assert.equal(runtimeUpdateConfirmed({ ...status, progress: { ...status.progress!, status: 'completed' } }), false);
});

test('a finished earlier version does not block offering a newer repair release', () => {
  assert.deepEqual(runtimeUpdateView({ ...status, latestVersion: '0.3.13', progress: { ...status.progress!, status: 'completed', version: '0.3.11', recoveryRequired: true } }, false), { busy: false, issue: '' });
  assert.ok(runtimeUpdateView({ ...status, latestVersion: '0.3.13', progress: { ...status.progress!, status: 'installing', version: '0.3.11', recoveryRequired: true } }, false).issue);
});


test('lost installation acknowledgements remain pending through repeated empty status checks',()=>{
  const empty={...status,connectionState:'connected' as const,progress:undefined};
  let result=reconcileRuntime(empty,{version:'0.4.31'});
  for(const available of [true,true,false,false]){
    result=reconcileRuntime({...empty,available},result.waiting);
    assert.equal(result.busy,false);
    assert.equal(result.confirmed,false);
    assert.ok(result.waiting);
    assert.match(result.issue,/不会重复安装/);
  }
});

test('a pending operation accepts only its own connected version and receipt',()=>{
  const wait={version:'0.4.31',requestId:'this-update'};
  const installed:RuntimeUpdateStatus={...status,connectionState:'reconnecting',current:{platform:'macos',version:'0.4.30',architecture:'arm64',updateProtocol:1},
    latestVersion:wait.version,progress:{...wait,updatedAt:new Date().toISOString(),status:'completed'}};
  const result=reconcileRuntime(installed,wait);
  assert.match(runtimeHeadline(installed,result.busy,result.issue),/等你打开新版/);
  assert.match(result.issue,/ONE for Mac/);
  assert.deepEqual(result.waiting,wait);
  const reconnected:RuntimeUpdateStatus={...installed,progress:undefined,connectionState:'connected',available:false,confirmation:wait,current:{...installed.current!,version:wait.version}};
  for(const confirmation of [undefined,{...wait,requestId:'another-update'},{...wait,version:'0.4.30'}]){
    const stale=reconcileRuntime({...reconnected,confirmation},wait);
    assert.equal(stale.confirmed,false);
    assert.deepEqual(stale.waiting,wait);
  }
  assert.deepEqual(reconcileRuntime(reconnected,wait),{confirmed:true,busy:false,issue:'',waiting:undefined});
});

test('a stale failure cannot release a newer pending request for retry',()=>{
  const interrupted={version:'0.4.31',previousFailure:'old'};
  const progress={requestId:'old',version:interrupted.version,status:'failed' as const,updatedAt:new Date().toISOString()};
  const result=reconcileRuntime({...status,progress},interrupted);
  assert.deepEqual(result.waiting,interrupted);
  const next=reconcileRuntime({...status,progress:{...progress,requestId:'new',status:'downloading'}},result.waiting);
  assert.deepEqual(next.waiting,{version:'0.4.31',requestId:'new'});
  assert.equal(next.busy,true);
  const failed=reconcileRuntime({...status,progress:{...progress,requestId:'new'}},next.waiting);
  assert.equal(failed.waiting,undefined);
  assert.equal(failed.busy,false);
  assert.equal(failed.confirmed,false);
});

test('a previous completed handoff on Mac does not block a later upgrade',()=>{
  const previous:RuntimeUpdateStatus={...status,current:{platform:'macos',architecture:'arm64',version:'0.4.30',updateProtocol:1},
    latestVersion:'0.4.31',connectionState:'connected',available:true,progress:{...status.progress!,version:'0.4.30',status:'completed'}};
  const view=reconcileRuntime(previous);
  assert.equal(view.busy,false);
  assert.equal(view.waiting,undefined);
  assert.equal(runtimeHeadline(previous,view.busy,view.issue),'ONE 可以更新');
});
