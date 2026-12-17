import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {DiscoveryMetadataEditor} from './DiscoveryMetadataEditor';

test('released result hints retain punctuation, separate examples and checks, and respect a locked editor',()=>{
  const html=renderToStaticMarkup(createElement(DiscoveryMetadataEditor,{
    disabled:true,onChange:()=>{},
    value:{aliases:['开业准备'],examples:['门店巡检，分店汇报','表格、清单'],acceptance:['逐项注明依据，合计可核对']}
  }));
  assert.match(html,/开业准备/);
  assert.match(html,/aria-label="成果样例"[^>]*>门店巡检，分店汇报\n表格、清单<\/textarea>/);
  assert.match(html,/aria-label="验收标准"[^>]*>逐项注明依据，合计可核对<\/textarea>/);
  assert.equal((html.match(/disabled=""/g)??[]).length,6);
  assert.match(html,/请勿填写客户资料/);
});

test('when a draft exceeds a limit the editor retains the input and explains how to fix it',()=>{
  const html=renderToStaticMarkup(createElement(DiscoveryMetadataEditor,{
    onChange:()=>{},value:{examples:['一','二','三','四'],acceptance:['第一条','长'.repeat(101)]}
  }));
  assert.match(html,/请精简到 3 条以内/);
  assert.match(html,/第 2 条超过 100 字，请缩短/);
  assert.equal((html.match(/aria-invalid="true"/g)??[]).length,2);
  assert.ok(html.includes('长'.repeat(101)));
});
