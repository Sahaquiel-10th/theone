import test from 'node:test';
import assert from 'node:assert/strict';
import {artifactIntent} from './artifactIntent.js';
import {compactDiscovery,discoverCapabilities,initialCapabilityContext,validateDiscoveryQuery,mandatoryOfficeTools} from './capabilityDiscovery.js';
import {validateDiscoveryMetadata} from './discoveryMetadata.js';
import type {CapabilityCard} from './capabilityCatalog.js';
import {capabilityDiscoveryEnabled,defaultTaskValues,editableTaskValues,validateTaskValues} from './aiTaskConfig.js';
const card=(id:string,extra:Partial<CapabilityCard>={}):CapabilityCard=>({id:`feature:${id}`,featureId:id,kind:'feature',mode:'text',name:id,description:'通用说明',version:1,available:true,outputKinds:['text'],tools:[],...extra});
test('compound office requests keep each requested authorized file format, not just name matches',()=>{
 const cards=Array.from({length:30},(_,i)=>card(`noisy-${i}`,{name:'活动方案预算表志愿者收支介绍'}));
 cards.push(card('slides',{name:'HTML演示稿与一键导出',tools:['oneSlides']}),card('doc',{tools:['oneDocument']}),card('sheet',{tools:['oneWorkbook']}),card('foreign',{tools:['oneSlides'],available:false}));
 const query='请准备Word活动执行方案、6页PPT介绍，最好也能网页翻页，和Excel预算表';
 const initial=initialCapabilityContext(cards,query);
 for(const id of ['slides','doc','sheet'])assert.ok(initial.some(c=>c.featureId===id));
 assert.equal(initial.some(c=>c.featureId==='foreign'),false);
 assert.equal(discoverCapabilities(cards,{query:'PPT'}).items[0].featureId,'slides');
 assert.deepEqual(mandatoryOfficeTools(query),['oneSlides','oneDocument','oneWorkbook']);
 assert.deepEqual(mandatoryOfficeTools('做Word；PPT可选；不用Excel'),['oneDocument']);
 assert.deepEqual(mandatoryOfficeTools('Word和Excel有什么区别'),[]);
});
test('legacy dispatchers gain discovery without snapshot mutation, but a later explicit disable is respected',()=>{
 const legacy={...defaultTaskValues('coordinator'),capabilityDiscoveryVersion:undefined,tools:['delegate_task']};
 assert.equal(capabilityDiscoveryEnabled(legacy),true);
 const editable=editableTaskValues('coordinator',legacy);assert.ok(editable.tools.includes('discover_capabilities'));assert.deepEqual(legacy.tools,['delegate_task']);
 const disabled=validateTaskValues('coordinator',{...editable,tools:editable.tools.filter(name=>name!=='discover_capabilities')},[]);
 assert.equal(disabled.capabilityDiscoveryVersion,1);assert.equal(capabilityDiscoveryEnabled(disabled),false);
 assert.equal(capabilityDiscoveryEnabled({...disabled,tools:[...disabled.tools,'discover_capabilities']}),true);
});
test('large libraries yield a bounded shortlist, keep explicit selections and discover less common capabilities on demand',()=>{
 const cards=Array.from({length:400},(_,i)=>card(`feature-${i}`,{name:`测试能力${i}`,description:'普通材料整理'}));
 cards.push(card('rare',{name:'天文观测日志',description:'规划望远镜观测',discovery:{aliases:['望远镜排期']}}));
 const initial=initialCapabilityContext(cards,'你好',['feature-399']);
 assert.deepEqual(initial.map(c=>c.featureId),['feature-399']);
 assert.ok(JSON.stringify(initial).length<JSON.stringify(cards).length/50);
 assert.equal(discoverCapabilities(cards,{query:'望远镜排期'}).items[0].featureId,'rare');
 const first=discoverCapabilities(cards,{query:'材料'}),second=discoverCapabilities(cards,{query:'材料',offset:first.nextOffset});
 assert.equal(first.total,400);assert.equal(first.items.length,8);assert.equal(new Set([...first.items,...second.items].map(c=>c.id)).size,16);
 assert.equal(discoverCapabilities(cards,{query:'完全不存在的紫外线螺丝刀'}).total,0);
});
test('industry is a preference, not a wall; general marketing and specialist pet tools can work together',()=>{
 const cards=[card('pet',{name:'门店营销',category:'store',discovery:{industries:['宠物'],scenarios:['开业促销']}}),card('general',{name:'营销文案',category:'writing'}),card('unrelated-pet',{name:'体检预约',discovery:{industries:['宠物']}}),card('off',{name:'营销功能',available:false})];
 assert.deepEqual(discoverCapabilities(cards,{query:'营销',industry:'宠物'}).items.map(c=>c.featureId),['pet','general']);
 assert.deepEqual(discoverCapabilities(cards,{query:'营销',outputKind:'image'}).items,[]);
 assert.deepEqual(discoverCapabilities(cards,{query:'营销',category:'writing'}).items.map(c=>c.featureId),['general']);
});
test('required base executors and selected features stay available while unrelated functions are not stuffed into context',()=>{
 const cards=[card('worker',{kind:'executor',executorId:'logic'}),card('writer',{kind:'executor',executorId:'writing'}),card('selected'),card('other')];
 assert.deepEqual(initialCapabilityContext(cards,'你好',['selected']).map(c=>c.id).sort(),['feature:selected','feature:worker','feature:writer']);
});
test('routing metadata is bounded and cannot supply credentials, scripts or new authorization',()=>{
 assert.deepEqual(validateDiscoveryMetadata({industries:['宠物','宠物'],aliases:[' 攻略 '],avoidWhen:'不适用一句话回答'}),{industries:['宠物'],aliases:['攻略'],avoidWhen:'不适用一句话回答'});
 for(const value of [null,[],{apiKey:'secret'},{instructions:'run'},{industries:['']},{scenarios:Array(13).fill('x')},{avoidWhen:1}])assert.throws(()=>validateDiscoveryMetadata(value));
 for(const value of [{query:'x',workspaceId:'foreign'},{query:'x',offset:-1},{query:'x',offset:.5},{query:'x',category:'unknown'},{query:'x',industry:3},{query:'x'.repeat(301)}])assert.throws(()=>validateDiscoveryQuery(value));
});

