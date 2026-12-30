import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { products, trialCatalog } from '../server/memberships';
import { featureMention, withoutFeatureMention, monthlyAllowanceComparison, purchaseAction, purchaseTiming, transferStateLabel } from './noviceUx';
import {localReadinessStatus} from './localDeviceReadiness';
const plans=products(trialCatalog),standard=plans.find(p=>p.id==='standard-monthly')!,premium=plans.find(p=>p.id==='premium-monthly')!;

test('purchase action distinguishes opening, renewal, upgrade and queued lower tier',()=>{
  assert.equal(purchaseAction(standard),'开通会员');
  assert.equal(purchaseAction(standard,'standard'),'续费');
  assert.equal(purchaseAction(premium,'standard'),'升级高级会员');
  assert.equal(purchaseAction(standard,'premium'),'预约普通会员');
  assert.match(purchaseTiming(standard,'premium'),/已有会员之后/);
  assert.match(purchaseTiming(premium,'standard'),/剩余时间顺延/);
  assert.equal(purchaseAction(plans.find(p=>p.kind==='key')!),'购买启动器套餐');
});
test('plan comparison derives from the current published quantities, not hardcoded 3.5',()=>{
  assert.equal(monthlyAllowanceComparison(premium,plans),'3.5 倍普通会员月额度');
  assert.equal(monthlyAllowanceComparison({...premium,monthlyMicros:80e6},plans),'4 倍普通会员月额度');
  assert.equal(monthlyAllowanceComparison(standard,plans),'标准月额度');
});
test('feature mentions handle Chinese, caret location and email addresses without stealing normal input',()=>{
  assert.deepEqual(featureMention('请用 @周报'),{start:3,end:6,query:'周报'});
  assert.equal(featureMention('a@example.com'),null);
  assert.equal(featureMention('请用 @周报\n继续'),null);
  assert.equal(featureMention('@'+'a'.repeat(51)),null);
  assert.deepEqual(featureMention('请用 @周报 后续要求',6),{start:3,end:6,query:'周报'});
});
test('selecting a feature removes only its mention, retains the original request and never overwrites a newer draft',()=>{
  const text='请用 @周报 整理本周工作',mention=featureMention(text,6);
  assert.equal(withoutFeatureMention(text,mention),'请用  整理本周工作');
  assert.equal(withoutFeatureMention('换成新内容再做',mention),'换成新内容再做');
  assert.equal(withoutFeatureMention('请用 @办公 整理本周工作',mention),'请用 @办公 整理本周工作');
});
test('execution labels preserve queued, unknown, failed and cancelled meanings',()=>{
  assert.equal(transferStateLabel('queued'),'排队中');
  assert.equal(transferStateLabel('failed'),'未完成');
  assert.equal(transferStateLabel('interrupted'),'结果待核对');
  assert.equal(transferStateLabel('cancelled'),'已停止');
  assert.equal(transferStateLabel('selecting_target'),'请选择工作文件夹');
  assert.equal(transferStateLabel('returned'),'有新结果');
  assert.doesNotMatch(transferStateLabel('returned'),/做好|正在处理/);
});
test('feature picker only reads the scoped catalog; choosing cannot create a task or incur a charge',()=>{
  const source=readFileSync(new URL('./ComposerFeatures.tsx',import.meta.url),'utf8');
  assert.match(source,/\/api\/features\?scope=mine/);
  assert.doesNotMatch(source,/method:.*POST|\/api\/coordinator|\/api\/chat|\/runs/);
  assert.match(source,/abort\.abort\(\)/);
  assert.match(source,/maxSelected=8/);
  assert.match(source,/selected\.length>=maxSelected/);
  assert.match(source,/event\.nativeEvent\.isComposing/);
});
test('member state and plan comparison are separate; explanation remains keyboard accessible',()=>{
  const source=readFileSync(new URL('./MembershipPanel.tsx',import.meta.url),'utf8');
  assert.match(source,/plansOpen\?<SettingsDialog title="选择会员套餐"/);
  assert.match(source,/membership-remaining/);
  const info=readFileSync(new URL('./InfoHint.tsx',import.meta.url),'utf8');
  assert.match(info,/<details/);assert.match(info,/<summary aria-label=/);
});
test('main composer integrates keyboard picker and displays an explicit bound task',()=>{
  const source=readFileSync(new URL('./main.tsx',import.meta.url),'utf8');
  assert.match(source,/featurePicker\.keyDown\(event\)/);
  assert.match(source,/补充给 /);
  assert.match(source,/取消关联/);
  assert.match(source,/回到主对话/);
  assert.match(source,/AccountPreferencesLayout section=\{section\}/);
  assert.match(readFileSync(new URL('./AccountPreferencesLayout.tsx',import.meta.url),'utf8'),/id:'device',label:'本机执行'/);
});
test('tool status check is visible and prevents duplicate checks',()=>{
  const source=readFileSync(new URL('./LocalDeviceSettings.tsx',import.meta.url),'utf8');
  assert.match(source,/if\(executorRequest.current\)return/);
  assert.match(source,/setChecking\(true\)/);
  assert.match(source,/状态已更新/);
  assert.match(source,/useLocalDeviceReadiness\(api\)/);
  assert.match(source,/localReadinessStatus\(readiness.value/);
  assert.equal(localReadinessStatus(undefined,false).state,'unknown');
  assert.equal(localReadinessStatus(undefined,false).title,'本机状态尚未确认');
});
test('work folder uses everyday labels and puts permission details beside the chooser',()=>{
  const source=readFileSync(new URL('./LocalDeviceSettings.tsx',import.meta.url),'utf8');
  assert.match(source,/<h3>ONE 工作文件夹<\/h3>/);
  assert.match(source,/选择 ONE 工作文件夹/);
  assert.match(source,/aria-label="了解工作文件夹的权限" aria-haspopup="dialog"/);
  assert.match(source,/这个文件夹会用来做什么？/);
  assert.match(source,/聊天和搜索不用先选文件夹/);
  assert.doesNotMatch(source,/核对授权目录|暂时无法确认授权范围/);
  const launcher=readFileSync(new URL('../launcher/macos/ONEKeyLauncher.swift',import.meta.url),'utf8');
  assert.match(launcher,/panel.title = "选择 ONE 工作文件夹"/);
  assert.match(launcher,/panel.prompt = "在这里工作"/);
  const windows=readFileSync(new URL('../launcher/windows/main_windows.go',import.meta.url),'utf8');
  assert.match(windows,/Description = '选择 ONE 工作文件夹/);
});
