import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import XLSX from 'xlsx';
import {processSpreadsheet,SpreadsheetProcessingError,type SheetPlan} from './spreadsheetProcessing.js';

const plan:SheetPlan={mode:'filter',terms:['银行','证券','ABC'],deduplicate:false};
async function uploaded(bytes:Buffer,extension:string,run:(file:{originalName:string;size:number;storagePath:string})=>Promise<void>){
  const dir=await mkdtemp(join(tmpdir(),'one-sheet-'));
  const storagePath=join(dir,'source');
  try{
    await writeFile(storagePath,bytes);
    await run({originalName:'通讯录.'+extension,storagePath,size:bytes.length});
    assert.ok(bytes.equals(await readFile(storagePath)),'the source must not be rewritten');
  }finally{await rm(dir,{recursive:true,force:true});}
}
const rows=(book:XLSX.WorkBook,name:string)=>XLSX.utils.sheet_to_json<Record<string,unknown>>(book.Sheets[name]);
function workbook(sheets:Record<string,XLSX.WorkSheet>,bookType:'xlsx'|'biff8'='xlsx'){
  const book=XLSX.utils.book_new();
  for(const [name,sheet] of Object.entries(sheets))XLSX.utils.book_append_sheet(book,sheet,name);
  return XLSX.write(book,{bookType,type:'buffer',compression:true}) as Buffer;
}
test('a large directory uses every sheet and returns late hits, evidence and original row numbers',async()=>{
  const first=XLSX.utils.aoa_to_sheet([
    ['姓名','单位','手机','备注'],...Array.from({length:3200},(_,i)=>['合成用户'+i,'制造企业','010000000'+i,'合成通讯录数据']),
    [],[' 尾部用户 ','合成银 行',12345678,'=1+1'],
  ]);
  first.C3203.z='0000000000';
  const second=XLSX.utils.aoa_to_sheet([
    ['单位','姓名','备注','备注'],['证券公司','另一个用户','0123','第二个备注'],['Ａ ｂＣ','合成联系人','','+123'],
  ]);
  await uploaded(workbook({分区一:first,分区二:second}),'xlsx',async file=>{
    const result=await processSpreadsheet(file,plan),book=XLSX.read(result.bytes,{cellFormula:true});
    assert.equal(rows(book,'整理全表').length,3203);
    assert.deepEqual(rows(book,'筛选结果').map(row=>[row.原工作表,row.原行号,row.姓名,row.命中依据]),[
      ['分区一',3203,'尾部用户','B列·银行'],['分区二',2,'另一个用户','A列·证券'],['分区二',3,'合成联系人','A列·ABC'],
    ]);
    const hits=rows(book,'筛选结果');
    assert.equal(hits[0].手机,'0012345678');
    assert.equal(hits[0].备注,'=1+1');
    assert.equal(hits[1]['备注 (2)'],'第二个备注');
    assert.ok(book.Sheets['筛选结果']['!autofilter']);
    assert.match(result.summary,/3203.*命中 3 条.*关键词/);
    assert.doesNotMatch(result.summary,/合成|尾部用户|0123/);
  });
});

test('CSV stays literal and only exact rows after trimming are removed on request',async()=>{
  const bytes=Buffer.from('\ufeff姓名,手机,单位,备注\n 同名 ,0012345,银行,"内容,换行\n下一行"\n同名,0012345,银行,"内容,换行\n下一行"\n\n同名,0098765,银行,=HYPERLINK(1)');
  await uploaded(bytes,'csv',async file=>{
    const raw=await processSpreadsheet(file,plan);
    assert.equal(rows(XLSX.read(raw.bytes),'筛选结果').length,3);
    const result=await processSpreadsheet(file,{mode:'clean',deduplicate:true,terms:[]});
    const book=XLSX.read(result.bytes);
    assert.deepEqual(book.SheetNames,['整理全表']);
    const data=rows(book,'整理全表');
    assert.deepEqual(data.map(r=>r.手机),['0012345','0098765']);
    assert.equal(data[0].备注,'内容,换行\n下一行');
    assert.equal(data[1].备注,'=HYPERLINK(1)');
    assert.equal(book.Sheets['整理全表'].F3.f,undefined);
    assert.match(result.summary,/移除 1 条/);
  });
});

test('old XLS with no match still produces a header-only results page and the full numeric data',async()=>{
  await uploaded(workbook({资料:XLSX.utils.aoa_to_sheet([['姓名','金额'],['合成人员',123.4]])},'biff8'),'xls',async file=>{
    const result=await processSpreadsheet(file,plan),book=XLSX.read(result.bytes);
    assert.equal(rows(book,'筛选结果').length,0);
    assert.equal(book.Sheets['筛选结果'].C1.v,'命中依据');
    assert.equal(rows(book,'整理全表')[0].金额,123.4);
    assert.match(result.summary,/命中 0 条/);
  });
});

test('cached formula values are exported without executable formulas; missing caches stop the entire job',async()=>{
  const sheet=XLSX.utils.aoa_to_sheet([['姓名','单位','金额'],['模拟人员','银行',42]]);
  sheet.C2.f='40+2';
  await uploaded(workbook({资料:sheet}),'xlsx',async file=>{
    const result=await processSpreadsheet(file,plan);
    const book=XLSX.read(result.bytes);
    assert.equal(book.Sheets['整理全表'].E2.v,42);
    assert.equal(book.Sheets['整理全表'].E2.f,undefined);
    assert.match(result.summary,/未重新计算/);
  });
  sheet.C2={t:'n',f:'40+2'};
  await uploaded(workbook({资料:sheet}),'xlsx',async file=>{
    await assert.rejects(processSpreadsheet(file,plan),/公式/);
  });
});

test('missing headers, wrong file sizes, damaged or oversized input never leak original cells or paths',async()=>{
  await uploaded(Buffer.from('没有表头,银行,000112\n第二位,企业,00543'),'csv',async file=>{
    const result=await processSpreadsheet(file,plan);
    assert.equal(rows(XLSX.read(result.bytes),'筛选结果')[0].原行号,1);
    await assert.rejects(processSpreadsheet({...file,size:1},plan),/重新上传/);
    await assert.rejects(processSpreadsheet({...file,size:100*1024*1024},plan),/上限/);
    await assert.rejects(processSpreadsheet({...file,originalName:'敏感标记.xlsx'},plan),err=>
      err instanceof SpreadsheetProcessingError&&/解析/.test(err.message)&&!/敏感标记|没有表头|000112|source/.test(err.message));
  });
});
