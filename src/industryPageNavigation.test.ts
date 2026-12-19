import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {createServer} from 'vite';
import type {IndustryWorkspaces as IndustryComponent} from './IndustryWorkspaces';
import {defaultWorkspaceSurface,openWorkspacePanel,closeWorkspacePanel,exitIndustryPageNavigation,industryWorkspaceFromHref,observeWorkspaceViewport,openIndustryPageNavigation,readIndustryPageNavigation,syncIndustryPageNavigation,type IndustryNavigationBrowser} from './industryPageNavigation';

function browserAt(href='https://one.example/?task=task-a#task:task-a'){
  const entries=[{href,state:null as unknown}],storage=new Map<string,string>();let index=0;
  const browser:IndustryNavigationBrowser={
    location:{get href(){return entries[index].href;}},
    history:{
      get state(){return entries[index].state;},
      get length(){return entries.length;},back(){if(index>0)index--;},
      pushState(state,_,url){entries.splice(index+1);entries.push({href:new URL(String(url),entries[index].href).href,state});index++;},
      replaceState(state,_,url){entries[index]={href:new URL(String(url),entries[index].href).href,state};}
    },
    sessionStorage:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>{storage.set(key,value);}}
  };
  return {browser,entries,back(){if(index>0)index--;},forward(){if(index<entries.length-1)index++;}};
}

test('a fresh platform administrator starts in chat and can explicitly open and close management',()=>{
  const {browser,entries,forward}=browserAt('https://one.example/');
  const home=defaultWorkspaceSurface('platform_admin');
  assert.equal(readIndustryPageNavigation(browser,'operator',home).page.surface,'chat');
  assert.equal(syncIndustryPageNavigation(browser,'operator',home).surface,'chat');
  assert.equal(entries.length,1);
  assert.equal(openWorkspacePanel(browser,'operator','admin').surface,'admin');
  assert.equal(syncIndustryPageNavigation(browser,'operator',home).surface,'admin');
  closeWorkspacePanel(browser,'operator',true);
  assert.equal(syncIndustryPageNavigation(browser,'operator',home).surface,'chat');
  forward();
  assert.equal(syncIndustryPageNavigation(browser,'operator',home).surface,'admin');
  // A fresh Key exchange consumes the fragment and discards the old tab destination.
  browser.history.replaceState({},'','/');
  assert.equal(syncIndustryPageNavigation(browser,'operator',home).surface,'chat');
});

test('management is never a platform login fallback and connector returns still win',()=>{
  for(const role of [undefined,'platform_admin','personal','employee'])assert.equal(defaultWorkspaceSurface(role),'chat');
  assert.equal(defaultWorkspaceSurface('company_admin'),'company');
  const {browser}=browserAt('https://one.example/?knowledge=notion&status=connected');
  assert.equal(syncIndustryPageNavigation(browser,'operator',defaultWorkspaceSurface('platform_admin')).surface,'account');
});

test('the directory and registered workflow URLs route inside ONE',()=>{
  const base='https://one.example/';
  assert.equal(industryWorkspaceFromHref('/workbenches',base),null);
  for(const kind of ['teaching','product_creative','image_edit','review_reply','qianhui','trade'])assert.equal(industryWorkspaceFromHref(`/workbenches/${kind}/`,base),kind);
  for(const href of ['/workbenches/unknown','/workbenches/teaching/private','/workbenches-other','https://other.example/workbenches/teaching'])assert.equal(industryWorkspaceFromHref(href,base),undefined);
});

test('brand access controls the rendered directory, category and direct-link destination', async t => {
  const vite = await createServer({configFile:false,server:{middlewareMode:true,hmr:false},esbuild:{jsx:'automatic'},optimizeDeps:{noDiscovery:true,include:[]},appType:'custom',logLevel:'error'});
  t.after(() => vite.close());
  const {IndustryWorkspaces} = await vite.ssrLoadModule('/src/IndustryWorkspaces.tsx') as {IndustryWorkspaces: typeof IndustryComponent};
  const staff = {username:'平台管理员',role:'admin'}, brand = {username:'千汇',role:'user'};
  const other = {username:'other',role:'user',nickname:'千汇'}, similar = {username:'千汇测试',role:'user'};
  for (const user of [staff, brand, other, similar]) {
    const allowed = user === staff || user === brand;
    for (const path of ['/workbenches','/workbenches/qianhui']) {
      const {browser} = browserAt('https://one.example' + path);
      const {workspace} = syncIndustryPageNavigation(browser,user.username);
      const html = renderToStaticMarkup(createElement(IndustryWorkspaces, {
        scopeKey:user.username, user, currentWorkspace:workspace,
        api:async () => {throw Error('render must not call an API');},
        onOpenWorkspace:()=>{},onBackToDirectory:()=>{},onExitToOne:()=>{},renderCommerce:()=>null
      }));
      assert.equal(html.includes('href="/workbenches/qianhui"'), allowed);
      assert.equal(html.includes('内容创作'), allowed);
      assert.equal(html.includes('aria-current="page">千汇工作台'), allowed && workspace === 'qianhui');
      if (!allowed) assert.doesNotMatch(html, /千汇工作台|qh-workspace/);
    }
  }
});

