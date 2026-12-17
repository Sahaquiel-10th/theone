import type {ReportDocument,ReportBlock} from './reportDocument.js';
import {escapeVisualText as e} from './visualDocument.js';

type Focus=NonNullable<ReportDocument['focus']>;
type Table=Extract<ReportBlock,{type:'table'}>;
type Timeline=Extract<ReportBlock,{type:'timeline'}>;
type Detail=Extract<ReportBlock,{type:'detail'}>;
type Target={id:string;block:ReportBlock};
export const blockId=(section:number,index:number)=>`part-${section}-${index}`;

const defaults:Record<ReportDocument['kind'],Focus[]>={
  proposal:['comparison','milestones','findings'],
  report:['findings','comparison','milestones'],
  guide:['steps','findings','milestones','comparison'],
};

// The preview never truncates data or compares unrelated numbers. Only show
// complete, compact cells from a single column, in the original row order.
function comparisonPreview(b:Table,id:string){
  const labels=b.rows.map(row=>row[0]);
  if(labels.length>5||labels.some(name=>name.length>24)||new Set(labels).size!==labels.length)return '';
  const columns=b.headers.map((title,i)=>({title,i})).filter(({title,i})=>i>0&&title.length<=18&&b.rows.every(row=>row[i].length<=24));
  const column=columns.find(c=>/预算|费用|支出|报价|投入|价格|金额/.test(c.title))??columns[0];
  if(!column)return '';
  return `<div class="comparison"><div><b>${e(b.headers[0])}</b><b>${e(column.title)}</b></div>${b.rows.map((row,i)=>
    `<a href="#${id}-r${i}"><span>${e(row[0])}</span><strong>${e(row[column.i])}</strong></a>`).join('')}</div>`;
}
function milestonesPreview(b:Timeline,id:string){
  if(b.items.length>5||b.items.some(item=>item.label.length>18||item.title.length>30))return '';
  return `<div class="milestones">${b.items.map((item,i)=>`<a href="#${id}-m${i}"><span>${e(item.label)}</span><strong>${e(item.title)}</strong></a>`).join('')}</div>`;
}

/** A reading preference is a hint. Fall back to real material if the
 * corresponding block does not exist. Nothing changes the author's order. */
export function planReading(doc:ReportDocument) {
  const targets:Target[]=doc.sections.flatMap((s,i)=>s.blocks.map((block,j)=>({id:blockId(i,j),block})));
  const table=targets.find(t=>t.block.type==='table'&&t.block.rows.length>1&&t.block.headers.length>1);
  const milestones=targets.find(t=>t.block.type==='timeline'&&t.block.items.length>1);
  const steps=targets.find(t=>t.block.type==='steps');
  const details=targets.filter((t):t is {block:Detail;id:string}=>t.block.type==='detail');
  const high=details.filter(t=>t.block.priority==='high');
  const available={comparison:table,milestones,steps,findings:details.length>1,reference:true};
  const order:Focus[]=doc.focus?[doc.focus,...defaults[doc.kind]]:defaults[doc.kind];
  const focus=order.find(key=>available[key])??'reference';
  const jumps:string[]=[];
  let preview='';
  if(focus==='comparison'&&table?.block.type==='table'){
    preview=comparisonPreview(table.block,table.id);
    jumps.push(`<a href="#${table.id}">查看完整对照表</a>`);
  }
  if(focus==='milestones'&&milestones?.block.type==='timeline'){
    preview=milestonesPreview(milestones.block,milestones.id);
    jumps.push(`<a href="#${milestones.id}">查看阶段安排</a>`);
  }
  if(focus==='steps'&&steps){
    jumps.push(`<a href="#${steps.id}" id="next-step">${doc.kind==='guide'?'开始核对':'查看步骤'}</a>`);
  }
  if(focus==='findings'&&doc.kind!=='guide'){
    if(high.length)jumps.push(`<a href="#${high[0].id}" data-priority="high">先看高优先级 · ${high.length} 条</a>`);
    if(high.length!==details.length)jumps.push(`<a href="#${details[0].id}" data-priority="">查看全部明细 · ${details.length} 条</a>`);
    if(table)jumps.push(`<a href="#${table.id}">核对数据表</a>`);
  }
  if(focus!=='reference'&&doc.kind==='guide'&&details.length>1){
    jumps.push(`<select id="situation" aria-label="按现场情况查找" autocomplete="off" hidden data-js><option value="">按情况查找</option>${details.map(t=>
      `<option value="${t.id}">${e(t.block.title)}</option>`).join('')}</select>`);
  }
  if(focus!=='reference'&&doc.kind==='proposal'&&milestones&&focus!=='milestones')
    jumps.push(`<a href="#${milestones.id}">查看排期</a>`);
  const links=jumps.length?`<div class="shortcuts">${jumps.join('')}</div>`:'';
  return {focus,preview,links};
}

// The links above are all server-generated fragments. Broken links must not
// reach the file store, and scripts never parse text as commands.
export function checkReadingTargets(html:string){
  const targets=new Set<string>();
  for(const match of html.matchAll(/ id="([^"]+)"/g)){
    if(targets.has(match[1]))throw new Error('网页存在重复的定位标记，尚未保存。');
    targets.add(match[1]);
  }
  for(const match of html.matchAll(/(?:href="#|<option value="part-)([^"]+)"/g)){
    const id=match[0].startsWith('<option')?'part-'+match[1]:match[1];
    if(!targets.has(id))throw new Error('网页有无法定位的章节，尚未保存。');
  }
}
