import type {api as Api} from './oneApi';
import type {LocalExecutorState} from './localDeviceStatus';
import {localDeviceReadinessResource, refreshLocalDeviceReadiness, type LocalReadinessSnapshot} from './localDeviceReadinessStore';
import {windowsFolderHint} from './folderPickerHint';

type LocalSetup = 'folder' | 'install' | 'refresh';
type LocalPreparationView = {
  action: LocalSetup | 'ready' | 'checking';
  message: string;
  label?: string;
  settings?: boolean;
};
type Options = {
  existingTarget?: string;
  allowNativePicker?: boolean;
  failedInstall?: boolean;
};
const refresh = (message:string, settings=false): LocalPreparationView => ({
  action:'refresh', label:'重新检查', message, settings
});

/** UI hints only. The server verifies the actual user, device, folder and
 * task on each request. A previous target must not silently change. */
export function localPreparationView(snapshot: LocalReadinessSnapshot, options: Options={}): LocalPreparationView {
  if(snapshot.status==='checking'||snapshot.status==='idle')return {action:'checking',message:'正在检查这台电脑…'};
  const device=snapshot.status==='confirmed'?snapshot.value:undefined;
  if(!device)return refresh('还没确认这台电脑的状态。请检查网络和 ONE Key 连接。');
  if(!device.connected)return {action:'refresh',label:'检查连接',message:'电脑已断开。插好 ONE Key，再双击 U 盘里的 ONE。'};
  const {executor, folder}=device;
  if(executor.state==='busy')return refresh('这台电脑还有操作没结束。等它结束后再检查。');
  if(folder.state==='denied')return refresh('请在电脑上允许 ONE 访问原项目文件夹，再回来检查。',true);
  if(folder.state==='unknown')return refresh('还没核对到项目文件夹。请检查原位置。',true);
  if(options.existingTarget&&folder.targetName!==options.existingTarget){
    return {action:'folder',message:'需要使用原项目文件夹，请选回「'+options.existingTarget+'」。',label:'选择原文件夹'};
  }
  if(folder.state==='unavailable')return refresh('原项目文件夹无法打开。请恢复原位置后再检查。',true);
  if(executor.state==='unavailable')return refresh('暂时无法处理文件。请到「设置 → 这台电脑」检查工具状态。',true);
  if(executor.state!=='ready'){
    if(device.platform==='macos'&&executor.installedSource!=='builtin'&&
      (executor.state==='unprepared'||(executor.state==='unknown'&&options.failedInstall))){
      return {action:'install',label:'准备 Codex',message:options.failedInstall?'Codex 没有准备好。需要时可以再试。':'这台电脑还没准备好 Codex。'};
    }
    return refresh(device.platform==='windows'?'还没确认 Windows 内置文件工具。请重新打开 U 盘里的 ONE。':'还没连上文件工具。请检查 ONE Key 连接。',true);
  }
  if(folder.state==='unselected'){
    const hint=windowsFolderHint(device.platform);
    if(options.allowNativePicker)return {action:'ready',message:hint?'开始后，在弹窗中'+hint:'开始时，请在电脑弹出的窗口里选择项目文件夹。'};
    return {action:'folder',message:hint||'选个文件夹，ONE 会在里面处理和保存文件。',label:'选择项目文件夹'};
  }
  if(!device.ready)return refresh('还没核对到项目文件夹。请检查原位置。',true);
  return {action:'ready',message:'这台电脑已就绪。'};
}

function phaseMessage(phase:unknown){
  switch(phase){
    case 'confirming':return '请在电脑上确认下载 Codex。';
    case 'downloading':return '正在下载 Codex…';
    case 'verifying':return '正在安装并检查 Codex…';
    default:return '正在检查 Codex…';
  }
}
function delay(signal:AbortSignal) {
  return new Promise<void>(resolve=>{
    const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);resolve();};
    const timer=setTimeout(done,3_000);
    signal.addEventListener('abort',done,{once:true});
  });
}

type SetupResult = 'checked' | 'checkAgain' | 'failedInstall';
const inFlight=new WeakSet<typeof Api>();

/** Only a user gesture starts setup. The 202 response means dispatched,
 * never installed. Follow-up requests are strictly reads, never a retry of
 * the native dialog or the work. Bound checks to the launcher's 9 min limit. */
export async function performLocalSetup(
  api: typeof Api, action: LocalSetup, signal: AbortSignal, report: (message:string)=>void,
  wait=delay
):Promise<SetupResult> {
  if(signal.aborted||inFlight.has(api))return 'checkAgain';
  inFlight.add(api);
  const resource=localDeviceReadinessResource(api);
  let outcome:SetupResult='checked';
  try{
    if(action==='folder'){
      report('请在电脑上选择项目文件夹。');
      await api('/api/me/local-device',{method:'POST',signal:AbortSignal.timeout(130_000)});
    }
    if(action==='install'){
      report('正在准备 Codex…');
      let status=await api<LocalExecutorState>('/api/me/executor',{method:'POST',signal:AbortSignal.timeout(20_000)});
      const deadline=performance.now()+540_000;
      for(let i=0;i<180&&status?.preparing===true&&performance.now()<deadline;i++){
        if(signal.aborted)return 'checkAgain';
        report(phaseMessage(status.phase));
        await wait(signal);
        if(signal.aborted)return 'checkAgain';
        status=await api<LocalExecutorState>('/api/me/executor',{method:'GET',signal:AbortSignal.timeout(15_000)});
      }
      if(status?.preparing||!status?.installedVersion)outcome='checkAgain';
    }
  }catch{
    // Even when the response was lost, the native action may have succeeded.
    outcome='checkAgain';
  }finally{
    try{
      if(!signal.aborted){
        report('正在核对这台电脑…');
        await refreshLocalDeviceReadiness(api);
      }
    }finally{inFlight.delete(api);}
  }
  if(signal.aborted)return 'checkAgain';
  const device=resource.getSnapshot().value;
  // A declined native download leaves the shared probe in "unknown" until
  // the next install. Only offer a retry after checking the actual tool.
  if(device?.connected&&device.platform==='macos'&&device.executor.state==='unknown'){
    try{
      const status=await api<LocalExecutorState>('/api/me/executor',{method:'GET',signal:AbortSignal.timeout(15_000)});
      if(status?.available===true&&status.preparing===false&&!status.installedVersion&&status.error)return 'failedInstall';
    }catch{return 'checkAgain';}
  }
  return outcome;
}
