'use strict';
const XLSX = require('xlsx');
const JSZip = require('jszip');
const {parse} = require('csv-parse/sync');

// Limits reject the entire job, never sampling rows or silently dropping sheets.
const maxColumns=256, maxCells=400000, maxRows=60000;
class Problem extends Error {}
function fail(code){throw new Problem(code);}
const normalize=value=>String(value).normalize('NFKC').toLowerCase().replace(/\s+/gu,'');
const col=index=>XLSX.utils.encode_col(index);

// Check actual decompressed bytes, even for an archive with dishonest metadata.
// SheetJS may coerce a missing cached formula value to zero, so reject that
// case in the source XML before the worksheet reader gets to it.
async function validateArchive(bytes){
  const archive=await JSZip.loadAsync(bytes),files=Object.values(archive.files).filter(f=>!f.dir);
  if(files.length>1500)fail('large');
  if(!archive.file('xl/workbook.xml'))fail('parse');
  let expanded=0;
  for(const file of files){
    const sheet=/^xl\/worksheets\/[^/]+\.xml$/i.test(file.name);
    const chunks=[];
    await new Promise((resolve,reject)=>{
      const stream=file.nodeStream();
      stream.on('data',chunk=>{
        expanded+=chunk.length;
        if(expanded>40*1024*1024){stream.pause();reject(new Problem('large'));return;}
        if(sheet)chunks.push(chunk);
      });
      stream.on('error',reject);
      stream.on('end',resolve);
    });
    if(sheet){
      const xml=Buffer.concat(chunks).toString('utf8');
      if(/<(?:\w+:)?f[\s/>]/.test(xml)){
        for(const cell of xml.split(/<(?:\w+:)?c[\s>]/)){
          if(/<(?:\w+:)?f[\s/>]/.test(cell)&&!/<(?:\w+:)?v(?:\s[^>]*)?>[^<]+</.test(cell))fail('formula');
        }
      }
    }
  }
}

function columnsFor(header){
  const names=new Set();
  return header.map((value,i)=>{
    const name=value==null||value===''?'列 '+col(i):String(value);
    let label=name;
    for(let n=2;names.has(label);n++)label=name+' ('+n+')';
    names.add(label);
    return label;
  });
}

const field=/^(姓名|名字|名称|联系人|客户|公司|单位|机构|企业|部门|职位|岗位|职务|行业|地区|地址|电话|手机|邮箱|微信|备注|编号|序号|金额|日期|姓|名|组织|序列|联系人姓名|联系人电话|手机号|手机号码|公司名称|电子邮件|邮箱地址|name|first.?name|last.?name|phone|email|company|notes?|id)$/i;
const identifier=/电话|手机|号码|编号|证号|证件|编码|邮编|工号|卡号|账号|微信|电话簿|phone|mobile|number|code/i;
function headers(rows,width,words){
  const first=rows[0].values;
  const likelyFields=values=>values.filter(v=>field.test(normalize(v))).length;
  // A merged single-cell title can precede a conventional header.
  const title=first.filter(Boolean).length===1&&rows[1]&&likelyFields(rows[1].values)>1;
  const data=first.some(v=>typeof v!=='string'||/@|\d{5,}/.test(v)||words.some(t=>normalize(v).includes(t.key)));
  const missing=!title&&!likelyFields(first)&&data;
  const fields=missing?[]:rows[title?1:0].values;
  return {labels:columnsFor(Array.from({length:width},(_,i)=>fields[i])),start:missing?0:title?2:1};
}

