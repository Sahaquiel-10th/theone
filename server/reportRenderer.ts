import {createHash} from 'node:crypto';
import {type ReportDocument, type ReportBlock, validateReportDocument} from './reportDocument.js';
import {escapeVisualText as e} from './visualDocument.js';
import {reportStyle} from './reportStyle.js';

// Kept separate from all document data. The same hash protects the download and private preview.
const actions = `(()=>{
  const all = sel => Array.from(document.querySelectorAll(sel));
  const details = all('main details');
  const toggle = document.querySelector('#expand');
  const filter = document.querySelector('#priority');
  const steps = all('.check input');
  const counter = document.querySelector('#counter');
  const reset = document.querySelector('#reset');
  const visible = () => details.filter(item => !item.hidden);
  const label = () => {
    if(toggle) toggle.textContent=visible().every(item => item.open) ? '全部收起' : '全部展开';
  };
  if(toggle) {
    toggle.onclick=()=>{
      const opened = visible().every(item => item.open);
      visible().forEach(item => item.open=!opened);
      label();
    };
    details.forEach(item => item.addEventListener('toggle', label));
  }
  if(filter) {
    const update = () => {
      details.forEach(item => item.hidden=!!filter.value && item.dataset.level!==filter.value);
      all('main section').forEach(section => {
        const hide=!section.querySelector('.blocks > :not([hidden])');
        section.hidden=hide;
        const link=document.querySelector('nav a[href="#'+section.id+'"]');
        if(link) link.hidden=hide;
      });
      document.querySelector('#matches').textContent=visible().length+' / '+details.length+' 条';
      label();
    };
    filter.onchange=update;
    update();
  }
  if(counter) {
    const update = () => {
      const n=steps.filter(input => input.checked).length;
      counter.textContent='已勾选 '+n+' / '+steps.length;
      reset.disabled=n===0;
    };
    steps.forEach(input => input.onchange=update);
    reset.onclick=()=>{steps.forEach(input => input.checked=false);update()};
    update();
  }
  const nav=document.querySelector('nav');
  if(nav) nav.addEventListener('click',event=>{
    const link=event.target.closest('a');
    if(!link)return;
    const target=document.getElementById(link.hash.slice(1));
    if(!target)return;
    event.preventDefault();
    target.focus({preventScroll:true});
    target.scrollIntoView();
  });
  let closed;
  window.addEventListener('beforeprint',()=>{
    closed ??= details.filter(item => !item.open);
    details.forEach(item=>item.open=true);
  });
  window.addEventListener('afterprint',()=>{
    closed?.forEach(item=>item.open=false);
    closed=undefined;
  });
  all('[data-js]').forEach(item => item.hidden=false);
  label();
})();`;
const hash = createHash('sha256').update(actions).digest('base64');
const policy = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'sha256-${hash}'; connect-src 'none'; base-uri 'none'; form-action 'none'`;
export const reportPageCsp = `sandbox allow-downloads allow-scripts; ${policy}; frame-ancestors 'self'`;

const priorities = {high:'高',medium:'中',low:'低'};
const defaults = {proposal:'ink',report:'tide',guide:'earth'};
const number = (index:number) => String(index + 1).padStart(2, '0');
function block(b:ReportBlock, kind:ReportDocument['kind'], section:string) {
  switch(b.type) {
    case 'text':return `<p>${e(b.text)}</p>`;
    case 'list':return `<ul>${b.items.map(item=>`<li>${e(item)}</li>`).join('')}</ul>`;
    case 'steps':return `<ol class="steps">${b.items.map((item,i)=>`<li><span aria-hidden="true">${number(i)}</span>${kind==='guide'?`<label class="check"><input type="checkbox" autocomplete="off"><span>${e(item)}</span></label>`:`<p>${e(item)}</p>`}</li>`).join('')}</ol>`;
    case 'timeline':return `<ol class="timeline">${b.items.map(item=>`<li><b>${e(item.label)}</b><div><h3>${e(item.title)}</h3><p>${e(item.text)}</p></div></li>`).join('')}</ol>`;
    case 'table':{
      const headers=b.headers.map(e);
      const head=headers.map(value=>`<th scope="col">${value}</th>`).join('');
      const rows=b.rows.map(row=>{
        const cells=row.map((cell,i)=>`<td data-label="${headers[i]}">${e(cell)}</td>`).join('');
        return `<tr>${cells}</tr>`;
      }).join('');
      const wide=headers.length>2?' wide':'';
      return `<div class="table${wide}" tabindex="0" role="region" aria-label="${section}数据表"><table><thead><tr>${head}</tr></thead><tbody>${rows}</tbody></table></div>`;
    }
    case 'bars':{
      const max=Math.max(...b.items.map(item=>item.value));
      return `<figure>${b.items.map(item=>`<div><span>${e(item.label)}</span><strong>${item.value}${e(b.unit||'')}</strong><i style="width:${max>0?item.value/max*100:0}%"></i></div>`).join('')}</figure>`;
    }
    case 'detail':{
      const level=b.priority?priorities[b.priority]+'优先级':'';
      const title=level && b.title.startsWith(level) && /^\s*[｜|：:·—-]/.test(b.title.slice(level.length))
        ? b.title.slice(level.length).replace(/^\s*[｜|：:·—-]\s*/,'').trim() : b.title;
      const badge=level && title ? `<small>${level}</small>` : '';
      return `<details data-level="${b.priority||'other'}"><summary>${badge}<strong>${e(title||b.title)}</strong></summary><p>${e(b.text)}</p></details>`;
    }
    case 'callout':return `<aside>${b.title?`<h3>${e(b.title)}</h3>`:''}<p>${e(b.text)}</p></aside>`;
  }
}

function controls(doc:ReportDocument) {
  const blocks=doc.sections.flatMap(s=>s.blocks);
  const details=blocks.filter((b): b is Extract<ReportBlock,{type:'detail'}>=>b.type==='detail');
  const levels = Object.entries({...priorities,other:'未分级'}).filter(([level])=>details.some(b=>(b.priority||'other')===level));
  const filter = levels.length>1 ? `<label>优先级 <select id="priority" autocomplete="off"><option value="">全部</option>${levels.map(([key,value])=>`<option value="${key}">${value}</option>`).join('')}</select></label><span id="matches" role="status"></span>` : '';
  const check = doc.kind==='guide' && blocks.some(b=>b.type==='steps') ? '<span id="counter" role="status"></span><span>仅本次打开有效</span><button id="reset" type="button">清空勾选</button>' : '';
  const toggle = details.length>1 ? '<button id="expand" type="button">全部展开</button>' : '';
  return check || toggle ? `<div class="actions" hidden data-js>${check}${filter}${toggle}</div>` : '';
}

export function renderReportPage(input:ReportDocument,image?:string) {
  const doc=validateReportDocument(input);
  const {kind,sections}=doc;
  const title=e(doc.title);
  const parts=title.split('｜');
  const heading=parts.length===2 && parts[0].length<=14 && parts[0].trim() && parts[1].trim()
    ? `<span class="subject">${parts[0]}</span>${parts[1]}` : title;
  const cover=image && /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image) ? `<img src="${image}" alt="">` : '';
  const metrics=doc.metrics?.length ? `<dl>${doc.metrics.map(item=>`<div><dt>${e(item.label)}</dt><dd>${e(item.value)}</dd>${item.note?`<dd class="note">${e(item.note)}</dd>`:''}</div>`).join('')}</dl>` : '';
  const index=sections.length>1 ? `<nav aria-label="章节">${sections.map((s,i)=>`<a href="#s${i}"><span>${number(i)}</span>${e(s.title)}</a>`).join('')}</nav>` : '';
  // Keep controls alongside their content if only one chapter is interactive.
  // When a filter spans chapters it must remain outside any hideable section.
  const actionsHtml=controls(doc);
  const interactive=sections.filter(s=>s.blocks.some(b=>b.type==='detail'||(kind==='guide'&&b.type==='steps')));
  const local=interactive.length===1 ? interactive[0] : undefined;
  const content=sections.map((s,i)=>{
    const marker=sections.length>1 ? `<span aria-hidden="true">${number(i)}</span>` : '';
    const abstract=s.summary ? `<p class="abstract">${e(s.summary)}</p>` : '';
    const body=s.blocks.map(b=>block(b,kind,e(s.title))).join('');
    return `<section tabindex="-1" id="s${i}">
      <div class="heading">${marker}<h2>${e(s.title)}</h2></div>
      <div class="body">${abstract}${local===s?actionsHtml:''}<div class="blocks">${body}</div></div>
    </section>`;
  }).join('');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>${reportStyle}</style></head>
<body class="${kind} ${doc.tone||defaults[kind]}"><header><div class="wrap"><div class="intro"><h1>${heading}</h1>${doc.subtitle?`<p class="sub">${e(doc.subtitle)}</p>`:''}<p class="lead">${e(doc.summary)}</p></div>${metrics}${cover}</div></header>
<div class="wrap layout">${index}<main>${local?'':actionsHtml}${content}${doc.closing?`<footer>${e(doc.closing)}</footer>`:''}</main></div><script>${actions}</script></body></html>`;
}
