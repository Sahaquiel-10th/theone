import JSZip from 'jszip';
import {xml,prolog,obj,str,filename,MIME,type OfficeFile} from './officeXml.js';
export async function createWord(raw:unknown):Promise<OfficeFile>{
 const d=obj(raw,['title','subtitle','style','sections']);str(d.title,100);if(d.subtitle!==undefined)str(d.subtitle,300,true);if(!['business','manual'].includes(d.style)||!Array.isArray(d.sections)||!d.sections.length||d.sections.length>40)throw new Error('文档需1–40个章节及商务/手册风格');let total=0;
 const para=(text:string,style='Normal')=>`<w:p><w:pPr><w:pStyle w:val="${style}"/></w:pPr><w:r><w:t xml:space="preserve">${xml(text)}</w:t></w:r></w:p>`;
 const sections=d.sections.map((item:any)=>{const s=obj(item,['heading','paragraphs','table','source']);str(s.heading,100);if(!Array.isArray(s.paragraphs)||s.paragraphs.length>30)throw new Error('章节需段落数组，每章最多30段');s.paragraphs.forEach((p:unknown)=>{str(p,5000);total+=(p as string).length;});if(s.source!==undefined)str(s.source,500,true);let table='';
  if(s.table!==undefined){if(!Array.isArray(s.table)||s.table.length<1||s.table.length>100||!Array.isArray(s.table[0])||s.table[0].length<1||s.table[0].length>8)throw new Error('文档表格最多100行8列');const n=s.table[0].length;table=`<w:tbl><w:tblPr><w:tblW w:w="0" w:type="auto"/><w:tblBorders>${['top','left','bottom','right','insideH','insideV'].map(k=>`<w:${k} w:val="single" w:sz="4" w:color="CCD6DD"/>`).join('')}</w:tblBorders></w:tblPr><w:tblGrid>${Array.from({length:n},()=>`<w:gridCol w:w="${Math.floor(9000/n)}"/>`).join('')}</w:tblGrid>${s.table.map((row:unknown,i:number)=>{if(!Array.isArray(row)||row.length!==n)throw new Error('表格列数不一致');return `<w:tr>${i===0?'<w:trPr><w:tblHeader/></w:trPr>':''}${row.map(v=>{str(v,500,true);total+=v.length;return `<w:tc><w:tcPr><w:tcW w:w="${Math.floor(9000/n)}" w:type="dxa"/>${i?'':'<w:shd w:fill="EAF0F4"/>'}</w:tcPr>${para(v)}</w:tc>`;}).join('')}</w:tr>`;}).join('')}</w:tbl>`;}
  return para(s.heading,'Heading1')+s.paragraphs.map((p:string)=>para(p)).join('')+table+(s.source?para('依据：'+s.source,'Source'):'');
 }).join('');if(total>80000)throw new Error('文档正文超过8万字，请拆分');
 // The contents list is readable immediately; Word's TOC field can be updated after editing.
 const contents=para('目录','Heading1')+d.sections.map((s:any)=>para(s.heading,'Contents')).join('');
 return packWord(d.title,`${para(d.title,'Title')}${d.subtitle?para(d.subtitle,'Subtitle'):''}${contents}${sections}`,{style:d.style});
}
export type WordList={ordered:boolean;start:number;depth:number};