function collect({mode,terms,deduplicate}){
  const words=mode==='filter'?terms.map(term=>({key:normalize(term),label:term.trim()})):[];
  if(mode==='filter'&&(!words.length||words.length>150||words.some(t=>!t.key||t.key.length>100)))fail('filter');
  const fields=[],records=[];
  let scanned=0,duplicates=0,matched=0,sheets=0,totalCells=0,formulas=0,unheaded=0;
  function sheet(name,rows,width){
    sheets++;
    if(!rows.length)return;
    if(width>maxColumns||rows.length>maxRows||(totalCells+=rows.length*width)>maxCells)fail('large');
    const {labels,start}=headers(rows,width,words);
    if(!start)unheaded++;
    const indexes=labels.map(label=>{
      if(!fields.includes(label))fields.push(label);
      return fields.indexOf(label);
    });
    if(fields.length>maxColumns)fail('large');
    const seen=new Set();
    for(let r=start;r<rows.length;r++){
      const {line,values}=rows[r];
      if(++scanned>maxRows)fail('large');
      for(let i=0;i<values.length;i++){
        if(typeof values[i]==='number'&&identifier.test(labels[i]))values[i]=String(values[i]);
      }
      if(deduplicate){
        const key=JSON.stringify(Array.from({length:width},(_,i)=>values[i]===''?null:values[i]??null));
        if(seen.has(key)){duplicates++;continue;}
        seen.add(key);
      }
      const reasons=[];
      const mapped=[];
      for(let i=0;i<values.length;i++){
        const value=values[i];
        if(value==null||value==='')continue;
        mapped[indexes[i]]=value;
        if(words.length){
          const text=normalize(value);
          const matches=words.filter(term=>text.includes(term.key)).map(term=>term.label);
          if(matches.length)reasons.push(col(i)+'列·'+matches.join('、'));
        }
      }
      if(reasons.length)matched++;
      records.push({name,line,mapped,reason:reasons.join('；')});
    }
  }
  function excel(name,ws){
    if(!ws)fail('parse');
    const rows=new Map();
    let width=0;
    for(const address of Object.keys(ws)){
      if(address.startsWith('!'))continue;
      const cell=ws[address];
      if(cell.f||cell.F){
        if(cell.v==null||cell.t==='e')fail('formula');
        formulas++;
      }
      const {r,c}=XLSX.utils.decode_cell(address);
      if(!Number.isSafeInteger(r)||r<0||!Number.isSafeInteger(c)||c<0)fail('parse');
      if(cell.t==='z'||cell.v==null)continue;
      // Preserve exact ordinary numbers and literal phone strings. Formatted
      // identifiers and dates retain their visible zero padding / date format.
      const formatted=cell.t==='n'&&cell.z&&cell.w&&(XLSX.SSF.is_date(cell.z)||/0{2,}/.test(cell.z.split('.')[0]));
      const value=cell.t==='e'?(cell.w||'#ERROR!'):formatted?cell.w:cell.v;
      const cleaned=typeof value==='string'?value.trim():value;
      if(cleaned==='')continue;
      if(c>=maxColumns||rows.size>maxRows)fail('large');
      if(!rows.has(r))rows.set(r,[]);
      rows.get(r)[c]=cleaned;
      width=Math.max(width,c+1);
    }
    sheet(name,Array.from(rows,([i,values])=>({line:i+1,values})).sort((a,b)=>a.line-b.line),width);
  }
  function csv(bytes){
    const text=new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    const first=text.split(/\r?\n/,1)[0];
    const delimiter=first.includes(',')?',':first.includes('\t')?'\t':first.includes(';')?';':',';
    const rows=[];
    let width=0;
    parse(text,{delimiter,relax_column_count:true,max_record_size:1000000,on_record:(row,info)=>{
      const values=row.map(v=>v.trim());
      if(values.some(Boolean)){
        rows.push({line:info.records,values});
        width=Math.max(width,values.length);
        if(rows.length>maxRows||rows.length*width>maxCells||width>maxColumns)fail('large');
      }
      return null;
    }});
    sheet('CSV',rows,width);
  }
  function finish(){
    if(!records.length)fail('empty');
    if((records.length+matched)*(fields.length+3)>maxCells*2)fail('large');
    const summary=[
      '已读取 '+sheets+' 个工作表，逐行检查 '+scanned+' 条记录，清理首尾空白并跳过空行。',
      deduplicate?'同一工作表内整行相同才去重，移除 '+duplicates+' 条，保留 '+records.length+' 条。':'保留全部 '+records.length+' 条记录，未去重。',
      mode==='filter'?'筛选命中 '+matched+' 条。只按各列中的关键词匹配，不代表已核实职业或任职关系。'+(matched?'':'可以换一个关键词再筛选。'):'',
      '按原工作表、原行号可回查，原件未修改。',
      unheaded?'有 '+unheaded+' 个工作表未识别出表头，已保留首行并补列名。':'',
      formulas?'有 '+formulas+' 个公式单元格按原文件已保存的值导出，未重新计算。':'',
    ].join('');
    return {summary,bytes:write(fields,records,mode)};
  }
  return {excel,csv,finish};
}

function write(fields,records,mode){
  const book=XLSX.utils.book_new();
  const outputs=[];
  function append(name,filter){
    const rows=[columnsFor(['原工作表','原行号',...(filter?['命中依据']:[]),...fields])];
    for(const row of records){
      if(filter&&!row.reason)continue;
      rows.push([row.name,row.line,...(filter?[row.reason]:[]),...row.mapped]);
    }
    const widths=rows[0].map(()=>9);
    for(const row of rows)row.forEach((v,i)=>{
      if(v==null)return;
      const text=String(v);
      if(text.length>32767)fail('write');
      widths[i]=Math.max(widths[i],Math.min(48,text.slice(0,48).replace(/[^\x00-\x7F]/g,'xx').length+3));
    });
    // Rebuild data-only worksheets; never activate formula-like strings, links
    // or macros imported from untrusted contact data.
    const ws=XLSX.utils.aoa_to_sheet(rows);
    ws['!autofilter']={ref:ws['!ref']};
    ws['!cols']=widths.map(wch=>({wch}));
    XLSX.utils.book_append_sheet(book,ws,name);
    outputs.push({name,rows});
  }
  if(mode==='filter')append('筛选结果',true);
  append('整理全表',false);
  const bytes=XLSX.write(book,{type:'buffer',bookType:'xlsx',compression:true});
  if(bytes.length>25*1024*1024)fail('write');
  const check=XLSX.read(bytes,{type:'buffer',cellFormula:true,cellHTML:false,cellText:false});
  for(const {name,rows} of outputs){
    const sheet=check.Sheets[name];
    if(!sheet||XLSX.utils.decode_range(sheet['!ref']).e.r+1!==rows.length)fail('verify');
    rows.forEach((row,r)=>row.forEach((value,c)=>{
      if(value==null)return;
      const cell=sheet[XLSX.utils.encode_cell({r,c})];
      if(cell?.v!==value||cell.f)fail('verify');
    }));
  }
  return bytes;
}

process.once('message',async({extension,bytes,plan})=>{
  let stage='parse';
  try{
    const output=collect(plan);
    if(extension==='.csv')output.csv(bytes);
    else{
      if(extension==='.xlsx')await validateArchive(bytes);
      else if(![0xd0,0x09].includes(bytes[0]))fail('type');
      const workbook=XLSX.read(bytes,{type:'buffer',cellFormula:true,cellNF:true,cellHTML:false,sheetStubs:true,nodim:true,WTF:true});
      if(!workbook.SheetNames.length)fail('parse');
      for(const name of workbook.SheetNames)output.excel(name,workbook.Sheets[name]);
    }
    stage='write';
    process.send(output.finish());
  }catch(error){
    // Do not forward library messages, stacks or raw cells to the server.
    process.send({error:error instanceof Problem?error.message:stage});
  }
});