test('direct links and refresh restore the requested workflow without adding a history entry',()=>{
  const {browser,entries}=browserAt('https://one.example/workbenches/image_edit');
  assert.deepEqual(readIndustryPageNavigation(browser,'user-a:workspace-a').page,{open:true,workspace:'image_edit',surface:'chat'});
  assert.deepEqual(syncIndustryPageNavigation(browser,'user-a:workspace-a'),{open:true,workspace:'image_edit',surface:'chat'});
  assert.deepEqual(syncIndustryPageNavigation(browser,'user-a:workspace-a'),{open:true,workspace:'image_edit',surface:'chat'});
  assert.equal(entries.length,1);
});

test('directory, workflow, Back and Forward preserve the departing ONE destination and task link',()=>{
  const {browser,entries,back,forward}=browserAt();
  syncIndustryPageNavigation(browser,'owner','features');
  openIndustryPageNavigation(browser,'owner',null,'features');
  openIndustryPageNavigation(browser,'owner','teaching','features');
  assert.equal(new URL(browser.location.href).pathname,'/workbenches/teaching');
  assert.equal(entries.length,3);
  back();assert.deepEqual(syncIndustryPageNavigation(browser,'owner'),{open:true,workspace:null,surface:'features'});
  back();assert.deepEqual(syncIndustryPageNavigation(browser,'owner'),{open:false,workspace:null,surface:'features'});
  assert.equal(browser.location.href,'https://one.example/?task=task-a#task:task-a');
  forward();forward();assert.equal(syncIndustryPageNavigation(browser,'owner').workspace,'teaching');
  assert.equal(entries.length,3);
});

test('leaving a workflow for Skills creates a reversible root entry without resetting chat state',()=>{
  const {browser,back,forward}=browserAt('https://one.example/');
  const chat={text:'保留这份草稿',attachments:['file-a'],runningTask:'task-a'};
  const original=structuredClone(chat);
  openIndustryPageNavigation(browser,'owner','review_reply','chat');
  assert.deepEqual(exitIndustryPageNavigation(browser,'owner','features'),{open:false,workspace:null,surface:'features'});
  assert.equal(browser.location.href,'https://one.example/');
  back();assert.equal(syncIndustryPageNavigation(browser,'owner').workspace,'review_reply');
  forward();assert.equal(syncIndustryPageNavigation(browser,'owner').surface,'features');
  assert.deepEqual(chat,original);
  assert.deepEqual(Object.keys((browser.history.state as {oneIndustryPage:object}).oneIndustryPage).sort(),['scopeKey','surface','version']);
});

test('a connector callback is initially honored, retained in URLs, then normal navigation controls its destination',()=>{
  const {browser,back}=browserAt('https://one.example/?knowledge=notion&status=connected&task=task-b#task:task-b');
  assert.equal(syncIndustryPageNavigation(browser,'owner').surface,'account');
  exitIndustryPageNavigation(browser,'owner','features');
  openIndustryPageNavigation(browser,'owner',null,'features');
  back();assert.equal(syncIndustryPageNavigation(browser,'owner').surface,'features');
  assert.equal(new URL(browser.location.href).search,'?knowledge=notion&status=connected&task=task-b');
  assert.equal(new URL(browser.location.href).hash,'#task:task-b');
});

test('switching either user or workspace drops the old tool position and private URL parameters',()=>{
  for(const nextOwner of ['user-b:workspace-a','user-a:workspace-b']){
    const {browser,back,entries}=browserAt();
    openIndustryPageNavigation(browser,'user-a:workspace-a','teaching','chat');
    assert.deepEqual(readIndustryPageNavigation(browser,nextOwner).page,{open:true,workspace:null,surface:'chat'});
    assert.deepEqual(syncIndustryPageNavigation(browser,nextOwner),{open:true,workspace:null,surface:'chat'});
    assert.equal(browser.location.href,'https://one.example/workbenches');
    back();assert.deepEqual(syncIndustryPageNavigation(browser,nextOwner),{open:false,workspace:null,surface:'chat'});
    assert.equal(browser.location.href,'https://one.example/');
    assert.equal(entries.length,2);
  }
});

