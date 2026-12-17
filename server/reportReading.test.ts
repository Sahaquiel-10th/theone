import test from 'node:test';
import assert from 'node:assert/strict';
import {validateReportDocument,type ReportBlock,type ReportDocument} from './reportDocument.js';
import {checkReadingTargets,planReading} from './reportReading.js';
import {renderReportPage} from './reportRenderer.js';
import {visualTool} from './visualTools.js';

const proposal=(...blocks:ReportBlock[]):ReportDocument=>({
  version:2,kind:'proposal',title:'书店周末计划',summary:'先试办一次。',sections:[{title:'安排',blocks}],
});
const rows=[['甲','少儿','8 元'],['乙','成人','15 元起']];
const table={type:'table' as const,headers:['场次','读者','预算'],rows};
const timeline:ReportBlock={type:'timeline',items:[
  {label:'周六',title:'布置',text:'准备场地'},{label:'周日',title:'复盘',text:'收集反馈'},
]};

test('the same material supports comparison and schedule entry points without reordering facts',()=>{
  const doc=proposal(timeline,table);
  const before=structuredClone(doc);
  const compare=planReading(doc);
  assert.equal(compare.focus,'comparison');
  assert.match(compare.preview,/href="#part-0-1-r1"><span>乙<\/span><strong>15 元起/);
  assert.doesNotMatch(compare.preview,/成人/);
  assert.match(compare.links,/href="#part-0-0"/);
  const schedule=validateReportDocument({...doc,focus:'milestones'});
  const plan=planReading(schedule);
  assert.match(plan.preview,/href="#part-0-0-m0"/);
  assert.doesNotMatch(plan.preview,/15 元起/);
  for(const item of [doc,schedule]){
    const main=renderReportPage(item).split('<main>')[1].split('</main>')[0];
    assert.ok(main.includes('准备场地')&&main.indexOf('准备场地')<main.indexOf('成人'));
  }
  assert.deepEqual(doc,before);
  assert.throws(()=>validateReportDocument({...doc,focus:'unknown'}));
});

test('no invented comparison or truncated preview when data is missing or ambiguous',()=>{
  const short=proposal({...table,rows:rows.slice(0,1)});
  assert.deepEqual(planReading({...short,focus:'comparison'}),{focus:'reference',links:'',preview:''});
  for(const label of ['甲','限制条件'.repeat(10)]){
    const doc=proposal({...table,rows:[rows[0],[label,'成人','15 元起']]});
    const plan=planReading(doc);
    assert.equal(plan.preview,'');
    assert.match(plan.links,/查看完整对照表/);
    assert.ok(renderReportPage(doc).includes(label));
  }
});

test('only actual steps and situations are actionable and their labels are escaped',()=>{
  const guide:ReportDocument={...proposal(
    {type:'steps',items:['核对','签收']},
    {type:'detail',title:'缺席</option><img>',text:'核验场次'},
    {type:'detail',title:'迟到',text:'保留座位',priority:'high'},
  ),kind:'guide'};
  const page=renderReportPage(guide);
  assert.match(page,/<option value="part-0-1">缺席&lt;\/option&gt;&lt;img&gt;/);
  assert.match(page,/id="next-step"/);
  assert.match(page,/type="checkbox"/);
  const readOnly=renderReportPage({...guide,focus:'reference'});
  assert.doesNotMatch(readOnly,/type="checkbox"|id="situation"|id="next-step"/);
  assert.match(readOnly,/保留座位/);
  const findings=planReading({...guide,kind:'report'});
  assert.match(findings.links,/href="#part-0-2" data-priority="high">先看高优先级 · 1 条/);
  assert.match(findings.links,/全部明细 · 2 条/);
});

test('a generated chapter, row or situation must point to exactly one destination',()=>{
  checkReadingTargets('<a href="#s0"></a><section id="s0"></section>');
  for(const body of ['<div id="s0"><b id="s0">','<a href="#part-1-0-r1">','<option value="part-2-0">']){
    assert.throws(()=>checkReadingTargets(body),/尚未保存/);
  }
});

test('table corrections locate the actual row without reflecting private values in a tool error',()=>{
  const doc=proposal(timeline);
  doc.sections.push({title:'内部原始资料',blocks:[timeline,{...table,rows:[rows[0],['仅内部可见']]}]});
  const tool=visualTool('oneHtml','制作网页',async()=>{}).structured!;
  assert.throws(()=>tool.validate(doc),(error:Error)=>{
    assert.match(error.message,/第 2 章第 2 块的表格第 2 行有 1 列，表头有 3 列/);
    assert.doesNotMatch(error.message,/内部|预算|成人/);
    return true;
  });
});
