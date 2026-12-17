import test from 'node:test';
import assert from 'node:assert/strict';
import {once} from 'node:events';
import {mkdtemp,writeFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import express from 'express';
import type {Database} from './types.js';
import type {Store} from './db.js';
import {installWelcomeGuideRoutes} from './welcomeGuideRoutes.js';
import {publicAttachmentSummary} from './conversationAttachments.js';
import {visualArtifactSaver} from './featureArtifacts.js';
import {visualTool} from './visualTools.js';
import type {ReportDocument} from './reportDocument.js';
import {classicReportPageCsp,renderReportPage,reportPageCsp} from './reportRenderer.js';

test('welcome artifact preview, exports and opt-in shares are private, isolated, expiring and revocable',async t=>{
 const directory=await mkdtemp(path.join(tmpdir(),'one-welcome-page-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const bytes=Buffer.from('89504e470d0a1a0a','hex'),storagePath=path.join(directory,'image.png');await writeFile(storagePath,bytes);
 const db={users:[{id:'a',enabled:true,defaultWorkspaceId:'wa'},{id:'b',enabled:true,defaultWorkspaceId:'wb'}],workspaces:[{id:'wa',status:'active'},{id:'wb',status:'active'}],workspaceMembers:[{userId:'a',workspaceId:'wa'},{userId:'b',workspaceId:'wb'}],conversations:[{id:'task',workspaceId:'wa',userId:'a',archived:false}],attachments:[{id:'mine',workspaceId:'wa',userId:'a',conversationId:'task',kind:'image',status:'ready',mimeType:'image/png',size:bytes.length,storagePath,originalName:'小张.png',welcomeGuide:{version:1,nickname:'小张',purposes:['处理工作'],platforms:['Notion'],localReady:false,features:[]}}]} as unknown as Database;
 db.attachments[0].createdAt='2026-10-18T02:00:00Z';
 db.attachments.push({...db.attachments[0],id:'older',createdAt:'2026-10-17T02:00:00Z'}, {...db.attachments[0],id:'failed-remake',status:'failed',createdAt:'2026-10-19T02:00:00Z'}, {...db.attachments[0],id:'foreign-guide',workspaceId:'wb',userId:'b',conversationId:'foreign'});
 const store:Store={read:async()=>db,mutate:async fn=>fn(db)};
 const app=express();app.use(express.json());
 installWelcomeGuideRoutes(app,[(req,res,next)=>{if(req.headers['x-test-key']==='absent'){res.status(428).json({error:'Key required'});return;}req.user=db.users.find(u=>u.id===(req.headers['x-test-user']||'a'))!;req.workspaceId=req.user.defaultWorkspaceId;next();}],store);
 app.use((e:Error&{status?:number},_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(e.status||404).json({error:e.message});});
 const listener=app.listen(0,'127.0.0.1');await once(listener,'listening');t.after(()=>{listener.closeAllConnections();listener.close();});const address=listener.address();assert.ok(address&&typeof address!=='string');const base=`http://127.0.0.1:${address.port}`;
 const get=(suffix='',headers={})=>fetch(base+'/api/welcome-pages/mine'+suffix,{headers});
 const ownedGuides=await fetch(base+'/api/me/welcome-guides');assert.equal(ownedGuides.status,200);const list=await ownedGuides.json();assert.deepEqual(list.guides.map((g:{id:string})=>g.id),['mine','older']);assert.doesNotMatch(JSON.stringify(list),/storagePath|Notion|nickname|workspaceId|hash|failed-remake|foreign-guide/);assert.deepEqual((await(await fetch(base+'/api/me/welcome-guides',{headers:{'x-test-user':'b'}})).json()).guides,[]);assert.equal((await fetch(base+'/api/me/welcome-guides',{headers:{'x-test-key':'absent'}})).status,428);
 const share=(body:object,headers={})=>fetch(base+'/api/welcome-pages/mine/share',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
 assert.equal((await get('',{'x-test-key':'absent'})).status,428);
 assert.equal((await get('',{'x-test-user':'b'})).status,404);assert.equal((await get('/view',{'x-test-user':'b'})).status,404);
 assert.equal((await share({confirm:true},{'x-test-user':'b'})).status,404);
 let p=await(await get()).json();assert.equal(p.shared,false);assert.match(p.html,/小张的 ONE 使用说明/);assert.doesNotMatch(p.html,/storagePath|workspaceId|apiKey/);
 assert.equal(db.attachments[0].welcomeShare,undefined,'read-only preview must not publish');
 const framed=await get('/view');assert.equal(framed.headers.get('x-frame-options'),'SAMEORIGIN');assert.match(framed.headers.get('content-security-policy')!,/default-src 'none'/);assert.match(framed.headers.get('content-security-policy')!,/frame-ancestors 'self'/);
 const poster=await(await get('?format=poster')).json();assert.match(poster.svg,/width="1920" height="\d+"/);
 assert.equal((await share({})).status,400);assert.equal(db.attachments[0].welcomeShare,undefined);
 const published=await(await share({confirm:true})).json();assert.match(published.url,/^\/welcome\/[a-f0-9]{48}$/);
 assert.doesNotMatch(JSON.stringify(publicAttachmentSummary(db.attachments[0])),/hash|expiresAt|Notion|nickname/);
 const publicPage=await fetch(base+published.url);assert.equal(publicPage.status,200);assert.match(await publicPage.text(),/小张的 ONE 使用说明/);assert.equal(publicPage.headers.get('cache-control'),'no-store');assert.equal(publicPage.headers.get('referrer-policy'),'no-referrer');assert.match(publicPage.headers.get('content-security-policy')!,/sandbox allow-downloads/);
 assert.equal((await fetch(base+published.url+'/poster.svg')).status,200);
 db.attachments[0].welcomeShare!.expiresAt='2000-01-01';assert.equal((await fetch(base+published.url)).status,404);
 const renewed=await(await share({confirm:true})).json();assert.equal((await fetch(base+published.url)).status,404);
 await fetch(base+'/api/welcome-pages/mine/share',{method:'DELETE'});assert.equal((await fetch(base+renewed.url)).status,404);
 db.workspaces[0].kind='company';db.workspaces[0].company={agreementRef:'x',billing:'bank_transfer',allowPublicSharing:false};assert.equal((await share({confirm:true})).status,403);
 const scene={id:'first',title:'整理',situation:'开会前',feature:'整理资料',advantage:'少搬运',benefit:'一份提纲',evidence:'对照原文',steps:['说目标','看结果'],prompt:'帮我整理提纲',capabilityIds:[]};
 db.attachments.push({...db.attachments[0],id:'page',conversationId:'standalone',welcomeGuide:undefined,welcomeShare:undefined,kind:'document',mimeType:'text/html',visualDocument:{version:1,title:'私有说明',intro:'这是说明',scenes:[scene,{...scene,id:'second'}]}});
 db.conversations.push({...db.conversations[0],id:'standalone',archived:true});db.chatOperations=[{workspaceId:'wa',userId:'a',conversationId:'standalone',status:'completed',featureRun:{featureId:'one-visual-html'}}] as NonNullable<Database['chatOperations']>;
 const page=await fetch(base+'/api/welcome-pages/page/view');assert.equal(page.status,200);assert.match(page.headers.get('content-security-policy')!,/script-src 'sha256-/);assert.doesNotMatch(page.headers.get('content-security-policy')!,/allow-same-origin/);
 assert.equal((await fetch(base+'/api/welcome-pages/page/view',{headers:{'x-test-user':'b'}})).status,404);
 const linked=db.attachments.find(f=>f.id==='page')!;linked.welcomeImageId='foreign-guide';assert.equal((await fetch(base+'/api/welcome-pages/page/view')).status,404);assert.equal((await fetch(base+'/api/welcome-pages/page')).status,404);delete linked.welcomeImageId;
 // Normal task pages must preserve their exact prerequisite illustration in
 // preview AND export, including old saved pages without welcome metadata.
 db.conversations.push({...db.conversations[0],id:'normal-image',messages:[{id:'image-result',role:'assistant',content:'图片好了',imageUrl:'/api/attachments/normal-image-file/content'}]} as never);
 db.attachments.push({...db.attachments[0],id:'normal-image-file',conversationId:'normal-image',welcomeGuide:undefined,welcomeShare:undefined});
 linked.messageId='page-result';
 db.chatOperations!.push({workspaceId:'wa',userId:'a',operationId:'normal-image-op',conversationId:'normal-image',workRun:{kind:'image',state:'completed',resultMessageId:'image-result'}} as never,{workspaceId:'wa',userId:'a',conversationId:'standalone',workRun:{state:'failed',resultMessageId:'page-result',dependsOnOperationIds:['normal-image-op']}} as never);
 let normalView=await fetch(base+'/api/welcome-pages/page/view');assert.equal(normalView.status,200);assert.ok((await normalView.text()).includes(`src="data:image/png;base64,${bytes.toString('base64')}"`));
 assert.ok((await(await fetch(base+'/api/welcome-pages/page')).json()).html.includes(`src="data:image/png;base64,${bytes.toString('base64')}"`));
 assert.equal((await fetch(base+'/api/welcome-pages/page/view',{headers:{'x-test-user':'b'}})).status,404);
 const imageOp=db.chatOperations!.find(o=>o.operationId==='normal-image-op')!;imageOp.userId='b';assert.equal((await fetch(base+'/api/welcome-pages/page/view')).status,404);imageOp.userId='a';
 db.conversations.find(c=>c.id==='normal-image')!.archived=true;assert.equal((await fetch(base+'/api/welcome-pages/page/view')).status,404);db.conversations.find(c=>c.id==='normal-image')!.archived=false;
 db.attachments.find(f=>f.id==='normal-image-file')!.status='failed';assert.equal((await fetch(base+'/api/welcome-pages/page/view')).status,404);db.attachments.find(f=>f.id==='normal-image-file')!.status='ready';
 db.chatOperations=db.chatOperations!.filter(o=>!o.workRun);delete linked.messageId;
 db.attachments.find(f=>f.id==='page')!.mimeType='image/svg+xml';assert.equal((await fetch(base+'/api/welcome-pages/page/view')).status,200);
 assert.equal((await fetch(base+'/api/welcome-pages/page/share',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirm:true})})).status,403);
 db.conversations[0].archived=true;assert.equal((await get()).status,404);
});

test('V2 oneHtml reopens the same private bytes with the authorized illustration, offline CSP and no poster or share',async t=>{
 const directory=await mkdtemp(path.join(tmpdir(),'one-report-page-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const bytes=Buffer.from('89504e470d0a1a0a','hex'),storagePath=path.join(directory,'image.png');await writeFile(storagePath,bytes);
 const owner={userId:'a',workspaceId:'wa'},scope={...owner,conversationId:'report'};
 const db={
   users:[{id:'a',enabled:true,defaultWorkspaceId:'wa'},{id:'b',enabled:true,defaultWorkspaceId:'wa'}],
   workspaces:[{id:'wa',status:'active'},{id:'wb',status:'active'}],
   workspaceMembers:[owner,{userId:'b',workspaceId:'wa'},{userId:'a',workspaceId:'wb'}],
   conversations:[
     {...owner,id:'report',archived:false},
     {...owner,id:'original',archived:false,messages:[{id:'illustration',imageUrl:'/api/attachments/picture/content'}]},
   ],
   chatOperations:[
     {...owner,conversationId:'original',operationId:'draw',workRun:{kind:'image',state:'completed',resultMessageId:'illustration'}},
     {...scope,operationId:'write',workRun:{state:'completed',resultMessageId:'delivery',dependsOnOperationIds:['draw']}},
   ],
   attachments:[{...owner,conversationId:'original',id:'picture',kind:'image',status:'ready',mimeType:'image/png',size:bytes.length,storagePath,originalName:'合成插画.png'}],
 } as unknown as Database;
 const store:Store={read:async()=>db,mutate:async fn=>fn(db)};
 const saver=visualArtifactSaver(store,scope,directory,()=>{},undefined,undefined,['draw']);
 const tool=visualTool('oneHtml','制作网页',async()=>{},saver).structured!;
 const doc={version:2,kind:'guide',title:'准备/验收',summary:'核对样例',sections:[{title:'核对进度',blocks:[{type:'text',text:'确认交付范围'}]}]};
 await tool.run(tool.validate(doc));
 const file=db.attachments.at(-1)!;
 file.messageId='delivery';
 const saved=await readFile(file.storagePath,'utf8');
 assert.deepEqual(file.visualDocument,doc);
 assert.equal(file.originalName,'准备验收.html');
 assert.match(saved,/确认交付范围/);
 assert.ok(saved.includes('data:image/png;base64,'+bytes.toString('base64')));
 assert.equal(publicAttachmentSummary(file).visualDocument,true);
 assert.doesNotMatch(JSON.stringify(publicAttachmentSummary(file)),/确认交付范围|storagePath|workspaceId/);
 const app=express();app.use(express.json());
 installWelcomeGuideRoutes(app,[(req,res,next)=>{
   if(req.headers['x-test-key']==='absent'){res.sendStatus(428);return;}
   req.user=db.users.find(u=>u.id===(req.headers['x-test-user']||'a'))!;
   req.workspaceId=String(req.headers['x-test-workspace']||'wa');next();
 }],store);
 app.use((e:Error&{status?:number},_req:express.Request,res:express.Response,_next:express.NextFunction)=>{res.status(e.status||404).json({error:e.message});});
 const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
 const address=server.address();assert.ok(address&&typeof address!=='string');
 const url='http://127.0.0.1:'+address.port+'/api/welcome-pages/'+file.id;
 const view=await fetch(url+'/view');
 assert.equal(view.status,200);
 assert.equal(view.headers.get('content-security-policy'),reportPageCsp);
 assert.match(reportPageCsp,/frame-ancestors 'self'/);
 assert.match(reportPageCsp,/connect-src 'none'/);
 assert.equal(await view.text(),saved);
 assert.equal(file.reportEdition,'reader');
 // A pre-upgrade attachment has no edition marker. Its script and CSP must match.
 delete file.reportEdition;
 const oldView=await fetch(url+'/view');
 assert.equal(oldView.headers.get('content-security-policy'),classicReportPageCsp);
 const oldHtml=renderReportPage(file.visualDocument as ReportDocument,'data:image/png;base64,'+bytes.toString('base64'),'classic');
 assert.equal(await oldView.text(),oldHtml);
 assert.equal((await(await fetch(url)).json()).html,oldHtml);
 file.reportEdition='reader';
 assert.deepEqual(await(await fetch(url)).json(),{html:saved,name:file.originalName,shared:false,shareable:false,report:true,posterAvailable:false});
 assert.equal((await fetch(url+'?format=poster')).status,422);
 assert.equal((await fetch(url+'/share',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({confirm:true})})).status,403);
 for(const suffix of ['','/view']){
   assert.equal((await fetch(url+suffix,{headers:{'x-test-key':'absent'}})).status,428);
   assert.equal((await fetch(url+suffix,{headers:{'x-test-user':'b'}})).status,404);
   assert.equal((await fetch(url+suffix,{headers:{'x-test-workspace':'wb'}})).status,403);
   db.users[0].defaultWorkspaceId='wb';
   assert.equal((await fetch(url+suffix,{headers:{'x-test-workspace':'wb'}})).status,404);
   db.users[0].defaultWorkspaceId='wa';
 }
 db.chatOperations![0].workspaceId='wb';
 assert.equal((await fetch(url+'/view')).status,404);
 assert.equal((await fetch(url)).status,404);
});
