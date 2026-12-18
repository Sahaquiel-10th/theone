import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {TradeReport} from './TradeReport';
import type {Selection,Watch} from './tradeDesk';
import assert from 'node:assert/strict';
import test from 'node:test';
import {candidates, type MarketId, type ProductId} from './tradeEvidence';
import {comparison, demoWatch, outreach, parseWatch, products, publicResearch, watchText} from './tradeDesk';
import {decodeIndustryDirectory, emptyIndustryDirectory, encodeIndustryDirectory} from './industryWorkspaceState';

function researchBrief(selection:Selection,watch:Watch,period:number) {
  return renderToStaticMarkup(createElement(TradeReport,{selection,watch,period}));
}

test('each market has distinct catalogue sources and no facts are substituted across products',()=>{
  for(const market of ['de','uk'] as MarketId[]){
    assert.equal(candidates[market].length,3);
    for(const product of Object.keys(products) as ProductId[]){
      const selection={product,market}, watch=demoWatch(selection);
      assert.equal(watch.rounds.length,4);
      const summary=researchBrief(selection,watch,3);
      assert.match(summary,/模拟价格/);
      for(const c of candidates[market]){
        const entry=c.catalog[product];
        assert.equal(new URL(entry.url).protocol,'https:');
        assert.equal(new Set(Object.values(c.catalog).map(row=>row.url)).size,3);
        assert.ok(summary.includes(entry.url.replaceAll('&','&amp;'))&&summary.includes(entry.fact));
        const letter=outreach(selection,c);
        assert.ok(letter.includes(c.name)&&letter.includes(products[product].spec));
        for(const prompt of [publicResearch(selection),publicResearch(selection,c)]) {
          assert.match(prompt,/联网查找/);
          assert.ok(!prompt.includes(products[product].model));
          assert.doesNotMatch(prompt,/https?:|@|[£€]/);
        }
      }
    }
  }
});
test('paste, append and re-compare stable SKU prices without mixing in the demo series',()=>{
  const raw='日期,A,B,C\r\n2026-11-30,50,60,70\r\n2026-12-10,55,90,70';
  const source=parseWatch(raw);
  const updated=parseWatch(watchText(source)+'\n2026-12-15\t55\t45\t69.60');
  assert.equal(updated.sample,false);
  assert.equal(comparison(updated,1).changes[1].trend,'+50.0%');
  assert.equal(comparison(updated,2).changes[1].trend,'−50.0%');
  assert.equal(comparison(updated,2).changes[0].trend,'持平');
  const brief=researchBrief({market:'de',product:'kettle'},updated,1);
  assert.match(brief,/手动录入/);
  assert.match(brief,/€60<\/td><td>€90/);
  assert.doesNotMatch(brief,/2026-12-15|模拟价格|卧室款/);
  assert.equal(source.rounds.length,2);
});
test('unknown dates, duplicate labels, invalid prices and missing history fail explicitly',()=>{
  const data='日期,A,B,C\n2026-11-20,10,20,30\n2026-11-21,10,20,30';
  for(const row of ['','2026-11-20,1,2,3','2026-11-31,1,2,3','2026-11-22,10,,30','2026-11-22,0,2,3','2026-11-23,1,2,-1','2026-11-25,1,2,NaN'])
    assert.throws(()=>parseWatch(data.replace('2026-11-21,10,20,30',row)));
  assert.throws(()=>parseWatch(data.replace('A,B,C','A,B,A')));
});
test('trade category and location round trip only under the same directory owner',()=>{
  const state={...emptyIndustryDirectory(),workspace:'trade',category:'trade'} as const;
  const value=encodeIndustryDirectory(state,'owner:company');
  assert.deepEqual(decodeIndustryDirectory(value,'owner:company'),state);
  assert.deepEqual(decodeIndustryDirectory(value,'owner:another'),emptyIndustryDirectory());
});

test('the printable report treats user-provided labels as text',()=>{
  const watch=parseWatch('日期,<script>bad()</script>,B,C\n2026-11-01,1,2,3\n2026-12-02,2,3,5');
  const page=researchBrief({product:'air',market:'uk'},watch,1);
  assert.doesNotMatch(page,/<script>/);
  assert.match(page,/&lt;script&gt;/);
});

test('public research handoff accepts the default model but preserves a restored draft and files',async()=>{
  const {readFileSync}=await import('node:fs');
  const main=readFileSync(new URL('./main.tsx',import.meta.url),'utf8');
  const block=main.slice(main.indexOf('onResearch={demo.enabled'),main.indexOf('onOpenWorkspace={openIndustryPage}'));
  assert.match(block,/!canSearch/);
  assert.match(block,/currentDraftRef.current.attachments.length.*currentDraftRef.current.content.*boundTask.*draftModelOverride/);
  assert.match(block,/putDraft\(text,''\)/);
  assert.doesNotMatch(block,/draftModelId|sendMessage|\.submit\(/);
});
