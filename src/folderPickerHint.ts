import type {LocalDeviceReadiness} from './localDeviceReadiness';

// New projects don't have a launcher snapshot yet. The browser can suggest
// wording only. The native picker remains the sole source of a folder grant.
export function windowsFolderHint(platform?:LocalDeviceReadiness['platform']) {
  const windows = platform==='windows'||(!platform||platform==='unknown')&&
    typeof navigator!=='undefined'&&/\bWindows\b/i.test(navigator.userAgent);
  return windows?'展开「此电脑」，进入 D 盘、E 盘等可用磁盘，选择或新建一个文件夹。请勿选择整个磁盘。':'';
}

export const projectFileUse='ONE 可以查看、修改这里的文件，做好的文件也会存到这里。';

type FolderProblem={kind:'cancel'|'retry'|'choose';message:string};

/** Only offer a new choice when we know what happened to the previous
 * selection. On a timeout the launcher may already have changed it. */
export function projectFolderProblem(error:unknown,action:'create'|'check'|'change'):FolderProblem {
  const detail=error instanceof Error?error.message:'';
  const code=error instanceof Error&&'code' in error?error.code:undefined;
  const creating=action==='create';
  if(code==='PROJECT_FOLDER_CANCELLED'||/已取消|没有选择/.test(detail))
    return {kind:'cancel',message:creating?'已取消，项目还没创建。可以重新选择文件夹，或回到 ONE 助理聊天。':'已取消选择。你可以先聊天，需要处理文件时再选。'};
  if(code==='PROJECT_FOLDER_TIMEOUT'||/选择超时/.test(detail))
    return {kind:'retry',message:creating?'选择超时。请关闭电脑上的选择窗口，在「全部项目」里查看项目是否已创建。':'选择超时。请关闭电脑上的选择窗口，点「重新检查」确认当前文件夹。'};
  if(/正在更新 ONE/.test(detail))
    return {kind:'retry',message:'ONE 正在更新，请等更新完成后再选文件夹。'};
  if(code==='ONE_KEY_UPGRADE_REQUIRED'||/更新 ONE 启动器|升级 ONE/.test(detail))
    return {kind:'retry',message:'请先更新 ONE 启动器，再打开 U 盘里的 ONE 选择文件夹。'};
  if(/选择窗口|正在选择/.test(detail))
    return {kind:'retry',message:'电脑上已打开选择窗口，请先选好文件夹或点「取消」。'};
  if(code==='PROJECT_FOLDER_BUSY'||/任务.*执行|还有操作|正在设置/.test(detail))
    return {kind:'retry',message:'ONE 还在这台电脑上工作，请等它结束后再选文件夹。'};
  if(code==='ONE_KEY_REQUIRED'||code==='ONE_KEY_LOGIN_REQUIRED'||/ONE Key|连接已断开|连接已变更|原盘和电脑连接|签名/.test(detail))
    return {kind:'retry',message:'请插好 ONE Key，双击 U 盘里的 ONE 后再试。'};
  if(/permission denied|operation not permitted|权限|未允许|没有.*许可|拒绝访问/i.test(detail))
    return {kind:'choose',message:creating?'ONE 无法访问这个文件夹。请在电脑上允许访问，或选择其他文件夹。':'请在电脑上允许 ONE 访问原文件夹，再点「重新检查」。也可以选择其他文件夹。'};
  if(/系统根目录|不能把|选择的 ONE 工作文件夹不可用|具体文件夹|具体项目文件夹/.test(detail))
    return {kind:'choose',message:'请选择一个可以打开和保存文件的文件夹，别选整个磁盘。'};
  if(/暂时不可用|发生变化|无法打开|文件夹已变化|not a directory|no such file/i.test(detail))
    return {kind:'choose',message:creating?'打不开这个文件夹，请重新选择。':'打不开原文件夹。请把它放回原处再点「重新检查」，或选择其他文件夹。'};
  return {kind:'retry',message:creating?detail||'项目还没创建，请重新选择文件夹。':
    action==='change'?'还没确认文件夹是否已更换。请点「重新检查」查看当前选择。':'还没找到项目文件夹。请检查 ONE Key 和网络连接，再点「重新检查」。'};
}
