type Reading={width:number;media:string;heading:boolean;overflow:number;anchors:number;broken:number;needsReview:string[];quoted:number};
type Lane={id:string;source:string;pages:Reading[];blocked:number;htmlHash:string;cssHash:string|null};
type Comparison={sourceHash:string;inputs:string;results:Lane[]};

/** All dynamic fields are constants, numeric counts or digests from the local
 * harness. The report never executes, imports or interpolates sample HTML. */
export function reviewPage({sourceHash,inputs,results}:Comparison){
 const cards=results.map(({id})=>`<section>
  <header><strong>提案 ${id}</strong><a href="${id}.pdf" target="_blank" rel="noopener">打开 A4 预览 ↗</a></header>
  <a class="image" href="${id}-1280.png" target="_blank" rel="noopener" data-lane="${id}"><img alt="提案 ${id} 截图" src="${id}-1280.png"></a>
  <fieldset><legend>提案 ${id} · 评审记录</legend>
    <label>第一眼能看懂推荐方案吗
      <select name="${id}-decision"><option value="">尚未观察</option><option>能</option><option>需要寻找</option><option>无法判断</option></select>
    </label>
    <label>核对数字与职责后，是否可以交付
      <select name="${id}-approval"><option value="">尚未观察</option><option>可以</option><option>还要修改</option><option>需要重做</option></select>
    </label>
    <div class="counts">
      <label>修改轮次<input type="number" name="${id}-rounds" min="0" placeholder="未知"></label>
      <label>改动项数<input type="number" name="${id}-changes" min="0" placeholder="未知"></label>
      <label>耗时（分钟）<input type="number" name="${id}-minutes" min="0" step="0.1" placeholder="未知"></label>
    </div>
    <label>最影响交付的具体问题<textarea rows="2" maxlength="500" name="${id}-note" placeholder="只写合成案例的观察，不填客户数据"></textarea></label>
  </fieldset>
 </section>`).join('');
 const rows=results.flatMap(lane=>lane.pages.map(p=>`<tr><th>${lane.id}</th><td>${p.media==='print'?'打印':p.width+' px'}</td>
   <td>${p.heading?'有':'缺少'}</td><td>${p.overflow} px</td><td>${p.broken} / ${p.anchors}</td><td>${p.quoted} / 3</td><td>${p.needsReview.join('、')||'未见缺项'}</td></tr>`)).join('');
 return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src 'self' file:; script-src 'unsafe-inline'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">
 <title>ONE · 午休的四十五分钟 · 同题评审</title>
 <style>
 *{box-sizing:border-box}body{margin:0;background:#f5f3eb;color:#213533;font:16px/1.62 -apple-system,'PingFang SC',sans-serif}
 main{max-width:1550px;margin:auto;padding:3vw 4vw 48px}h1{font-size:clamp(25px,3vw,48px);line-height:1.24;margin:.3em 0}
 h2{font-size:22px;margin:1.5em 0 .4em}p{margin:.35em 0 .7em}small,legend{font-weight:bold;color:#326655}
 nav,header,.tools{display:flex;gap:12px;justify-content:space-between;flex-wrap:wrap;align-items:center;margin:12px 0}
 a{color:#175348;text-underline-offset:4px}button,select,input,textarea{font:inherit;border-radius:6px;padding:7px 10px;border:1px solid #bfc8be;background:white;color:inherit}
 button,summary{cursor:pointer}button[aria-pressed=true],button[type=submit]{background:#1c463b;color:white}
 button:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:3px solid #b15420;outline-offset:3px}
 .pair{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:3%}
 .image{display:block;height:65vh;overflow:auto;border:1px solid #c2c8bc;background:#e0e5dd;cursor:zoom-in}
 img{display:block;width:100%;max-width:100%;height:auto;margin:auto}
 fieldset{min-width:0;padding:18px 0;border:none;border-top:1px solid #bfc8be;margin:20px 0 0}
 label{display:block;font-size:15px;margin:0 0 12px}label>*{display:block;margin:5px 0;width:100%}
 .counts{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
 details{margin:20px 0;padding:16px;background:white;overflow-wrap:anywhere}.scroll{overflow:auto}
 table{width:100%;border-collapse:collapse;text-align:left;font-size:14px;white-space:nowrap}
 td,th{padding:8px 12px;border-bottom:1px solid #d7dcd2}code{overflow-wrap:anywhere}
 @media(max-width:750px){.pair{display:block}.image{height:54vh}.tools{display:block}select{max-width:100%}}
 </style></head><body><main><small>ONE　/　7D　合成案例</small>
 <h1>午休的四十五分钟</h1>
 <p>给梧桐园区运营负责人挑一份能拿去开会的网页。两份作品的顺序已随机排列。点击截图可看原图，向下滚动可读完整页面。</p>
 <p>先找出推荐档位和依据，再核对金额、时间、分工和续约条件。<a href="material.json" target="_blank" rel="noopener">查看共同材料</a></p>
 <nav><div id="sizes">${[1280,390,320].map(size=>`<button type="button" data-width="${size}" aria-pressed="${size===1280}">${size} px</button>`).join(' ')}</div>
 <span>修改量仅记录实际观察，未观察时留空。</span></nav>
 <form id="review"><div class="pair">${cards}</div>
 <p>首稿交付后的一次反馈计一轮，逐项记录事实、结构和排版的独立改动。零表示确认无需修改。</p>
 <div class="tools">
 <label>观察对象<select name="source"><option value="">尚未观察</option><option>内部评审</option><option>实际用户</option></select></label>
 <label>综合选择<select name="choice"><option value="">尚未决定</option><option>A</option><option>B</option><option>两份都需调整</option><option>没有明显差别</option></select></label>
 <button type="submit">下载本次评审记录</button></div></form>
 <p role="status" id="feedback">填写内容只留在当前页面，刷新前请下载。</p>
 <details><summary>查看自动检查和样本来源</summary>
 <p>${inputs}。没有发起模型请求，无法据此比较模型或改变默认交付方式。</p>
 <p>${results.map(r=>`${r.id} 为${r.source}，拦截 ${r.blocked} 次请求`).join('。')}。</p>
 <div class="scroll"><table><thead><tr><th>提案</th><th>视口</th><th>主标题</th><th>横向溢出</th><th>失效锚点 / 总数</th><th>核对报价</th><th>需人工核对</th></tr></thead><tbody>${rows}</tbody></table></div>
 <p>报价核对按识别到的分项与合计逐档比较。关键词未检出也可能是表述不同，检出仍须核实上下文。已禁用网页脚本，跳转只核对页内目标。打印效果请查看 PDF。</p>
 <a href="results.json" target="_blank" rel="noopener">查看测量记录</a> · 材料摘要 <code>${sourceHash}</code></details>
 </main><script>
 const qs=s=>document.querySelector(s);
 for(const b of document.querySelectorAll('#sizes button')) b.onclick=()=>{
   for(const x of document.querySelectorAll('#sizes button'))x.setAttribute('aria-pressed',String(x===b));
   for(const a of document.querySelectorAll('a.image')){
     const img=a.querySelector('img');a.href=img.src=a.dataset.lane+'-'+b.dataset.width+'.png';
     img.style.maxWidth=b.dataset.width+'px';a.scrollTop=0;
   }
 };
 qs('#review').onsubmit=e=>{
   e.preventDefault();const values=Object.fromEntries(new FormData(e.target));const feedback=qs('#feedback');
   const number=k=>values[k]===''?null:Number(values[k]);
   const results=${JSON.stringify(results.map(({id,htmlHash,cssHash})=>({id,htmlHash,cssHash})))}.map(({id,htmlHash,cssHash})=>({
     id,htmlHash,cssHash,decision:values[id+'-decision']||null,approval:values[id+'-approval']||null,
     revisionRounds:number(id+'-rounds'),corrections:number(id+'-changes'),handlingMinutes:number(id+'-minutes'),note:values[id+'-note']||null
   }));
   if(!values.source&&(values.choice||results.some(r=>r.decision||r.approval||r.revisionRounds!==null||r.corrections!==null||r.handlingMinutes!==null||r.note))){
     feedback.textContent='请先注明是内部评审还是实际用户的反馈。';return;
   }
   const data={sourceHash:'${sourceHash}',observedAt:new Date().toISOString(),source:values.source||null,choice:values.choice||null,results};
   const link=document.createElement('a');link.href=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
   link.download='ONE-提案评审-'+Date.now()+'.json';link.click();setTimeout(()=>URL.revokeObjectURL(link.href),4000);
   feedback.textContent='已请求下载，请核对浏览器的下载记录。';
 };
 </script></body></html>`;
}