test('a fresh history entry still detects the old tab owner after an identity switch',()=>{
  const {browser}=browserAt('https://one.example/');
  syncIndustryPageNavigation(browser,'old-owner');
  browser.history.pushState(null,'','/workbenches/product_creative?task=old-task#task:old-task');
  assert.deepEqual(syncIndustryPageNavigation(browser,'new-owner'),{open:true,workspace:null,surface:'chat'});
  assert.equal(browser.location.href,'https://one.example/workbenches');
});

test('invalid industry paths normalize to the directory and selecting the same page never duplicates it',()=>{
  const {browser,entries}=browserAt('https://one.example/workbenches/not-a-workspace?scene=silver');
  assert.equal(syncIndustryPageNavigation(browser,'owner').workspace,null);
  assert.equal(browser.location.href,'https://one.example/workbenches?scene=silver');
  openIndustryPageNavigation(browser,'owner',null,'chat');assert.equal(entries.length,1);
  openIndustryPageNavigation(browser,'owner','image_edit','chat');
  openIndustryPageNavigation(browser,'owner','image_edit','chat');assert.equal(entries.length,2);
});

test('blocked session storage does not prevent deep links or history navigation',()=>{
  const {browser,back}=browserAt('https://one.example/');
  browser.sessionStorage={getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}};
  openIndustryPageNavigation(browser,'owner','image_edit','chat');
  assert.equal(syncIndustryPageNavigation(browser,'owner').workspace,'image_edit');
  exitIndustryPageNavigation(browser,'owner','avatars');
  back();assert.equal(syncIndustryPageNavigation(browser,'owner').workspace,'image_edit');
});

test('teacher page Back restores the exact step while directory and ONE entry clear teacher record IDs',()=>{
  const {browser,back}=browserAt('https://one.example/?task=task-a');
  openIndustryPageNavigation(browser,'owner','teaching','chat');
  browser.history.pushState(browser.history.state,'','/workbenches/teaching?task=task-a&tView=tool&tTool=grade&tCourse=tc_a&tItem=ta_b&tStep=grading');
  assert.equal(syncIndustryPageNavigation(browser,'owner').workspace,'teaching');
  assert.match(browser.location.href,/tStep=grading/);
  openIndustryPageNavigation(browser,'owner',null,'chat');
  assert.equal(browser.location.href,'https://one.example/workbenches?task=task-a');
  back();syncIndustryPageNavigation(browser,'owner');
  assert.match(browser.location.href,/tItem=ta_b&tStep=grading/);
  exitIndustryPageNavigation(browser,'owner','chat');
  assert.equal(browser.location.href,'https://one.example/?task=task-a');
  back();syncIndustryPageNavigation(browser,'different-owner');
  assert.equal(browser.location.href,'https://one.example/workbenches');
});

