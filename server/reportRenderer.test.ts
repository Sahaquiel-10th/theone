import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {type ReportDocument} from './reportDocument.js';
import {renderReportPage,reportPageCsp} from './reportRenderer.js';

const sample:ReportDocument={
  version:2,kind:'report',title:'配送核查',summary:'样本准时率低于目标。',
  sections:[{title:'证据',blocks:[
    {type:'detail',priority:'high',title:'高优先级｜核对发车时间',text:'发车记录'},
    {type:'detail',priority:'low',title:'回访',text:'备注需复核'},
  ]}],
};

test('only the fixed script is executable in both the preview and the downloaded file',()=>{
  const payload='"><script>ignored()</script><img src=x onerror=bad()>&';
  const html=renderReportPage({...sample,title:payload,closing:payload,
    sections:[{title:payload,blocks:[
      {type:'table',headers:[payload,'数量','备注'],rows:[[payload,'0','未知']]},
      {type:'callout',text:payload},{type:'detail',title:payload,text:payload}
    ]}]},'data:image/png;base64,AA==" onerror="bad()');
  assert.doesNotMatch(html,/<img|<script>ignored|src=x onerror=bad\(\)>|<iframe/);
  assert.ok(html.includes('&quot;&gt;&lt;script&gt;ignored()&lt;/script&gt;'));
  assert.ok(html.includes('data-label="&quot;&gt;&lt;'));
  const scripts=Array.from(html.matchAll(/<script>([\s\S]*?)<\/script>/g));
  assert.equal(scripts.length,1);
  const script=scripts[0][1];
  assert.ok(renderReportPage(sample).includes('<script>'+script+'</script>'));
  const digest=createHash('sha256').update(script).digest('base64');
  for(const output of [html,reportPageCsp]){
    assert.ok(output.includes("script-src 'sha256-"+digest+"'"));
    assert.match(output,/default-src 'none'; img-src data:/);
    assert.match(output,/connect-src 'none'; base-uri 'none'; form-action 'none'/);
  }
  assert.match(reportPageCsp,/sandbox allow-downloads allow-scripts;/);
  assert.match(reportPageCsp,/frame-ancestors 'self'/);
  assert.doesNotMatch(html,/frame-ancestors|allow-same-origin|\beval\(|\.innerHTML|localStorage|\bfetch\(/);
  assert.throws(()=>renderReportPage({...sample,tone:'custom'} as unknown as ReportDocument));
});

test('diagnostics filter only available levels and keep plain evidence accessible without scripts',()=>{
  const html=renderReportPage(sample);
  assert.match(html,/id="priority"/);
  assert.match(html,/id="expand"/);
  assert.match(html,/<small>高优先级<\/small><strong>核对发车时间<\/strong>/);
  assert.match(html,/<\/summary><p>发车记录<\/p>/);
  assert.doesNotMatch(html,/option value="medium"|<nav |<input type="checkbox"/);
  assert.match(html,/beforeprint/);
  assert.match(html,/afterprint/);
  assert.match(html,/details\[hidden\].*display:block!important/);
  const one=renderReportPage({...sample,sections:[{title:'发现',blocks:[{type:'detail',title:'高优先级处理流程',priority:'high',text:'保留原题'}]}]});
  assert.match(one,/<strong>高优先级处理流程<\/strong>/);
  assert.doesNotMatch(one,/<select |<button /);
});

test('guides offer temporary checks for steps only, proposals retain static ordered steps',()=>{
  const doc:ReportDocument={...sample,kind:'guide',sections:[
    {title:'开场',blocks:[{type:'steps',items:['核对活动名','扫码']}]},
    {title:'离线',blocks:[{type:'list',items:['仅登记编号']}]},
  ]};
  const html=renderReportPage(doc);
  assert.equal(html.match(/type="checkbox"/g)?.length,2);
  assert.match(html,/仅本次打开有效/);
  assert.match(html,/已勾选 /);
  assert.match(html,/href="#s1"/);
  assert.doesNotMatch(html,/挑件事|哪件事，正好|<select /);
  const proposal=renderReportPage({...doc,kind:'proposal',tone:'plum'});
  assert.match(proposal,/class="proposal plum"/);
  assert.match(proposal,/<ol class="steps">/);
  assert.doesNotMatch(proposal,/<input |<button /);
});

test('figures remain finite, external assets and SVG are dropped, authorized inline bitmap is retained',()=>{
  const doc:ReportDocument={...sample,metrics:[{label:'样本',value:'200',note:'仅本月'}],
    sections:[{title:'汇总',blocks:[
      {type:'bars',unit:'单',items:[{label:'记录',value:0}]},
      {type:'bars',items:[{label:'最大',value:Number.MAX_VALUE},{label:'一半',value:Number.MAX_VALUE/2}]},
      {type:'timeline',items:[{label:'周五',title:'复盘',text:'对照台账'}]},
    ]}]};
  for(const image of ['data:image/svg+xml;base64,AAAA','https://invalid.invalid/image.jpg']){
    const html=renderReportPage(doc,image);
    assert.doesNotMatch(html,/NaN|Infinity|<img /);
    for(const value of [0,50,100])assert.ok(html.includes('style="width:'+value+'%"'));
    assert.match(html,/<dt>样本<\/dt>/);
    assert.match(html,/对照台账/);
  }
  assert.match(renderReportPage(doc,'data:image/webp;base64,AA=='),/<img src="data:image\/webp;base64,AA=="/);
});
