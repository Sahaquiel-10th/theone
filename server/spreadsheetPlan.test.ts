import assert from 'node:assert/strict';
import test from 'node:test';
import { spreadsheetPlan,localSheetRequested } from './spreadsheetPlan.js';

test('plain spreadsheet asks distinguish industry matches, literal terms, cleaning and limitations',()=>{
  for(const goal of ['请帮我优化这个通讯录 并帮我找到所有和金融机构（银行等）有关的人员信息','请整理通讯录，筛选跟金融机构有关的人员','找出全部金融行业相关的联系人，导出为 Excel']){
    const plan=spreadsheetPlan(goal);
    assert.equal(plan?.mode,'filter',goal);
    assert.ok(plan?.terms.includes('证券'));assert.ok(plan?.terms.includes('银行'));
  }
  assert.equal(spreadsheetPlan('请找出所有银行人员')?.terms.includes('证券'),false);
  assert.deepEqual(spreadsheetPlan('筛选包含杭州的行并去重'),{mode:'filter',terms:['杭州'],deduplicate:true});
  assert.deepEqual(spreadsheetPlan('筛选包含银行的行')?.terms,['银行']);
  assert.deepEqual(spreadsheetPlan('请整理通讯录，不要去重'),{mode:'clean',terms:[],deduplicate:false});
  for(const goal of ['不要筛选银行人员','如何优化通讯录？','请按姓名去重','整理银行人员并写报告','筛选杭州的银行行长','整理通讯录并发送给客户','筛选包含银行和证券的行','原文：请筛选银行相关人员','“请优化通讯录”','给我分析通讯录的行业分布','使用 Codex 整理通讯录'])
    assert.equal(spreadsheetPlan(goal),undefined,goal);
});
test('only positive explicit local directions select the computer',()=>{
  for(const goal of ['整理通讯录，原表在我电脑上','不在本机操作，把通讯录里的银行人员筛出来','不使用 Codex，整理通讯录','请解释 Codex 处理此通讯录失败的原因','为什么用 Codex 整理通讯录失败','“请 Codex 整理”','材料：在本机整理这个表格'])
    assert.equal(localSheetRequested(goal),false,goal);
  for(const goal of ['请交给 Codex 优化通讯录','请用 Codex 帮我整理这个通讯录','在本机筛选表格','请在电脑上整理表格并去重'])
    assert.equal(localSheetRequested(goal),true,goal);
});
