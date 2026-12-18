// Build a portable, self-contained version of the same React workflow. No ONE
// runtime, customer workspace, remote fonts, provider configuration or API calls.
import {build} from 'vite';
import {resolve} from 'node:path';
import {mkdir, writeFile} from 'node:fs/promises';

const entry='virtual:trade-demo';
const result=await build({
  configFile:false,publicDir:false,esbuild:{jsx:'automatic'},logLevel:'error',
  plugins:[{
    name:'one-trade-demo',
    resolveId(id){if(id===entry)return resolve('src/__tradeDemo.tsx');},
    load(id){if(id===resolve('src/__tradeDemo.tsx'))return `
      import {createRoot} from 'react-dom/client';
      import {TradeWorkspace} from './TradeWorkspace';
      createRoot(document.getElementById('trade')).render(<TradeWorkspace />);
    `;}
  }],
  build:{write:false,rollupOptions:{input:entry,output:{inlineDynamicImports:true}}}
});
const js=result.output.find(o=>o.type==='chunk').code;
const css=result.output.find(o=>o.type==='asset'&&o.fileName.endsWith('.css')).source;
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="referrer" content="no-referrer"><title>ONE · 外贸工作台</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#eaf0f5;color:#17232e;font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif;--industry-ink:#17232e;--industry-muted:#4c5d6c;--industry-card:#f9fbfd;--industry-paper:#edf2f6;--industry-line:#24374929}
#brand{display:flex;align-items:center;gap:12px;max-width:1320px;margin:auto;padding:24px clamp(20px,3.5vw,52px) 0;font-size:12px;letter-spacing:.06em;color:var(--industry-muted)}
#brand b{background:#17232e;color:#f0cf48;padding:4px 10px;border-radius:9px;letter-spacing:.1em;font-size:14px}
button:disabled{opacity:.48;cursor:default}
${css}</style></head><body><div id="brand"><b>ONE</b>行业工作台　/　制造与外贸</div>
<main id="trade"></main><script>${js.replace(/<\/script/gi,'<\\/script')}</script></body></html>`;
await mkdir('output',{recursive:true});
await writeFile('output/ONE-外贸工作台.html',html);
