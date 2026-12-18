/**
 * Local-only, synthetic A/B review. See docs/ONE-PROPOSAL-COMPARISON.md.
 * No application database, credentials, supplier requests or live customer data.
 */
import {createHash,randomInt} from 'node:crypto';
import {mkdir,readFile,writeFile,lstat} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {renderReportPage} from '../server/reportRenderer.js';
import {brief,parkReport,matchingQuotes} from './eval/parkProposal.js';
import {reviewPage} from './eval/proposalReviewPage.js';

const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const source=JSON.stringify(brief,null,2)+'\n';
const sourceHash=digest(source);
const [directory,provided,claimedHash,...extra]=process.argv.slice(2);
if(directory==='--brief'){
  process.stdout.write(source);
  console.error('SHA256',sourceHash);
  process.exit(0);
}
if(!directory||extra.length||provided&&claimedHash!==sourceHash){
  throw new Error('请指定一个新的输出目录。如使用外部合成样本，还需给出创意网页路径和相同合成材料的 SHA-256。');
}
async function readSample(path:string){
  const stat=await lstat(path);
  if(!stat.isFile()||stat.size>2*1024*1024)throw new Error('请使用 2 MB 以内的普通网页或样式文件。');
  return readFile(path,'utf8');
}
const report=renderReportPage(parkReport());
const creative=await readSample(provided||'public/industry-examples/park.html');
const css=provided?'':await readSample('public/industry-examples/park.css');
if(digest(report)===digest(creative))throw new Error('两份网页完全相同，请换成两条不同交付路径的样本。');
const path=resolve(directory);
const moduleName=process.env.ONE_PLAYWRIGHT_MODULE
  ?pathToFileURL(resolve(process.env.ONE_PLAYWRIGHT_MODULE)).href:'playwright-core';
const {chromium}=await import(moduleName);
const browser=await chromium.launch({headless:true,channel:'chrome'});
const lanes=[
  {name:'常规结构化渲染',html:report,css:''},
  {name:provided?'外部创意样本，来源由评审人提供':'手工创意案例',html:creative,css}
];
if(randomInt(2))lanes.reverse();
const results=[];
const origin='https://preview.invalid/';
const facts=[
  ['三档总价',['4800','16000','28800']],['四场均价',['4000']],
  ['单场分项',['1600','2000','1200']],['四场分项',['2800','8000','3600','1600']],
  ['八场分项',['3600','14400','7200','3600']],['时段与容量',['周三','12:15','13:00','30人']],
  ['到场目标',['80%','确认','分母','业绩承诺']],
  ['职责与边界',['园区','招募','场地','物料','签到','周二','税费','设备']],
] as const;
try{
  await mkdir(path,{recursive:false});
  await writeFile(join(path,'material.json'),source,{flag:'wx'});
  for(const [i,lane] of lanes.entries()){
    const id=i===0?'A':'B';
    const context=await browser.newContext({javaScriptEnabled:false,serviceWorkers:'block',offline:true,acceptDownloads:false});
    let blocked=0;
    await context.route('**/*',async (route:any)=>{
      const request=route.request();
      if(request.url()===origin&&request.resourceType()==='document'){
        return route.fulfill({contentType:'text/html; charset=utf-8',body:lane.html,
          headers:{'Content-Security-Policy':"default-src 'none'; style-src 'self' 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"}});
      }
      if(lane.css&&request.resourceType()==='stylesheet'&&request.url()===origin+'park.css'){
        return route.fulfill({contentType:'text/css',body:lane.css});
      }
      blocked++;return route.abort();
    });
    const pages=[];
    for(const width of [320,390,1280]){
      const page=await context.newPage();
      await page.setViewportSize({width,height:width===1280?900:844});
      await page.goto(origin,{waitUntil:'load',timeout:12000});
      const inspect=()=>page.evaluate(()=>{
        const all=[...document.querySelectorAll('a[href^="#"]')];
        const broken=all.filter(a=>{
          const raw=a.getAttribute('href')!.slice(1);
          try{return !raw||!document.getElementById(decodeURIComponent(raw));}catch{return true;}
        });
        return {
          heading:!!document.querySelector('h1')?.textContent?.trim(),
          overflow:Math.max(0,document.documentElement.scrollWidth-window.innerWidth),
          anchors:all.length,broken:broken.length,
          styles:document.styleSheets.length,
          cards:[...document.querySelectorAll('[data-one-total]')].map(item=>({
            label:item.querySelector('h3')?.textContent??'',
            total:item.querySelector('[data-one-sum]')?.textContent??'',
            costs:[...item.querySelectorAll('dt')].map(dt=>[dt.textContent,dt.nextElementSibling?.textContent])
          })),
          tables:[...document.querySelectorAll('tbody tr')].map(row=>[...row.querySelectorAll('td')].map(cell=>[cell.getAttribute('data-label'),cell.textContent])),
          text:document.body.innerText.normalize('NFKC').replace(/[,，\s]/g,''),
        };
      });
      for(const media of (width===1280?['screen','print']:['screen'])){
        await page.emulateMedia({media});
        const {text,cards,tables,...reading}=await inspect();
        if(provided===undefined&&!reading.styles)throw new Error('样式没有载入，请检查示例页面和样式路径。');
        const needsReview=facts.filter(([,values])=>values.some(value=>!text.includes(value))).map(([name])=>name);
        const quoted=matchingQuotes(cards,tables);
        if(quoted<3)needsReview.push('报价明细');
        const item={width,media,...reading,quoted,needsReview};
        pages.push(item);
        if(media==='print')await page.pdf({path:join(path,id+'.pdf'),format:'A4',printBackground:true,preferCSSPageSize:true});
        else await page.screenshot({path:join(path,id+'-'+width+'.png'),fullPage:true,animations:'disabled'});
      }
      await page.close();
    }
    await context.close();
    results.push({id,source:lane.name,htmlHash:digest(lane.html),cssHash:lane.css?digest(lane.css):null,pages,blocked,
      userRevisionRounds:null,userCorrections:null,handlingMinutes:null,approval:null});
  }
}finally{await browser.close();}

const snapshot={sourceHash,inputs:provided?'评审人声明使用同一份材料，未独立验证制作链路':'手工创意案例和同题结构化渲染',results};
await writeFile(join(path,'results.json'),JSON.stringify(snapshot,null,2)+'\n',{flag:'wx'});
await writeFile(join(path,'index.html'),reviewPage(snapshot),{flag:'wx'});
console.log(join(path,'index.html'));
for(const lane of results)console.log(lane.id,lane.pages.map(p=>[p.width,p.media,p.overflow,p.broken,p.needsReview]),'被拦截请求',lane.blocked);
if(results.some(l=>l.blocked||l.pages.some(p=>!p.heading||p.broken||(!provided&&p.quoted!==3)||p.media==='screen'&&p.overflow>1)))process.exitCode=1;
