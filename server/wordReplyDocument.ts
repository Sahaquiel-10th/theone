import {fromMarkdown} from 'mdast-util-from-markdown';
import {gfmFromMarkdown} from 'mdast-util-gfm';
import {gfm} from 'micromark-extension-gfm';
import type {RootContent,Table} from 'mdast';
import {packWord,type WordList} from './officeDocument.js';
import {xml,type OfficeFile} from './officeXml.js';

const tooComplex=()=>new Error('回复过长或结构过于复杂，请分段导出 Word。');
const invalidXml=/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff\ud800-\udfff]/u;
function run(value:string,format=''){
  if(invalidXml.test(value))throw new Error('回复包含 Word 不支持的字符，请去掉后再导出。');
  const text=xml(value).replace(/\r\n?|\n|\t/g,c=>c==='\t'?'</w:t><w:tab/><w:t xml:space="preserve">':'</w:t><w:br/><w:t xml:space="preserve">');
  return `<w:r>${format?'<w:rPr>'+format+'</w:rPr>':''}<w:t xml:space="preserve">${text}</w:t></w:r>`;
}
function paragraph(runs:string,props=''){
  return '<w:p>'+(props?'<w:pPr>'+props+'</w:pPr>':'')+runs+'</w:p>';
}
function plain(node:RootContent):string{
  if('children' in node)return node.children.map(plain).join('');
  if('value' in node)return node.value;
  if('alt' in node)return node.alt||'图片';
  return node.type==='footnoteReference'?'[^'+(node.label||node.identifier)+']':'';
}
function headingFilename(title:string){
  const clean=Array.from(title.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]/g,'').trim()).slice(0,40).join('').replace(/[. ]+$/,'');
  return !clean||/^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(clean)?'对话回复':clean;
}
function safeLink(raw:string|undefined){
  if(!raw||!/^https?:\/\/[^/]/i.test(raw)||/[\\\s\x00-\x1f\x7f]/.test(raw))return;
  let url:URL;
  try{url=new URL(raw);}catch{return;}
  if(!url.hostname||url.username||url.password)return;
  if(url.href.length>8192)throw tooComplex();
  return url.href;
}

// Keep real cell boundaries even for ragged rows. A short row gets empty
// cells, while a row wider than its header never loses trailing values.
function tableXml(table:Table,n:number,page:number,render:(nodes:RootContent[],format?:string)=>string){
  const weights=Array.from({length:n},(_,col)=>{
    const size=Math.max(...table.children.map(row=>row.children[col]?plain(row.children[col]).length:0));
    return Math.max(4,Math.min(15,Math.ceil(Math.sqrt(size)*2)));
  });
  const total=weights.reduce((a,b)=>a+b,0);
  const widths=weights.map(weight=>Math.floor(page*weight/total));
  const borders=['top','left','bottom','right','insideH','insideV'].map(edge=>`<w:${edge} w:val="single" w:sz="4" w:color="C6D5E0"/>`).join('');
  const grid=widths.map(width=>`<w:gridCol w:w="${width}"/>`).join('');
  const rows=table.children.map((row,i)=>{
    const cells=widths.map((width,col)=>{
      const runs=render(row.children[col]?.children??[],i?'':'<w:b/>');
      const fill=!i?'DDEAF3':i%2?'FFFFFF':'F2F6F9';
      const align=table.align?.[col]||'left';
      const para=paragraph(runs,`<w:spacing w:before="60" w:after="60" w:line="280" w:lineRule="auto"/><w:jc w:val="${align}"/>`);
      return `<w:tc><w:tcPr><w:tcW w:w="${width}" w:type="dxa"/><w:shd w:val="clear" w:fill="${fill}"/></w:tcPr>${para}</w:tc>`;
    }).join('');
    return '<w:tr>'+(i?'':'<w:trPr><w:tblHeader/></w:trPr>')+cells+'</w:tr>';
  }).join('');
  return `<w:tbl><w:tblPr><w:tblW w:w="${page}" w:type="dxa"/><w:tblBorders>${borders}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rows}</w:tbl>`;
}

/** Render the confirmed reply in its original order. No tool or model call,
 * HTML import, image fetch, template or macro is involved. */
