export type LocalFolderState='ready'|'unselected'|'unavailable'|'denied'|'unknown';
export type LocalExecutorReadinessState='ready'|'unprepared'|'busy'|'unavailable'|'unknown';
export type LocalDeviceReadinessReason='ready'|'offline'|'folder_unselected'|'folder_unavailable'|'folder_denied'|'executor_unprepared'|'busy'|'unknown';
export type LocalDeviceReadiness={
  checkedAt:string;
  /** Relative server cache remainder; checkedAt is display-only across clocks. */
  validForMs?:number;
  platform?:'macos'|'windows'|'unknown';
  capabilities?:{staticPreview:boolean;taskDirectoryBinding:boolean};
  ready:boolean;
  connected:boolean;
  folder:{state:LocalFolderState;targetName?:string};
  executor:{state:LocalExecutorReadinessState;installedVersion?:string;installedSource?:'existing'|'managed'|'builtin'};
  reason:LocalDeviceReadinessReason;
};
const folderStates:readonly string[]=['ready','unselected','unavailable','denied','unknown'];
const executorStates:readonly string[]=['ready','unprepared','busy','unavailable','unknown'];
const sources:readonly string[]=['existing','managed','builtin'];
const record=(value:unknown):value is Record<string,unknown>=>!!value&&typeof value==='object'&&!Array.isArray(value);
export function localDeviceReadinessReason(value:Pick<LocalDeviceReadiness,'connected'|'folder'|'executor'>):LocalDeviceReadinessReason {
  if(!value.connected)return'offline';
  if(value.executor.state==='busy')return'busy';
  if(value.folder.state==='unselected')return'folder_unselected';
  if(value.folder.state==='denied')return'folder_denied';
  if(value.folder.state==='unavailable')return'folder_unavailable';
  if(value.folder.state!=='ready')return'unknown';
  if(value.executor.state==='unprepared')return'executor_unprepared';
  if(value.executor.state!=='ready')return'unknown';
  return'ready';
}
/** Whitelist only reviewed metadata. A browser snapshot is never execution authority. */
export function parseLocalDeviceReadiness(value:unknown):LocalDeviceReadiness|undefined {
  if(!record(value)||typeof value.checkedAt!=='string'||!Number.isFinite(Date.parse(value.checkedAt))||new Date(value.checkedAt).toISOString()!==value.checkedAt
    ||typeof value.ready!=='boolean'||typeof value.connected!=='boolean'||!record(value.folder)||!record(value.executor)
    ||typeof value.folder.state!=='string'||typeof value.executor.state!=='string'||!folderStates.includes(value.folder.state)||!executorStates.includes(value.executor.state))return;
  const folder:LocalDeviceReadiness['folder']={state:value.folder.state as LocalFolderState};
  if(value.folder.targetName!==undefined){
    if(typeof value.folder.targetName!=='string'||!value.folder.targetName.trim()||value.folder.targetName.length>4096||/[\x00-\x1f\x7f]/.test(value.folder.targetName)||folder.state!=='ready')return;
    folder.targetName=value.folder.targetName;
  }
  if(folder.state==='ready'&&!folder.targetName)return;
  const executor:LocalDeviceReadiness['executor']={state:value.executor.state as LocalExecutorReadinessState};
  if(value.executor.installedVersion!==undefined){
    if(typeof value.executor.installedVersion!=='string'||!/^\d+(?:\.\d+){1,3}(?:[-+][A-Za-z0-9.-]+)?$/.test(value.executor.installedVersion)||value.executor.installedVersion.length>80)return;
    executor.installedVersion=value.executor.installedVersion;
  }
  if(value.executor.installedSource!==undefined){if(typeof value.executor.installedSource!=='string'||!sources.includes(value.executor.installedSource))return;executor.installedSource=value.executor.installedSource as NonNullable<typeof executor.installedSource>;}
  if(executor.state==='ready'&&!executor.installedVersion)return;
  const result:LocalDeviceReadiness={checkedAt:value.checkedAt,ready:value.ready,connected:value.connected,folder,executor,reason:value.reason as LocalDeviceReadinessReason};
  if(value.validForMs!==undefined){if(typeof value.validForMs!=='number'||!Number.isFinite(value.validForMs)||value.validForMs<0||value.validForMs>10_000)return;result.validForMs=value.validForMs;}
  if(value.platform!==undefined){if(!['macos','windows','unknown'].includes(value.platform as string))return;result.platform=value.platform as LocalDeviceReadiness['platform'];}
  if(value.capabilities!==undefined){if(!record(value.capabilities)||typeof value.capabilities.staticPreview!=='boolean'||typeof value.capabilities.taskDirectoryBinding!=='boolean')return;result.capabilities={staticPreview:value.capabilities.staticPreview,taskDirectoryBinding:value.capabilities.taskDirectoryBinding};}
  if(result.reason!==localDeviceReadinessReason(result)||result.ready!==(result.reason==='ready')||!result.connected&&(folder.state!=='unknown'||executor.state!=='unknown'))return;
  return result;
}
/** First-folder selection belongs only to a later explicit execution request, never this probe. */
export function localDeviceCanRequestExecution(value:LocalDeviceReadiness|undefined):boolean {
  return !!value?.connected&&value.executor.state==='ready'&&(value.folder.state==='ready'||value.folder.state==='unselected');
}
export function localReadinessStatus(value:LocalDeviceReadiness|undefined,checking:boolean,error=''):{state:string;title:string;description:string} {
  if(checking)return{state:'checking',title:'正在检查连接',description:'正在核对当前连接、工作文件夹和执行工具。'};
  const reason=error?'unknown':value?.reason??'unknown';
  const copy:Record<LocalDeviceReadinessReason,[string,string]>={
    ready:['可以处理文件了','ONE 可以在选好的文件夹里查看、修改和新建文件。'],
    offline:['当前电脑连接已断开','请插好 ONE Key 再检查连接。之前选的文件夹会保留。'],
    folder_unselected:['还没选择工作文件夹','选个文件夹，ONE 会把做好的文件放在那里。'],
    folder_unavailable:['工作文件夹暂时不可用','请把文件夹放回原处，或选择其他文件夹。'],
    folder_denied:['ONE 没有权限打开这个文件夹','请检查 macOS 的文件访问权限，再检查原工作文件夹。'],
    executor_unprepared:['还需要准备文件工具','文件夹已选好，准备好工具就能开始工作。'],
    busy:['这台电脑正忙','请等这次操作结束后再检查。'],
    unknown:['还没确认电脑连接','请确认 ONE Key 已插好，再检查连接。'],
  };
  return{state:reason,title:copy[reason][0],description:copy[reason][1]};
}
