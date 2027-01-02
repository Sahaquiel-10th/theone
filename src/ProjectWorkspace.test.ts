import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import test from 'node:test';
import {createElement,type ComponentProps} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {localDeviceReadinessResource} from './localDeviceReadinessStore';
import {projectLocalApi} from './projectFolderApi';
import {projectFolderProblem} from './folderPickerHint';
import {buildDirectory,type ProjectChat} from './projectDirectory';
import {ApiError,type api as Api} from './oneApi';
import {saveProjectChatChange} from './projectChatChange';

const css=registerHooks({load(url,context,next){
  return url.endsWith('.css')?{format:'module',source:'',shortCircuit:true}:next(url,context);
}});
const {ProjectControls,ProjectPages,ProjectRail}=await import('./ProjectWorkspace');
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

function rail(directory:Space['index'],selected?:ProjectChat){
  const space={index:directory,selected,project:directory.projectFor(selected),
    page:selected?{kind:'chat',id:selected.id}:{kind:'assistant'}} as Space;
  return renderToStaticMarkup(createElement(ProjectRail,{space,active:true,home:()=>{},tools:null}));
}

test('an expanded project keeps its recent conversations and marks only the selected project row',()=>{
  const current={...chat,lastUserAt:chat.createdAt};
  const data=buildDirectory({projects:[...index.list],conversations:[current,{...current,id:'main',coordinatorMain:true,title:'内部助理对话'}]});
  const html=rail(data,current);
  assert.match(html,/最近对话.*aria-label="最近对话 · 产品 · 调研提纲".*data-expanded="true".*aria-current="true" aria-label="产品 · 调研提纲"/);
  assert.equal(html.match(/aria-current=/g)?.length,1);
  assert.doesNotMatch(html,/全部项目 ·|更多项目|内部助理对话/);
  assert.match(html,/aria-label="全部项目"[^>]*class="one-project-compact"/);
});

test('section toggles lead with aligned chevrons and creating a project is distinct from starting a chat',()=>{
  const html=rail(index,chat);
  for(const title of ['最近对话','项目']){
    assert.match(html,new RegExp('<button[^>]*aria-expanded="true"[^>]*><svg[^>]*lucide-chevron-down[^>]*>.*?</svg>'+title+'</button>'));
  }
  assert.match(html,/class="directory-create" aria-label="新建项目"[^>]*><svg[^>]*lucide-folder-plus[^>]*>.*?<\/svg>新建<\/button>/);
  assert.match(html,/aria-label="在产品中新建对话"/);
});

test('empty and newly created projects keep navigation available before the first user message',()=>{
  const empty=rail(buildDirectory({projects:[],conversations:[]}));
  assert.match(empty,/最近对话.*暂无最近对话.*aria-label="新建项目".*点 \+ 新建项目/);
  assert.doesNotMatch(empty,/更多项目|历史项目/);
  const fresh=rail(index,chat);
  assert.match(fresh,/暂无最近对话.*aria-current="true" aria-label="产品 · 调研提纲"/);
});

