import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {createElement,type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {localDeviceReadinessResource} from './localDeviceReadinessStore';
import {projectLocalApi} from './projectFolderApi';
import {buildDirectory,type ProjectChat} from './projectDirectory';
import {ApiError,type api as Api} from './oneApi';
import {saveProjectChatChange} from './projectChatChange';

const css=registerHooks({load(url,context,next){
  return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,context);
}});
const {ProjectControls,ProjectPages}=await import('./ProjectWorkspace');
css.deregister();

type Space=ComponentProps<typeof ProjectControls>['space'];
const chat:ProjectChat={
  id:'c',modelId:'m',folderId:'p',title:'调研提纲',createdAt:'2026-12-28',updatedAt:'2026-12-28',
  messages:[],archived:false,projectChat:true,
};
const index=buildDirectory({projects:[
  {id:'p',name:'产品',createdAt:chat.createdAt},{id:'next',name:'市场',createdAt:chat.createdAt},
],conversations:[chat]});
function render(editor:Space['editor'],overrides:Partial<Space>={}){
  const space={index,editor,busy:false,...overrides} as Space;
  return renderToStaticMarkup(createElement(ProjectControls,{space}));
}

test('project conversations expose one actions button, with archive protected by explicit confirmation',()=>{
  const standalone={...chat,folderId:undefined};
  const space={index,epoch:0,page:{kind:'chat',id:chat.id},selected:standalone} as Space;
  const html=renderToStaticMarkup(createElement(ProjectPages,{space,thread:null,home:()=>{}}));
  assert.match(html,/管理对话「调研提纲」/);
  assert.match(html,/加入项目/);
  assert.doesNotMatch(html,/归档对话|确认归档/);
  const sheet=render({kind:'actions',chat});
  assert.match(sheet,/重命名对话/);
  assert.match(sheet,/移至其他项目/);
  assert.match(sheet,/归档对话/);
  assert.doesNotMatch(sheet,/确认归档|删除/);
  const confirm=render({kind:'archive',chat});
  assert.match(confirm,/任务记录 → 查看归档/);
  assert.match(confirm,/确认归档/);
  assert.match(render(undefined,{feedback:{message:'对话已归档',chat:{...chat,archived:true}}}),/查看归档/);
});

test('the move sheet uses the row being edited and offers safe citation for work pinned to a computer',()=>{
  const editor={kind:'move' as const,id:chat.id,subject:chat};
  const html=render(editor,{selected:{...chat,id:'other',folderId:'next'}});
  assert.match(html,/产品<\/span><small>当前项目/);
  assert.doesNotMatch(html,/市场<\/span><small>当前项目/);
  assert.match(html,/移出项目，保留对话/);
  const locked=render({...editor,subject:{...chat,localMoveLocked:true}});
  assert.match(locked,/选取消息到新对话/);
  assert.doesNotMatch(locked,/新建项目|移出项目/);
});

test('a lost project change response can be reconciled only with the exact same conversation and destination',async()=>{
  for(const [folderId,id,confirmed] of [['next','c',true],['elsewhere','c',false],['next','other',false]] as const){
    const calls:string[]=[];
    let submitted;
    const api=(async(path:string,options:RequestInit)=>{
      calls.push((options.method||'GET')+' '+path);
      if(options.method==='PATCH'){
        submitted=JSON.parse(String(options.body));
        throw new Error('response lost');
      }
      return {conversations:[{...chat,id,folderId}]};
    }) as typeof Api;
    const saved=saveProjectChatChange(api,chat,{folderId:'next'});
    if(confirmed)assert.equal((await saved).folderId,'next');
    else await assert.rejects(saved,/还没确认/);
    assert.deepEqual(calls,['PATCH /api/projects/chats/c','GET /api/projects']);
    assert.deepEqual(submitted,{folderId:'next',expected:{title:chat.title,folderId:'p',updatedAt:chat.updatedAt}});
  }
});

test('a rejected project action is never retried or reported as successful',async()=>{
  let calls=0;
  const api=(async()=>{calls++;throw new ApiError('任务还没结束',undefined,409);}) as typeof Api;
  await assert.rejects(saveProjectChatChange(api,chat,{archived:true}),/任务还没结束/);
  assert.equal(calls,1);
});

test('Windows folder picker hints cover project creation and changes, with the confirmed drive in the header',async t=>{
  let userAgent='Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
  t.mock.getter(globalThis,'navigator',()=>({userAgent} as Navigator));
  const guidance=/展开「此电脑」.*D 盘.*E 盘.*文件夹.*请勿选择整个磁盘/;
  assert.match(render({kind:'create'}),guidance);
  assert.doesNotMatch(render({kind:'rename',id:'p'}),guidance);
  const calls:string[]=[];
  const api=(async(path:string)=>{
    calls.push(path);
    return {checkedAt:new Date().toISOString(),validForMs:10_000,ready:true,connected:true,platform:'windows',
      folder:{state:'ready',targetName:'E:\\办公\\采购'},executor:{state:'ready',installedVersion:'0.4.35'},reason:'ready'};
  }) as typeof Api;
  await localDeviceReadinessResource(projectLocalApi(api,'p')).refresh();
  const space={api,index,epoch:0,page:{kind:'chat',id:chat.id},selected:chat,project:index.projects.get('p'),folderOpen:true} as Space;
  const html=renderToStaticMarkup(createElement(ProjectPages,{space,thread:null,home:()=>{}}));
  assert.match(html,guidance);
  assert.match(html,/已授权 · E 盘 · 采购/);
  assert.deepEqual(calls,['/api/me/local-device/readiness?projectId=p']);
  userAgent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  assert.doesNotMatch(render({kind:'create'}),guidance);
});
