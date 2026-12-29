import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import QRCode from 'qrcode';

const html=readFileSync(new URL('../public/one-activation.html',import.meta.url),'utf8');
const script=readFileSync(new URL('../public/one-activation.js',import.meta.url),'utf8');

// Exercise the same browser script with a synthetic launcher URL and controllable polling.
async function screen(kind:'device'|'link'|'computer'){
  const scene='A'.repeat(24);
  const qrDataUrl=await QRCode.toDataURL('ONE-ACTIVATE-V1:'+scene);
  let status='pending';
  const events=new Map<string,()=>void>();
  class Element {
    hidden=false;open=false;src='';textContent='';
    constructor(readonly id=''){}
    hasAttribute(name:string){return name==='src'&&!!this.src;}
    removeAttribute(name:string){if(name==='src')this.src='';}
    replaceChildren(...values:(string|Element)[]){this.textContent=values.map(v=>typeof v==='string'?v:v.textContent).join('');}
    addEventListener(name:string,fn:()=>void){events.set(this.id+':'+name,fn);}
  }
  const elements=new Map([...html.matchAll(/id="([^"]+)"/g)].map(([,id])=>[id,new Element(id)]));
  const get=(id:string)=>elements.get(id)!;
  const body={dataset:{state:'opening'},guide:false,toggleAttribute(name:string,value:boolean){if(name==='data-guide')this.guide=value;}};
  let poll:()=>Promise<void>;
  vm.runInNewContext(script,{
    document:{body,getElementById:get,createElement:()=>new Element()},
    location:{hash:'#'+scene+'.0162',pathname:'/activate'},history:{replaceState(){}},crypto:{},
    window:{addEventListener(){}},AbortController,clearTimeout(){},setInterval(){},clearInterval(){},
    setTimeout(fn:()=>Promise<void>,delay:number){if(delay===2500)poll=fn;},
    fetch:async()=>({ok:true,headers:{get:()=>null},json:async()=>({kind,status,qrDataUrl,expiresAt:new Date(Date.now()+300000).toISOString()})}),
  });
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(body.dataset.state,'pending');
  assert.equal(get('qr').src,qrDataUrl);
  assert.equal(get('digits').textContent,'0162');
  return {get,body,events,advance:async(next:string)=>{status=next;await poll();}};
}

test('first activation shows a fixed WeChat entrance alongside the temporary Key code only while pending',async()=>{
  const {get,body,events,advance}=await screen('device');
  assert.ok(body.guide&&!get('entry').hidden);
  assert.equal(get('wechat').src,'/one-activation-wechat.jpg');
  assert.ok(readFileSync(new URL('../public'+get('wechat').src,import.meta.url)).length);
  events.get('wechat:error')!();
  assert.ok(get('manual').open&&get('entry-frame').hidden&&!get('scan').hidden);
  await advance('confirmed');
  assert.equal(body.dataset.state,'waiting');
  assert.ok(!body.guide&&get('entry').hidden&&get('scan').hidden);
  assert.equal(get('digits').textContent,'');
  await advance('active');
  assert.equal(get('title').textContent,'激活成功');
});

test('expiry removes the guide and codes, while binding and computer authorization keep their own confirmation steps',async()=>{
  const device=await screen('device');
  await device.advance('expired');
  assert.ok(!device.body.guide&&device.get('entry').hidden&&device.get('verify').hidden);
  assert.equal(device.get('qr').src,'');
  for(const kind of ['link','computer'] as const){
    const {get,body,advance}=await screen(kind);
    assert.ok(!body.guide&&get('entry').hidden&&!get('wechat').src);
    await advance('confirmed');
    assert.equal(body.dataset.state,kind==='link'?'confirm':'waiting');
    assert.equal(get('decision').hidden,kind!=='link');
  }
});
