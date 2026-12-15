import test from 'node:test';
import assert from 'node:assert/strict';
import {reportDocumentSchema,reportInputGuidance,validateReportDocument,type ReportDocument} from './reportDocument.js';

const report:ReportDocument={
  version:2,kind:'report',tone:'tide',title:'试点进展',subtitle:'第一周',summary:'三家门店完成试用。',
  metrics:[{label:'完成试用',value:'3 家',note:'仅含本周新增'}],
  sections:[{title:'结果与安排',summary:'先看结果，再确认下一步。',blocks:[
    {type:'text',text:'本周记录\n由门店自行填写。'},
    {type:'list',items:['门店 A','门店 B']},
    {type:'steps',items:['核对数据','确认排期']},
    {type:'timeline',items:[{label:'周三',title:'试用完成',text:'门店确认收货。'}]},
    {type:'table',headers:['项目','数量'],rows:[['新增','3'],['待确认','未提供']]},
    {type:'bars',unit:'小时',items:[{label:'甲店',value:0},{label:'乙店',value:1.25}]},
    {type:'detail',title:'异常说明',text:'一份登记表缺少签字。',priority:'high'},
    {type:'callout',title:'提醒',text:'先补签，再安排复查。'},
  ]}],
  closing:'周五确认复查时间。',
};
const minimal={version:2,kind:'guide',title:'使用指南',summary:'先准备一张登记表。'};
const doc=(...blocks:unknown[])=>({...minimal,sections:[{title:'操作',blocks}]});
const text={type:'text',text:'核对数量。'};
const bars=(value:unknown)=>doc({type:'bars',items:[{label:'新增',value}]});