export async function createReplyWord(content:string):Promise<OfficeFile>{
  if(typeof content!=='string'||!content.trim())throw new Error('这条回复没有可导出的正文。');
  if(content.length>200_000)throw tooComplex();
  if(invalidXml.test(content))throw new Error('回复包含 Word 不支持的字符，请去掉后再导出。');
  // Bound container nesting before the Markdown parser allocates its stack.
  if(content.split(/\r\n?|\n/).length>6000||/^[ \t]*(?:(?:>[ \t]*|(?:[-+*]|\d{1,9}[.)])[ \t]+)){32}/m.test(content)||
    (content.match(/[|*_~`[\]]/g)?.length??0)>30_000)throw tooComplex();
  const root=fromMarkdown(content,{extensions:[gfm()],mdastExtensions:[gfmFromMarkdown()]});
  const definitions=new Map<string,string>(),columns=new Map<Table,number>();
  let count=0,cells=0,landscape=false,title='';
  function inspect(node:RootContent,depth=0){
    if(++count>48_000||depth>32)throw tooComplex();
    if(node.type==='definition'&&!definitions.has(node.identifier))definitions.set(node.identifier,node.url);
    if(node.type==='table'){
      const width=Math.max(...node.children.map(row=>row.children.length));
      cells+=width*node.children.length;
      if(width>20||cells>16_000)throw tooComplex();
      columns.set(node,width);
      if(width>6)landscape=true;
    }
    if('children' in node)for(const child of node.children)inspect(child,depth+1);
    if(!title&&node.type==='heading')title=plain(node);
  }
  for(const node of root.children)inspect(node);
  const links=new Map<string,number>(),lists:WordList[]=[];
  let linkCount=0,linkChars=0;
  function inline(nodes:RootContent[],format=''):string{
    return nodes.map(node=>{
      switch(node.type){
        case 'break':return '<w:r><w:br/></w:r>';
        case 'html':return /^<br\s*\/?>$/i.test(node.value)?'<w:r><w:br/></w:r>':run(node.value,format);
        case 'strong':return inline(node.children,format.includes('<w:b/>')?format:format+'<w:b/>');
        case 'emphasis':return inline(node.children,format+'<w:i/>');
        case 'delete':return inline(node.children,format+'<w:strike/>');
        case 'inlineCode':return run(node.value,'<w:rFonts w:ascii="Consolas"/>'+format);
        case 'link':
        case 'linkReference':{
          const raw=node.type==='link'?node.url:definitions.get(node.identifier);
          // GFM's bare-URL extension can absorb Chinese sentence punctuation.
          // Preserve explicit Markdown targets exactly, including punctuation.
          const first=node.children[0];
          const bare=node.type==='link'&&first?.type==='text'&&node.children.length===1&&
            node.position&&node.position.start.offset===first.position?.start.offset;
          const suffix=bare?first.value.match(/[。，；！？、]+$/u)?.[0]??'':'';
          const target=safeLink(suffix?raw?.slice(0,-suffix.length):raw);
          if(!target)return inline(node.children,format);
          linkChars+=target.length;
          if(++linkCount>4000||linkChars>1_000_000)throw tooComplex();
          const id=links.get(target)??links.size+1;
          links.set(target,id);
          const style=format+'<w:color w:val="1167A9"/><w:u w:val="single"/>';
          const label=bare&&suffix?run(first.value.slice(0,-suffix.length),style):inline(node.children,style)||run(target,style);
          return `<w:hyperlink r:id="link${id}">${label}</w:hyperlink>`+(suffix?run(suffix,format):'');
        }
        default:return run(plain(node),format);
      }
    }).join('');
  }
  function block(node:RootContent,depth=0,prefix='',props=''):string{
    switch(node.type){
      case 'definition':return '';
      case 'paragraph':return paragraph(prefix+inline(node.children),props);
      case 'heading':return paragraph(prefix+inline(node.children),`<w:pStyle w:val="Heading${node.depth}"/>`+props);
      case 'code':return paragraph(prefix+run(node.value,'<w:rFonts w:ascii="Consolas"/>'),props);
      case 'thematicBreak':return paragraph(prefix,'<w:pBdr><w:bottom w:val="single" w:sz="6" w:color="C6D5E0"/></w:pBdr>'+props);
      case 'table':return tableXml(node,columns.get(node)!,landscape?14300:9400,inline);
      case 'blockquote':return node.children.map(child=>block(child,depth,'','<w:ind w:left="450"/>')).join('');
      case 'footnoteDefinition':return paragraph(run('[^'+(node.label||node.identifier)+'] '))+node.children.map(child=>block(child,depth)).join('');
      case 'list':{
        if(depth>8||lists.length>=500)throw tooComplex();
        const id=lists.push({ordered:!!node.ordered,start:node.start??1,depth});
        const numbering=`<w:numPr><w:ilvl w:val="0"/><w:numId w:val="${id}"/></w:numPr>`;
        return node.children.map(item=>{
          const mark=item.checked==null?'':run(item.checked?'☑ ':'☐ ');
          const [first,...rest]=item.children;
          const primary=first?.type==='paragraph'||first?.type==='heading'||first?.type==='code';
          const initial=primary?block(first,depth+1,mark,numbering):paragraph(mark,numbering);
          return initial+(primary?rest:item.children).map(child=>block(child,depth+1,'',`<w:ind w:left="${450*(depth+1)}"/>`)).join('');
        }).join('');
      }
      default:return paragraph(prefix+inline([node]),props);
    }
  }
  // Adjacent tables are merged on opening in Word unless a paragraph separates them.
  const body=root.children.map((node,i)=>(node.type==='table'&&root.children[i-1]?.type==='table'?'<w:p/>':'')+block(node)).join('');
  if(!body)throw new Error('这条回复没有可导出的正文。');
  if(Buffer.byteLength(body)>10*1024*1024)throw tooComplex();
  return packWord(headingFilename(title),body,{links:[...links.keys()],lists,landscape,verify:true});
}
