import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {examples,exampleDraft} from './industryExamplesData';
import {previewForFile} from './LocalProposalDelivery';
test('industry handoffs use a new draft without example amounts or permissions',()=>{
 for(const item of examples){
  const html=readFileSync(new URL('../public/industry-examples/'+item.id+'.html',import.meta.url),'utf8');
  const css=readFileSync(new URL('../public/industry-examples/'+item.id+'.css',import.meta.url),'utf8');
  assert.ok(html.includes('<h1>')&&css.includes('@media print'));
  assert.doesNotMatch(html,/<script|https?:|<iframe/);
  const input=exampleDraft(item,'本次是新项目');
  assert.match(input,/本次是新项目/);assert.match(input,/只用这次/);
  assert.doesNotMatch(input,/梧桐|4,800|西窗|41,800|河岸换书日|08:30/);
 }
});
test('the open button accepts only the exact local path and loopback preview token',()=>{
 const path='ONE-提案-0123456789abcdef.html';
 const address='http://127.0.0.1:7100/'+'a'.repeat(32)+'/'+encodeURIComponent(path);
 assert.equal(previewForFile(address,path),true);
 for(const url of [address+'?other',address+'#wrong',address.replace('127.0.0.1','example.invalid'),address.replace('0123','3333')])
  assert.equal(previewForFile(url,path),false);
});