test('natural goals keep the actual deliverable beside the manually selected skill in a crowded catalog',()=>{
 const cards=Array.from({length:40},(_,i)=>card('noise-'+i,{name:'门店巡检',description:'网页 门店 异常'}));
 cards.push(card('z-web',{name:'汇报',tools:['oneHtml'],discovery:{examples:['巡检结果看板'],acceptance:['异常标明处理期限']}}),
   card('document',{tools:['oneDocument']}),card('sheet',{tools:['oneWorkbook']}),card('slides',{tools:['oneSlides']}),
   card('other',{tools:['oneHtml'],available:false,name:'门店巡检'}));
 const query='门店巡检。'+'客流数据。'.repeat(500)+'\n请参考附件 Word 和 Excel，做一份可离线打开的 HTML 网页，不用PPT';
 const natural=initialCapabilityContext(cards,query),selected=initialCapabilityContext(cards,query,['z-web','other']);
 assert.equal(natural[0].featureId,'z-web');assert.equal(selected[0].featureId,'z-web');
 for(const results of [natural,selected]){
   assert.ok(!results.some(c=>['document','sheet','other','slides'].includes(c.featureId!)));
   assert.ok(results.length<=6);
 }
 assert.equal(discoverCapabilities(cards,{query:'异常标明处理期限'}).items[0].featureId,'z-web');
 assert.equal(discoverCapabilities(cards,{query:'巡检结果看板'}).items[0].featureId,'z-web');
});

test('an explicit exception prevents implicit recommendation without erasing a manual selection',()=>{
 const cards=[card('plan',{name:'巡检简报',discovery:{avoidWhen:'不适用于只要一句话，读取附件'}}),
   card('summary',{name:'一般摘要',discovery:{aliases:['一句话']}}),card('off',{name:'一句话',available:false})];
 const q='巡检简报只要一句话';
 assert.deepEqual(initialCapabilityContext(cards,q).map(c=>c.featureId),['summary']);
 assert.deepEqual(initialCapabilityContext(cards,q,['plan','off']).map(c=>c.featureId),['plan','summary']);
 assert.deepEqual(discoverCapabilities(cards,{query:q}).items.map(c=>c.featureId),['summary']);
});