test('V2 exposes a closed object tool schema and every supported block without requiring a canned layout',()=>{
  const schema=reportDocumentSchema;
  assert.equal(schema.type,'object');assert.equal(schema.additionalProperties,false);
  assert.ok(!('oneOf' in schema)&&!('anyOf' in schema));assert.deepEqual(schema.properties.version.enum,[2]);
  assert.deepEqual(schema.required,['version','kind','title','summary','sections']);
  const variants=schema.properties.sections.items.properties.blocks.items.anyOf;
  assert.deepEqual(variants.flatMap(rule=>rule.properties.type.enum).sort(),['bars','callout','detail','list','steps','table','text','timeline']);
  for(const rule of variants){assert.equal(rule.additionalProperties,false);assert.ok(rule.required.includes('type'));}
  assert.match(reportInputGuidance,/version=2/);assert.match(reportInputGuidance,/proposal.*report.*guide/);
  assert.ok(reportInputGuidance.length<800);
});
test('V2 preserves every supported block, optional fields, order, original facts and multiline text in a fresh document',()=>{
  const parsed=validateReportDocument(report);
  assert.deepEqual(parsed,report);assert.notEqual(parsed.sections[0].blocks[0],report.sections[0].blocks[0]);
  assert.deepEqual(validateReportDocument(JSON.parse(JSON.stringify(parsed))),report);
  const short=doc({type:'callout',text:'先核对。'},{type:'detail',title:'记录',text:'复查完成。'});
  assert.deepEqual(validateReportDocument(short),short);
  for(const tone of ['ink','tide','plum','earth'])assert.equal(validateReportDocument({...short,kind:'proposal',tone}).tone,tone);
  const literal='<script>literal()</script>  2 < 3 & 4 > 3';
  assert.deepEqual(validateReportDocument(doc({type:'text',text:'  '+literal+' '})).sections[0].blocks,[{type:'text',text:literal}]);
});
test('reject version, enum, type, empty content and length errors without echoing any input data',()=>{
  for(const bad of [
    null,'report',[],{},minimal,{...report,version:'2'},{...report,version:1},{...report,kind:'memo'},
    {...report,tone:'css'},{...report,title:'  '},{...report,summary:null},{...report,sections:[]},
    {...report,metrics:[{label:'数量',value:4}]},{...report,title:'x'.repeat(161)},doc(),doc(null),
    doc({type:'detail',priority:'urgent',title:'提醒',text:'核对'}),doc({type:'html',text:'<body>'}),
    doc({type:'timeline',items:[{label:'五月',title:'启动'}]}),doc({type:'list',items:['有效',' ']}),
    doc({type:'steps',items:[]}),doc({type:'text',text:'\u0000'}),doc({...text,text:'x'.repeat(8001)}),
  ])assert.throws(()=>validateReportDocument(bad));
});
test('only approved data fields reach the renderer, including nested fields and array entries',()=>{
  const extra={script:'sensitive-marker'};
  for(const bad of [
    {...report,...extra},{...report,images:['image']},{...report,style:{}},
    {...report,sections:[{...report.sections[0],url:'sensitive-marker'}]},
    {...report,metrics:[{...report.metrics![0],image:'sensitive-marker'}]},
    doc({...text,...extra}),doc({...text,rows:[]}),doc({type:'callout',text:'ok',html:'sensitive-marker'}),
    doc({type:'bars',items:[{label:'试用',value:0,...extra}]}),
    doc({type:'timeline',items:[{label:'五月',title:'启动',text:'试用',onload:'sensitive-marker'}]}),
    doc({type:'steps',items:Object.assign(['x'],extra)}),doc({type:'list',items:new Array(2)}),
    Object.assign(Object.create({hidden:'sensitive-marker'}),report),JSON.parse(JSON.stringify(report).replace('{"version"','{"__proto__":{},"version"')),
    Object.defineProperty({...report},'title',{get(){throw new Error('sensitive-marker');}}),
  ])assert.throws(()=>validateReportDocument(bad),(e:unknown)=>e instanceof Error&&!e.message.includes('sensitive-marker'));
});
test('tables require a nonempty header, full nonempty text cells and equal row widths',()=>{
  const makeTable=(headers:unknown,rows:unknown)=>doc({type:'table',headers,rows});
  for(const [headers,rows] of [
    [[],[[]]],[['项目'],[]],[['项目','预算'],[['启动费']]],[['项目'],[['启动费','1 万']]],
    [['项目','预算'],[['启动费','1 万'],['月费',' ']]],[['项目'],[[5]]],[[' '],[['x']]],
    [['项目'],[new Array(1)]],[['项目'],Array(101).fill(['x'])],[Array(11).fill('x'),[Array(11).fill('y')]],
  ])assert.throws(()=>validateReportDocument(makeTable(headers,rows)));
});
test('bars accept zero, decimals and finite numbers but reject coercions, infinities and negatives',()=>{
  for(const n of [0,0.5,Number.MAX_VALUE])assert.deepEqual(validateReportDocument(bars(n)),bars(n));
  for(const value of [-1,-0.01,NaN,Infinity,-Infinity,'2',null,true,{},[]])assert.throws(()=>validateReportDocument(bars(value)));
});
test('document-wide budgets bound many individually valid blocks and short cells',()=>{
  const short={title:'关键结果',blocks:Array(24).fill(text)};
  assert.throws(()=>validateReportDocument({...minimal,sections:Array(25).fill(short)}));
  assert.throws(()=>validateReportDocument(doc(...Array(25).fill(text))));
  assert.throws(()=>validateReportDocument({...minimal,sections:Array(6).fill(short)}),/120/);
  assert.throws(()=>validateReportDocument(doc(...Array(10).fill({type:'text',text:'量'.repeat(8000)}))),/总量/);
  const table={type:'table',headers:Array(10).fill('项目'),rows:Array(100).fill(Array(10).fill('有'))};
  assert.equal(validateReportDocument(doc(...Array(4).fill(table))).sections[0].blocks.length,4);
  assert.throws(()=>validateReportDocument(doc(...Array(5).fill(table))),/4000/);
});