test('a project or conversation outside the sidebar limits remains reachable when selected from search',()=>{
  const projects=Array.from({length:9},(_,i)=>({id:'p'+i,name:'项目'+i,createdAt:chat.createdAt,pinned:i<8}));
  const conversations=Array.from({length:8},(_,i)=>({...chat,folderId:'p8',id:'c'+i,title:'提纲'+i,lastUserAt:'2026-12-2'+i}));
  const legacy={...chat,id:'history',folderId:undefined,projectChat:false};
  const html=rail(buildDirectory({projects,conversations:[legacy,...conversations]}),conversations[0]);
  assert.match(html,/aria-current="true" aria-label="项目8 · 提纲0".*查看全部 8 段.*更多项目.*历史项目/);
  assert.equal(html.match(/aria-label="最近对话 ·/g)?.length,4);
  assert.equal(html.match(/class="directory-node"/g)?.length,8);
  assert.equal(html.match(/aria-current=/g)?.length,1);
});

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
  assert.match(confirm,/「已归档」/);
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

test('creating a project explains the folder before the optional name and focuses the primary action',()=>{
  const form=render({kind:'create'});
  assert.match(form,/这个项目放在哪个文件夹？.*查看、修改这里的文件.*做好的文件也会存到这里.*项目名称.*可选.*不填就用文件夹名/);
  assert.match(form,/create-from-folder[^>]*data-dialog-focus[^>]*aria-describedby=.*选择文件夹/);
  assert.doesNotMatch(form,/选择本机文件夹|本机执行|读写|[Cc]odex|执行记录/);
  const waiting=render({kind:'create'},{busy:true});
  assert.match(waiting,/正在等你选择.*选择或新建文件夹.*自动创建项目.*「取消」可返回/);
  assert.doesNotMatch(render({kind:'rename',id:'p'}),/选择文件夹|不填就用文件夹名/);
});

test('folder feedback distinguishes lost results, cancelled changes, denied access and an update in progress',()=>{
  const failure=(msg:string,code?:string)=>new ApiError(msg,undefined,409,code);
  const cancelled=failure('已取消选择，原授权目录保持不变');
  assert.equal(projectFolderProblem(cancelled,'change').kind,'cancel');
  assert.match(projectFolderProblem(cancelled,'create').message,/项目还没创建/);
  const timeout=projectFolderProblem(failure('选择超时','PROJECT_FOLDER_TIMEOUT'),'change');
  assert.equal(timeout.kind,'retry');
  assert.match(timeout.message,/重新检查/);
  assert.doesNotMatch(timeout.message,/未更换|已更换|仍使用原文件夹/);
  const denied=projectFolderProblem(failure('Operation not permitted /private/path'),'check');
  assert.equal(denied.kind,'choose');
  assert.match(denied.message,/允许 ONE 访问原文件夹.*重新检查.*选择其他文件夹/);
  assert.doesNotMatch(denied.message,/private/);
  assert.match(projectFolderProblem(failure('已选的 ONE 工作文件夹位置发生变化。'),'check').message,/放回原处/);
  assert.match(projectFolderProblem(failure('正在更新 ONE，请连接新版后再选择工作目录。','PROJECT_FOLDER_BUSY'),'change').message,/等更新完成/);
  assert.match(projectFolderProblem(failure('请先升级 ONE','ONE_KEY_UPGRADE_REQUIRED'),'change').message,/更新 ONE 启动器/);
  assert.match(projectFolderProblem(failure('请先核对本机任务的执行状态，结束后再选择文件夹。'),'create').message,/等它结束/);
  assert.match(projectFolderProblem(failure('请选择文件夹','ONE_KEY_REQUIRED'),'check').message,/插好 ONE Key/);
});

test('Windows picker guidance belongs to the project and repair dialog, not the conversation header',async t=>{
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
  const device=localDeviceReadinessResource(projectLocalApi(api,'p'));
  await device.refresh();
  assert.equal(device.getSnapshot().value?.folder.targetName,'E:\\办公\\采购');
  const space={api,index,epoch:0,page:{kind:'chat',id:chat.id},selected:chat,project:index.projects.get('p'),folderOpen:true} as Space;
  const html=renderToStaticMarkup(createElement(ProjectPages,{space,thread:null,home:()=>{}}));
  assert.match(html,guidance);
  assert.match(html,/「产品」的对话共用这个文件夹/);
  const header=renderToStaticMarkup(createElement(ProjectPages,{space:{...space,folderOpen:false},thread:null,home:()=>{}}));
  assert.match(header,/project-breadcrumb.*产品.*调研提纲/);
  assert.doesNotMatch(header,/已授权|project-folder-button|选择文件夹|此电脑|采购/);
  const overview=renderToStaticMarkup(createElement(ProjectPages,{space:{...space,folderOpen:false,page:{kind:'project',id:'p'}},thread:null,home:()=>{}}));
  assert.match(overview,/项目文件夹/);
  assert.match(overview,guidance);
  assert.match(overview,/选择文件夹/);
  assert.deepEqual(calls,['/api/me/local-device/readiness?projectId=p']);
  userAgent='Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
  assert.doesNotMatch(render({kind:'create'}),guidance);
});