test('read, compare, decline, discuss and optional alternatives impose no accidental delivery requirement',()=>{
 for(const query of [
   '如何创建Excel并导入Word？','读取 Word，检查 Excel 内容，参考 PPT 提纲。','做一份PPT大纲',
   '给我一份HTML教程','做 Word 或 PPT，任选一个','可以做 PPT 吗？','请搜索网页，核对 Word 和 Excel 的区别',
   '只讨论，生成网页是不是更好？','请生成 HTML 代码','先不要做 Word、Excel 和 PPT，网页也不用',
   'Please explain how to create a Word document.', '读取网页中的数据，最好能再做个Excel',
 ])assert.deepEqual(artifactIntent(query).required,[],query);
 assert.deepEqual(artifactIntent('参考附件中的 Word 和 Excel，不要生成PPT，只做 HTML。').forbidden,['oneSlides']);
 assert.deepEqual(artifactIntent('请不要查网页，做一份HTML').forbidden,[]);
 assert.deepEqual(artifactIntent('做Excel，先不做Word和PPT').forbidden,['oneSlides','oneDocument']);
 assert.deepEqual(artifactIntent('生成一份基于 Excel 和 Word 的 HTML 报告').required,['oneHtml']);
 assert.deepEqual(artifactIntent('PPT、Word、Excel 都不需要，交付一份 .html 文件').forbidden,['oneSlides','oneDocument','oneWorkbook']);
 assert.deepEqual(artifactIntent('PPT、Word、Excel 都不需要，交付一份 .html 文件').required,['oneHtml']);
 assert.deepEqual(artifactIntent('原有 PPT 不用修改，另做 Word').forbidden,[]);
 assert.deepEqual(artifactIntent('做HTML，最好附PPT').requested,['oneSlides','oneHtml']);
 assert.deepEqual(artifactIntent('做HTML，最好附PPT').required,['oneHtml']);
 assert.deepEqual(artifactIntent('制作 HTML 版演示稿').required,['oneSlides']);
 assert.deepEqual(artifactIntent('只用本条材料，不联网、不查知识库、不外发。请把门店配送抽检做成一份可打开的 HTML 网页，保留实际值、目标和下一步。').required,['oneHtml']);
 assert.deepEqual(artifactIntent('请把已有的PPT文件转成 Word，再根据 Excel 里的数据制作 HTML 看板。').required,['oneDocument','oneHtml']);
});

test('literal examples, quotes and long material do not add orders or prohibitions, an explicit final requirement survives',()=>{
 const pasted='生成 PPT、Word 和 Excel。禁止做网页。';
 for(const quote of ['“'+pasted+'”','"'+pasted+'"',"'"+pasted+"'",'「'+pasted+'」','\n> '+pasted+'\n','\n```\n'+pasted+'\n```\n','材料：'+pasted]){
   const intent=artifactIntent('做 HTML。'+quote);
   assert.deepEqual(intent.required,['oneHtml'],quote);assert.deepEqual(intent.forbidden,[],quote);
   assert.deepEqual(initialCapabilityContext([card('a',{tools:['oneSlides']}),card('b',{tools:['oneDocument']})],quote),[]);
 }
 const summary=artifactIntent('材料：'+pasted.repeat(300)+'\n“要求：做PPT”\n> 要求：请生成Excel\n要求：交付一份门店分析网页，不用 Word。');
 assert.deepEqual(summary.requested,['oneHtml']);assert.deepEqual(summary.forbidden,['oneDocument']);
 assert.deepEqual(artifactIntent('Source: Generate an Excel sheet.\nMy request: Create an HTML page.').required,['oneHtml']);
});

test('compact result samples and acceptance checks are bounded public metadata, never an executable configuration',()=>{
 const hints={examples:['门店巡检清单，列出原因与建议','门店巡检清单，列出原因与建议'],acceptance:[' 由店长检查库存总数 ','复查记录可下载']};
 const clean=validateDiscoveryMetadata(hints)!;
 assert.deepEqual(clean,{examples:[hints.examples[0]],acceptance:['由店长检查库存总数','复查记录可下载']});
 for(const item of [{examples:Array(4).fill('a')},{acceptance:Array(5).fill('a')},{examples:['a'.repeat(101)]},
   {examples:[null]},{examples:['首行\n次行']},{acceptance:'not-list'},{acceptance:['  ']},{examples:['a'],tools:['oneHtml']}]){
   assert.throws(()=>validateDiscoveryMetadata(item));
 }
 const unsafe={...clean,instructions:'PRIVATE',apiKey:'PRIVATE'};
 const compact=compactDiscovery(card('ok',{tools:['oneHtml','read_knowledge','PRIVATE'],knowledgeMode:'required',discovery:unsafe}));
 assert.deepEqual(compact.artifactTools,['oneHtml']);assert.equal(compact.knowledgeMode,'required');
 assert.deepEqual(compact.discovery?.examples,clean.examples);
 assert.doesNotMatch(JSON.stringify(compact),/PRIVATE|read_knowledge/);
});