test('the application mounts its workbench page once inside the shared shell and makes chat content inert',()=>{
  const main=fs.readFileSync(new URL('./main.tsx',import.meta.url),'utf8');
  assert.match(main,/window\.addEventListener\('popstate',sync\)/);
  assert.match(main,/industryVisited\?<section className="industry-page-shell"[^>]+hidden=\{!industryPage.open\} inert=\{!industryPage.open\}/);
  assert.match(main,/studio-surface" data-background-page=\{industryPage.open\}[^>]+inert=\{industryPage.open\}/);
  assert.doesNotMatch(main,/studio-layout one-background-workspace[^>]+hidden=\{industryPage.open\}/);
  assert.doesNotMatch(main,/<FluidWorkLayer title="行业工作台"/);
  assert.doesNotMatch(main,/view === "workbenches"/);
  const navigation=main.slice(main.indexOf('  function currentOneSurface()'),main.indexOf('  function chooseFeature('));
  assert.doesNotMatch(navigation,/api\(|\.dispatch\(|setContent\(|setActiveId\(|switchDraft\(|sendMessage\(/);
});

test('window and visualViewport events resize the full page without a visible chat canvas, and clean up',()=>{
  const windowListeners=new Set<()=>void>(),visualListeners=new Set<()=>void>();
  const browser={innerWidth:1440,innerHeight:1000,addEventListener:(_:'resize',listener:()=>void)=>{windowListeners.add(listener);},removeEventListener:(_:'resize',listener:()=>void)=>{windowListeners.delete(listener);},visualViewport:{addEventListener:(_:'resize',listener:()=>void)=>{visualListeners.add(listener);},removeEventListener:(_:'resize',listener:()=>void)=>{visualListeners.delete(listener);}}};
  let size={width:1352,height:976,viewportWidth:0,viewportHeight:0},updates=0;
  const stop=observeWorkspaceViewport(browser,viewport=>{size={...size,viewportWidth:viewport.width,viewportHeight:viewport.height};updates++;});
  assert.equal(size.viewportWidth,1440);
  browser.innerWidth=390;browser.innerHeight=844;for(const listener of windowListeners)listener();
  assert.equal(size.viewportWidth,390);assert.equal(size.viewportHeight,844);
  assert.equal(size.width,1352);assert.equal(size.height,976);
  browser.innerWidth=1440;browser.innerHeight=1000;for(const listener of visualListeners)listener();
  assert.equal(size.viewportWidth,1440);assert.equal(size.viewportHeight,1000);
  stop();assert.equal(windowListeners.size,0);assert.equal(visualListeners.size,0);assert.equal(updates,3);
  const main=fs.readFileSync(new URL('./main.tsx',import.meta.url),'utf8');
  assert.match(main,/observeWorkspaceViewport\(window,size=>setFluidSize/);
  assert.match(main,/if\(!canvas\|\|!fluidEnabled\)return/);
  assert.doesNotMatch(main,/if\(!canvas\|\|!fluidEnabled\|\|industryPage.open\)return/);
});

test('settings, Skills, avatars and tasks survive refresh until closed, then Back and Forward restore the right surface',()=>{
  for(const surface of ['account','features','avatars','things'] as const){
    const {browser,entries,back,forward}=browserAt('https://one.example/?accent=jade#keep');
    syncIndustryPageNavigation(browser,'own');
    openWorkspacePanel(browser,'own',surface);
    assert.equal(syncIndustryPageNavigation(browser,'own').surface,surface);
    assert.equal(entries.length,2);
    back();assert.equal(syncIndustryPageNavigation(browser,'own').surface,'chat');
    forward();assert.equal(syncIndustryPageNavigation(browser,'own').surface,surface);
    closeWorkspacePanel(browser,'own',true);
    assert.equal(syncIndustryPageNavigation(browser,'own').surface,'chat');
    assert.equal(browser.location.href,'https://one.example/?accent=jade#keep');
    openWorkspacePanel(browser,'own','account');openWorkspacePanel(browser,'own','things');
    assert.equal(entries.length,2);
    closeWorkspacePanel(browser,'own',true);
    assert.equal(syncIndustryPageNavigation(browser,'own').surface,'chat');
  }
});
test('closing a task link or a connector callback consumes only handled URL data, never goes back to an external referrer',()=>{
  for(const href of ['?knowledge=notion&status=ok&task=t1&accent=jade#task:t1','?notion=ok&accent=jade','?task=t1&accent=jade#task:t1']){
    const {browser,entries}=browserAt('https://one.example/'+href);
    browser.history.replaceState({other:'retained'},'',browser.location.href);
    syncIndustryPageNavigation(browser,'own');
    openWorkspacePanel(browser,'own','things');
    closeWorkspacePanel(browser,'own',true);
    assert.equal(entries.length,1);assert.equal(browser.location.href,'https://one.example/?accent=jade');
    assert.equal((browser.history.state as {other:string}).other,'retained');
    assert.equal(syncIndustryPageNavigation(browser,'own').surface,'chat');
  }
});
test('a workbench entry and a switched account cannot inherit another panel’s back link',()=>{
  const {browser,back,forward}=browserAt('https://one.example/');
  openWorkspacePanel(browser,'owner','features');
  openIndustryPageNavigation(browser,'owner','teaching','features');
  assert.equal(closeWorkspacePanel(browser,'owner',true).open,true);
  openWorkspacePanel(browser,'owner','account');closeWorkspacePanel(browser,'owner',true);
  assert.equal(syncIndustryPageNavigation(browser,'owner').surface,'chat');
  back();assert.equal(syncIndustryPageNavigation(browser,'owner').workspace,'teaching');
  forward();assert.equal(syncIndustryPageNavigation(browser,'owner').surface,'chat');
  openWorkspacePanel(browser,'owner','avatars');
  let popped=false;browser.history.back=()=>{popped=true;};
  closeWorkspacePanel(browser,'different',true);
  assert.equal(popped,false);assert.equal(syncIndustryPageNavigation(browser,'different').surface,'chat');
});
