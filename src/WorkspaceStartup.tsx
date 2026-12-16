import {useEffect,useState} from 'react';
import {OneEye} from './OneEye';
import {LogoutAction} from './KeyLogin';
import type {AppearanceScene} from './appearancePreferences';
import type {CoordinatorReadFailure} from './coordinatorReadFeedback';

type Recovery={title:string;message:string;action?:string};
// Never render server diagnostics or confuse a failed read with failed work.
const recoveries:Record<CoordinatorReadFailure,Recovery>={
 network:{title:'暂时连不上 ONE',message:'已登录，但对话和任务还没加载出来。请检查网络，ONE 正在自动重试。'},
 timeout:{title:'加载对话和任务超时',message:'已登录，ONE 正在自动重试。你可以稍等，或检查网络后再试。'},
 busy:{title:'工作台服务暂时繁忙',message:'已登录，ONE 正在自动重试。对话和任务加载好后会自动打开。'},
 invalid:{title:'暂时无法读取对话和任务',message:'已登录，ONE 正在重新获取数据。若多次重试仍未打开，请联系管理员。'},
 session:{title:'需要重新确认登录',message:'请先检查登录状态。若登录已过期，请打开 ONE Key 所在的 U 盘，双击 ONE。',action:'检查登录状态'},
 key:{title:'需要用 ONE Key 登录',message:'请打开 ONE Key 所在的 U 盘，双击 ONE。完成后可回到这里检查连接。',action:'检查连接'},
 upgrade:{title:'请更新 ONE Key 启动器',message:'更新后请从 U 盘双击 ONE，再回到这里检查连接。',action:'检查连接'},
 access:{title:'当前账号无法访问此工作台',message:'请联系管理员确认工作台权限，恢复后再试。',action:'重新检查权限'},
 other:{title:'工作台暂时没能打开',message:'ONE 正在自动重试。若仍无法打开，请联系管理员。'},
};

export function workspaceStartupFeedback(failure:CoordinatorReadFailure|undefined,slow:boolean,retried=false):Recovery {
 if(retried&&failure&&(failure==='network'||failure==='busy'||failure==='timeout')){
  return {...recoveries[failure],message:'重试后仍未加载成功。ONE 会继续自动重试。若网络正常但一直打不开，请联系管理员。'};
 }
 if(failure)return recoveries[failure];
 return {
  title:'正在打开工作台',
  message:slow?'已登录，正在加载对话和任务。请稍等，超时后 ONE 会自动重试。':'',
 };
}

/** The authenticated workspace's first read keeps one visual shell throughout. */
export function WorkspaceStartup({scene,failure,waitingForSnapshot=true,onRetry,onLogout}:{
 scene:AppearanceScene;failure?:CoordinatorReadFailure;waitingForSnapshot?:boolean;onRetry:()=>Promise<void>;onLogout?:()=>Promise<void>;
}) {
 const [retrying,setRetrying]=useState(false);
 const [lastRetry,setLastRetry]=useState<CoordinatorReadFailure>();
 const [slow,setSlow]=useState(false);
 useEffect(()=>{
  if(failure||!waitingForSnapshot)return;
  const timer=window.setTimeout(()=>setSlow(true),5000);
  return()=>window.clearTimeout(timer);
 },[failure,waitingForSnapshot]);
 const needsAdminKey=failure==='key'&&Boolean(onLogout);
 const feedback=needsAdminKey
  ? {title:'请从 ONE Key 打开工作台',message:'管理员身份已确认。请插入绑定此账号的 ONE Key，打开 U 盘，双击 ONE for Mac 或 ONE for Windows，在新打开的页面继续。',action:'已重新打开，检查登录'}
  : workspaceStartupFeedback(failure,waitingForSnapshot&&slow,!retrying&&lastRetry===failure);
 return <main className="one-shell one-studio one-fluid-workspace workspace-startup" data-fluid-material="optical" data-fluid-scene={scene} data-workspace-startup={failure?'retry':'loading'}>
  <section className="workspace-startup-surface" aria-label="正在打开 ONE 工作台">
   <div className="workspace-startup-status" role={failure?'alert':'status'}>
    <OneEye mood={failure?'attentive':'thinking'} size="lg" decorative/>
    <h1>{feedback.title}</h1>
    {feedback.message?<p>{feedback.message}</p>:null}
    {failure?<button type="button" disabled={retrying} onClick={()=>{
     setRetrying(true);
     // The scoped read loop supplies the next status and clears it on success.
     void onRetry().catch(()=>{}).finally(()=>{setLastRetry(failure);setRetrying(false);});
    }}>{retrying?'正在检查…':feedback.action??'立即重试'}</button>:null}
    {needsAdminKey&&onLogout?<LogoutAction onLogout={onLogout} returnToLogin/>:null}
   </div>
  </section>
 </main>;
}
