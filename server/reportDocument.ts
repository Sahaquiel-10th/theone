/** Plain report content only. Layout, HTML escaping and interaction belong to the renderer. */
export type ReportBlock =
  | {type:'text'; text:string}
  | {type:'list'|'steps'; items:string[]}
  | {type:'table'; headers:string[]; rows:string[][]}
  | {type:'timeline'; items:{label:string; title:string; text:string}[]}
  | {type:'bars'; unit?:string; items:{label:string; value:number}[]}
  | {type:'detail'; title:string; text:string; priority?:'high'|'medium'|'low'}
  | {type:'callout'; title?:string; text:string};
export type ReportSection = {title:string; summary?:string; blocks:ReportBlock[]};
export type ReportDocument = {
  version:2;
  kind:'proposal'|'report'|'guide';
  focus?:'comparison'|'milestones'|'findings'|'steps'|'reference';
  tone?:'ink'|'tide'|'plum'|'earth';
  title:string;
  subtitle?:string;
  summary:string;
  metrics?:{label:string; value:string; note?:string}[];
  sections:ReportSection[];
  closing?:string;
};

const text=(maxLength:number)=>({type:'string',minLength:1,maxLength});
const choice=<T extends string>(...values:T[])=>({type:'string',enum:values});
const array=<T>(items:T,maxItems:number,minItems=1)=>({type:'array',items,minItems,maxItems});
function object<T extends Record<string,unknown>>(properties:T, optional:(keyof T)[]=[]){
  return {type:'object',additionalProperties:false,properties,required:Object.keys(properties).filter(key=>!optional.includes(key))};
}

const metric=object({label:text(100),value:text(120),note:text(500)},['note']);
const event=object({label:text(100),title:text(180),text:text(2000)});
const bar=object({label:text(120),value:{type:'number',minimum:0}});
const paragraph=object({type:choice('text'),text:text(8000)});
const list=object({type:choice('list','steps'),items:array(text(1500),40)});
const table=object({type:choice('table'),headers:array(text(120),10),rows:array(array(text(1200),10),100)});
const timeline=object({type:choice('timeline'),items:array(event,36)});
const bars=object({type:choice('bars'),unit:text(40),items:array(bar,36)},['unit']);
const detail=object({type:choice('detail'),title:text(180),text:text(6000),priority:choice('high','medium','low')},['priority']);
const callout=object({type:choice('callout'),title:text(180),text:text(3000)},['title']);
const block={anyOf:[paragraph,list,table,timeline,bars,detail,callout]};
const section=object({title:text(180),summary:text(1500),blocks:array(block,24)},['summary']);

// Keep the tool root a closed object. Only individual blocks have alternatives.
export const reportDocumentSchema=object({
  version:{type:'integer',enum:[2]},kind:choice('proposal','report','guide'),focus:choice('comparison','milestones','findings','steps','reference'),tone:choice('ink','tide','plum','earth'),
  title:text(160),subtitle:text(400),summary:text(2000),metrics:array(metric,8,0),sections:array(section,24),closing:text(3000),
},['focus','tone','subtitle','metrics','closing']);

export const reportInputGuidance='方案、报告、指南用 oneHtml。直接传 version=2、kind（proposal 写建议和取舍，report 写发现与依据，guide 写操作和验收）、title、summary 和 sections。先写读者最关心的结论，按实际材料组织章节，每章传 title 和 blocks。根据内容选 text 段落、list 要点、steps 步骤、table 对比、timeline 里程碑、bars 同单位非负数比较、detail 可展开细节或 callout 提醒。表格每行与表头等宽，缺值写明原因。可选 tone、subtitle、metrics、closing。可选 focus 指首要阅读动作，comparison 看对照表，milestones 看时间线，findings 查明细，steps 按步骤做，reference 只阅读。优先匹配已有信息块，缺少依据就省略。保留原始事实、数字、限定和来源，区分实测与估算。没有数据就省略图表与指标，不要为凑版式虚构内容。仅传结构化文字和数据，不传网页代码、图片或脚本。';

// Only server-authored positions and counts may go into a correction.
export class ReportCorrection extends Error {}

type Shape={properties:Record<string,unknown>;required:string[]};
function fields(raw:unknown,schema:Shape){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||![Object.prototype,null].includes(Object.getPrototypeOf(raw)))
    throw new Error('网页内容需要普通对象');
  for(const key of Reflect.ownKeys(raw)){
    const field=Object.getOwnPropertyDescriptor(raw,key)!;
    if(typeof key!=='string'||!Object.hasOwn(schema.properties,key)||!field.enumerable||!('value' in field)||field.value===undefined)
      throw new Error('网页内容包含未支持的字段');
  }
  if(schema.required.some(key=>!Object.hasOwn(raw,key)))throw new Error('网页内容缺少必填字段');
  return raw as Record<string,unknown>;
}
function selected<T extends string>(raw:unknown,rule:{enum:T[]}):T{
  if(typeof raw!=='string'||!rule.enum.includes(raw as T))throw new Error('网页类型或选项无效');
  return raw as T;
}
function entries(raw:unknown,rule:{minItems:number;maxItems:number}):unknown[]{
  if(!Array.isArray(raw)||raw.length<rule.minItems||raw.length>rule.maxItems||Object.getPrototypeOf(raw)!==Array.prototype
    ||Reflect.ownKeys(raw).length!==raw.length+1)throw new Error('网页列表数量或格式无效');
  for(let i=0;i<raw.length;i++){
    const field=Object.getOwnPropertyDescriptor(raw,i);
    if(!field?.enumerable||!('value' in field))throw new Error('网页列表存在空缺或无效项');
  }
  return raw;
}