/** Only takes XML built by our OOXML renderers. Never pass Markdown or user XML as body. */
export async function packWord(title:string,body:string,options:{
 style?:'business'|'manual';links?:readonly string[];lists?:readonly WordList[];landscape?:boolean;verify?:boolean;
}={}):Promise<OfficeFile>{
 const {links=[],lists=[],landscape=false}=options;
 const ns='http://schemas.openxmlformats.org',z=new JSZip();
 z.file('[Content_Types].xml',`${prolog}<Types xmlns="${ns}/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/settings.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.settings+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/>${lists.length?'<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>':''}</Types>`);
 const rel=(id:string,type:string,target:string)=>`<Relationship Id="${id}" Type="${ns}/officeDocument/2006/relationships/${type}" Target="${target}"/>`,rels=(s:string)=>`${prolog}<Relationships xmlns="${ns}/package/2006/relationships">${s}</Relationships>`;
 const hyperlinks=links.map((url,i)=>{
  if(!/^https?:\/\//i.test(url))throw new Error('文档中的链接地址不可用');
  return `<Relationship Id="link${i+1}" Type="${ns}/officeDocument/2006/relationships/hyperlink" Target="${xml(url)}" TargetMode="External"/>`;
 }).join('');
 const listRel=lists.length?rel('numbering','numbering','numbering.xml'):'';
 z.file('_rels/.rels',rels(rel('document','officeDocument','word/document.xml')));z.file('word/_rels/document.xml.rels',rels(rel('styles','styles','styles.xml')+rel('settings','settings','settings.xml')+rel('footer','footer','footer1.xml')+listRel+hyperlinks));
 const wns=`xmlns:w="${ns}/wordprocessingml/2006/main" xmlns:r="${ns}/officeDocument/2006/relationships"`;
 if(lists.length){
  const abstracts=lists.map(({ordered,start,depth},i)=>{
   const left=450*(depth+1);
   return `<w:abstractNum w:abstractNumId="${i}"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0"><w:start w:val="${start}"/><w:numFmt w:val="${ordered?'decimal':'bullet'}"/><w:lvlText w:val="${ordered?'%1.':'•'}"/><w:lvlJc w:val="left"/><w:pPr><w:tabs><w:tab w:val="num" w:pos="${left}"/></w:tabs><w:ind w:left="${left}" w:hanging="400"/></w:pPr></w:lvl></w:abstractNum>`;
  }).join('');
  const instances=lists.map((_,i)=>`<w:num w:numId="${i+1}"><w:abstractNumId w:val="${i}"/></w:num>`).join('');
  z.file('word/numbering.xml',`${prolog}<w:numbering ${wns}>${abstracts}${instances}</w:numbering>`);
 }
 const page=landscape?'<w:pgSz w:w="16838" w:h="11906" w:orient="landscape"/>':'<w:pgSz w:w="11906" w:h="16838"/>';
 // Pre-encode before JSZip chunks text. A chunk boundary can otherwise split
 // the two UTF-16 halves of an emoji and silently corrupt long documents.
 z.file('word/document.xml',Buffer.from(`${prolog}<w:document ${wns}><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="footer"/>${page}<w:pgMar w:top="1360" w:right="1250" w:bottom="1360" w:left="1250" w:header="600" w:footer="600"/></w:sectPr></w:body></w:document>`));
 const headings=[2,3,4,5,6].map(level=>
  `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Heading1"/><w:pPr><w:outlineLvl w:val="${level-1}"/></w:pPr><w:rPr><w:sz w:val="${level===2?26:24}"/></w:rPr></w:style>`).join('');
 z.file('word/styles.xml',`${prolog}<w:styles ${wns}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:eastAsia="等线"/><w:sz w:val="22"/><w:lang w:val="zh-CN"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="140" w:line="360" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:spacing w:after="360"/></w:pPr><w:rPr><w:b/><w:color w:val="183B56"/><w:sz w:val="44"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Subtitle"><w:name w:val="Subtitle"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="586575"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="320" w:after="160"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="183B56"/><w:sz w:val="${options.style==='manual'?30:28}"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Contents"><w:name w:val="Contents"/><w:basedOn w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Source"><w:name w:val="Source"/><w:basedOn w:val="Normal"/><w:rPr><w:color w:val="586575"/><w:sz w:val="18"/></w:rPr></w:style>${headings}</w:styles>`);
 z.file('word/settings.xml',`${prolog}<w:settings ${wns}><w:updateFields w:val="true"/></w:settings>`);
 z.file('word/footer1.xml',`${prolog}<w:ftr ${wns}><w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:t>第 </w:t></w:r><w:fldSimple w:instr="PAGE"/><w:r><w:t> 页</w:t></w:r></w:p></w:ftr>`);
 const bytes=await z.generateAsync({type:'nodebuffer',compression:'DEFLATE'});
 if(options.verify){
  const saved=await JSZip.loadAsync(bytes);
  for(const part of ['word/document.xml','word/_rels/document.xml.rels',...(lists.length?['word/numbering.xml']:[])]){
   const value=await saved.file(part)?.async('nodebuffer');
   if(!value||!value.equals(await z.file(part)!.async('nodebuffer')))throw new Error('Word 文件回读未通过，请重新导出。');
  }
 }
 return {name:filename(title,'.docx'),bytes,mime:MIME.docx};
}
