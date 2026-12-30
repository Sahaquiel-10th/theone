import assert from 'node:assert/strict';
import test from 'node:test';
import JSZip from 'jszip';
import mammoth from 'mammoth';
import {MIME} from './officeXml.js';
import {createReplyWord} from './wordReplyDocument.js';

async function readback(markdown:string){
  const file=await createReplyWord(markdown);
  assert.equal(file.mime,MIME.docx);
  const zip=await JSZip.loadAsync(file.bytes,{checkCRC32:true});
  const part=async(path:string)=>zip.file(path)!.async('string');
  const body=await part('word/document.xml');
  const rels=await part('word/_rels/document.xml.rels');
  const {value:html,messages}=await mammoth.convertToHtml({buffer:file.bytes},{externalFileAccess:false});
  assert.deepEqual(messages,[]);
  return {file,zip,body,rels,html};
}

test('procurement reply yields real Word table cells, repeat headers, links, lists and the final caveat in order',async()=>{
  const result=await readback([
    '# 采购清单',
    '',
    '**核对范围**：项目 A & B。',
    '',
    '| 名称 | 单价 | 小计 | 购买链接 |',
    '| --- | ---: | ---: | --- |',
    '| A\\|B 型<br>两件 | | | [淘宝检索](https://s.taobao.com/search?q=蓝色&sort=price) |',
    '| "件" 2 | | | [供应商][shop] |',
    '',
    '## 采购须知',
    '',
    '1. 与卖家核对',
    '2. 询价',
    '',
    '- [x] 已收清单',
    '- [ ] 待报价',
    '',
    '原文件的单价和小计均为空白，以卖家正式报价为准。',
    '',
    '[shop]: http://shop.example/products?q=32&size=m',
  ].join('\n'));
  const {file,body,rels,html,zip}=result;
  assert.equal(file.name,'采购清单.docx');
  assert.match(body,/<w:tblHeader\/>/);
  assert.equal(body.match(/<w:tc>/g)?.length,12);
  assert.match(html,/^<h1>采购清单<\/h1>.*<strong>核对范围<\/strong>.*A &amp; B.*<table>.*<th>.*单价/);
  assert.match(html,/<td><p>A\|B 型<br \/>两件<\/p><\/td><td><\/td><td><\/td><td><p><a href="https:\/\/s\.taobao\.com\/search\?q=%E8%93%9D%E8%89%B2&amp;sort=price">淘宝检索<\/a>/);
  assert.match(html,/<\/table><h2>采购须知<\/h2><ol><li>与卖家核对<\/li><li>询价<\/li><\/ol><ul>.*☑ 已收清单.*☐ 待报价.*<\/ul><p>原文件的单价和小计均为空白，以卖家正式报价为准。<\/p>$/);
  assert.match(rels,/Target="http:\/\/shop\.example\/products\?q=32&amp;size=m" TargetMode="External"/);
  assert.equal(body.match(/<w:hyperlink /g)?.length,2);
  assert.match(await zip.file('word/numbering.xml')!.async('string'),/decimal.*bullet/);
});

test('long wide checklists stay editable and complete, including the last link and following paragraph',async()=>{
  const lines=Array.from({length:256},(_,n)=>`| 项目${n} | 配件 | 😀 | ${n+1} | 件 | | | [查看](https://shop.example/p/${n}) |`);
  const {body,rels,html}=await readback([
    '| 名称 | 分类 | 型号 | 数量 | 单位 | 单价 | 金额 | 链接 |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...lines,'','核价后再采购。'
  ].join('\n'));
  assert.equal(body.match(/<w:tr>/g)?.length,257);
  assert.equal(body.match(/<w:tc>/g)?.length,257*8);
  assert.match(body,/w:orient="landscape"/);
  assert.equal(rels.match(/TargetMode="External"/g)?.length,256);
  assert.equal(html.match(/<a href=/g)?.length,256);
  assert.equal(html.match(/😀/gu)?.length,256);
  assert.match(html,/项目0<.*项目255<.*😀.*https:\/\/shop.example\/p\/255.*<\/table><p>核价后再采购。<\/p>$/);
});

test('plain text, code, blank rows and extra table cells survive XML escaping and Word readback',async()=>{
  const {file,body,html}=await readback([
    'x < 8 && y > 9。\n下一行', '',
    '普通链接 https://example.org/buy?a=1&b=2', '',
    '~~~xml','<w:fldSimple w:instr="do-not-execute"/>','~~~','',
    '| A | B |','| --- | --- |','|   |   |','| 甲 | 乙 | 额外内容 |','| 最后 |','',
    '结论。'
  ].join('\n'));
  assert.equal(file.name,'对话回复.docx');
  assert.match(html,/x &lt; 8 &amp;&amp; y &gt; 9。<br \/>下一行/);
  assert.match(html,/<a href="https:\/\/example.org\/buy\?a=1&amp;b=2">/);
  assert.match(html,/&lt;w:fldSimple.*额外内容.*最后.*结论。/);
  assert.doesNotMatch(body,/<w:fldSimple/);
  assert.equal(body.match(/<w:tc>/g)?.length,12);
});

test('only reviewed HTTP(S) links are clickable, never external media, file links, fields or scripts',async()=>{
  const {rels,body,html,zip}=await readback([
    '[脚本](javascript:alert%281%29) [文件](file:///C:/test.txt) [命令](cmd:test) [数据](data:text/html,hello)',
    '[协议相对](//share.invalid/x) [用户凭证](https://a:b@example.org/x) [本地](../test.docx)',
    '',
    '![示意图](https://images.invalid/track.jpg) [好链接](https://safe.example/product?a=1&b=2)',
    '',
    '<img src="https://images.invalid/raw.jpg">',
  ].join('\n'));
  assert.equal(rels.match(/TargetMode="External"/g)?.length,1);
  assert.equal(body.match(/<w:hyperlink /g)?.length,1);
  assert.doesNotMatch(rels,/images.invalid|share.invalid|javascript|cmd:|file:|a:b@|data:|test\.docx/i);
  assert.doesNotMatch(body,/<w:(drawing|fldSimple|object|altChunk)|<img/);
  assert.doesNotMatch(Object.keys(zip.files).join(','),/media|macro|embeddings/i);
  assert.match(html,/脚本.*文件.*命令.*数据.*协议相对.*用户凭证.*本地.*示意图.*好链接/);
});

test('over-limit input fails as a whole, with no partial document',async()=>{
  await assert.rejects(createReplyWord('  \n\t'),/正文/);
  await assert.rejects(createReplyWord('A\0B'),/字符/);
  for(const content of ['x'.repeat(200_001),'> '.repeat(36)+'正文','- '.repeat(500)+'正文','行\n'.repeat(6001),'x|'.repeat(21)+'\n'+'---|'.repeat(21)]){
    await assert.rejects(createReplyWord(content),/分段导出/);
  }
});

test('bare Chinese URLs keep sentence punctuation outside links while explicit targets remain untouched',async()=>{
  const {html,rels}=await readback('购买 https://shop.example/x。\n\n[官方](https://shop.example/y。)');
  assert.match(html,/href="https:\/\/shop.example\/x">https:\/\/shop.example\/x<\/a>。/);
  assert.match(rels,/shop.example\/y%E3%80%82/);
});