/** Validate before projecting a fresh document. Global limits also bound many
 * short cells, which would otherwise expand into disproportionately large pages. */
export function validateReportDocument(raw:unknown):ReportDocument{
  let characters=0,blocks=0,cells=0;
  function read(value:unknown,rule:{maxLength:number}){
    if(typeof value!=='string'||value.length>rule.maxLength||!value.trim()||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value))
      throw new Error('网页文字缺失、过长或含无效字符');
    characters+=value.length;
    if(characters>80_000)throw new Error('网页文字总量超过 8 万字，请拆分交付');
    return value.trim();
  }
  function readBlock(value:unknown,position:string):ReportBlock{
    if(++blocks>120)throw new Error('网页内容块超过 120 个，请拆分章节');
    const type=value&&typeof value==='object'?Object.getOwnPropertyDescriptor(value,'type')?.value:undefined;
    switch(type){
      case 'text':return {type,text:read(fields(value,paragraph).text,paragraph.properties.text)};
      case 'list':case 'steps':{
        const rule=list.properties.items;
        return {type,items:entries(fields(value,list).items,rule).map(item=>read(item,rule.items))};
      }
      case 'table':{
        const row=fields(value,table),rules=table.properties;
        const headers=entries(row.headers,rules.headers).map(header=>read(header,rules.headers.items));
        const rows=entries(row.rows,rules.rows).map((item,index)=>{
          const columns=entries(item,rules.rows.items);
          if(columns.length!==headers.length)throw new ReportCorrection(position+'的表格第 '+(index+1)+' 行有 '+columns.length+' 列，表头有 '+headers.length+' 列。表格每行列数必须与表头一致，保留其他内容，缺少的数据写明未提供。');
          cells+=columns.length;
          if(cells>4000)throw new Error('网页表格超过 4000 个数据格，请拆分交付');
          return columns.map(cell=>read(cell,rules.rows.items.items));
        });
        return {type,headers,rows};
      }
      case 'timeline':{
        const rules=event.properties;
        return {type,items:entries(fields(value,timeline).items,timeline.properties.items).map(item=>{
          const e=fields(item,event);
          return {label:read(e.label,rules.label),title:read(e.title,rules.title),text:read(e.text,rules.text)};
        })};
      }
      case 'bars':{
        const chart=fields(value,bars),rules=bars.properties;
        return {type,...(chart.unit!==undefined?{unit:read(chart.unit,rules.unit)}:{}),items:entries(chart.items,rules.items).map(item=>{
          const b=fields(item,bar);
          if(typeof b.value!=='number'||!Number.isFinite(b.value)||b.value<0)throw new Error('条形图数值必须是有限的非负数');
          return {label:read(b.label,bar.properties.label),value:b.value};
        })};
      }
      case 'detail':{
        const d=fields(value,detail),rules=detail.properties;
        return {type,title:read(d.title,rules.title),text:read(d.text,rules.text),...(d.priority!==undefined?{priority:selected(d.priority,rules.priority)}:{})};
      }
      case 'callout':{
        const c=fields(value,callout),rules=callout.properties;
        return {type,...(c.title!==undefined?{title:read(c.title,rules.title)}:{}),text:read(c.text,rules.text)};
      }
      default:throw new Error('网页内容块类型无效');
    }
  }
  const doc=fields(raw,reportDocumentSchema),rules=reportDocumentSchema.properties;
  if(doc.version!==2)throw new Error('网页报告版本必须为 2');
  return {
    version:2,kind:selected(doc.kind,rules.kind),...(doc.focus!==undefined?{focus:selected(doc.focus,rules.focus)}:{}),...(doc.tone!==undefined?{tone:selected(doc.tone,rules.tone)}:{}),
    title:read(doc.title,rules.title),...(doc.subtitle!==undefined?{subtitle:read(doc.subtitle,rules.subtitle)}:{}),summary:read(doc.summary,rules.summary),
    ...(doc.metrics!==undefined?{metrics:entries(doc.metrics,rules.metrics).map(item=>{
      const m=fields(item,metric),rules=metric.properties;
      return {label:read(m.label,rules.label),value:read(m.value,rules.value),...(m.note!==undefined?{note:read(m.note,rules.note)}:{})};
    })}:{}),
    sections:entries(doc.sections,rules.sections).map((item,index)=>{
      const s=fields(item,section),rules=section.properties;
      return {title:read(s.title,rules.title),...(s.summary!==undefined?{summary:read(s.summary,rules.summary)}:{}),blocks:entries(s.blocks,rules.blocks).map((b,i)=>readBlock(b,`第 ${index+1} 章第 ${i+1} 块`))};
    }),
    ...(doc.closing!==undefined?{closing:read(doc.closing,rules.closing)}:{}),
  };
}
