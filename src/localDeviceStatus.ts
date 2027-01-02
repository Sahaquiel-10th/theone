export type LocalExecutorState = {
  available: boolean;
  preparing?: boolean;
  phase?: string;
  installedVersion?: string;
  installedSource?: 'existing' | 'managed' | 'builtin';
  updateAvailable?: boolean;
  preparationWarning?: string;
  version?: string;
  size?: number;
  message?: string;
  error?: string;
};

/** The release and update decision come from the server's signed catalog.
 * The only writable action is the existing, explicitly confirmed POST. */
export function localExecutorOffer(executor?:LocalExecutorState):{message:string;label?:string}|undefined {
  if(!executor?.available||executor.preparing||executor.installedSource==='builtin'||!executor.version)return;
  const {installedVersion:current,version,size}=executor;
  const download=size&&size>0?' · 约 '+Math.ceil(size/1024/1024)+' MB':'';
  if(!current)return {message:'Codex '+version+download+'，在电脑上确认后下载。',label:'准备 Codex'};
  if(executor.installedSource!=='managed')return {message:'使用本机已有的 Codex '+current+'。请通过原安装方式更新。'};
  if(executor.updateAvailable===true&&version!==current)return {
    message:'当前 Codex '+current+download+'，在电脑上确认后下载新版。',label:'更新到 Codex '+version,
  };
  return {message:'Codex '+current+' · 由 ONE 管理'};
}

/** Readiness is based on confirmed state, never on an installation channel. */
export function localDeviceStatus(executor:LocalExecutorState|undefined,checking:boolean,preparing:boolean,requestError='') {
  if(preparing||executor?.preparing){
    const stages:Record<string,string>={confirming:'等待电脑确认',downloading:'正在下载执行工具',verifying:'正在安装并检查',checking:'正在检查本机工具'};
    return {state:'preparing',title:stages[executor?.phase||'confirming']||'正在准备文件工具',description:'准备好后就能开始工作。'};
  }
  if(checking)return {state:'checking',title:'正在检查连接',description:'请稍候。'};
  if(requestError||executor?.error)return {state:'unconfirmed',title:'还没确认电脑连接',description:'保持 ONE Key 连接后，重新检查。'};
  if(executor?.available&&executor.installedSource==='builtin'&&executor.installedVersion)return {state:'ready',title:'内置文件工具已连接',description:'可以在选好的文件夹里查看、修改和新建文件，无需另装工具。'};
  if(executor?.installedVersion)return {state:'ready',title:'可以处理文件了',description:'可以按你的要求创建和整理文件。'};
  if(executor?.available)return {state:'setup',title:'还需要准备文件工具',description:'点下方按钮，检查并准备好工具。'};
  return {state:'unconfirmed',title:'还没确认电脑连接',description:'连接 ONE Key 后，重新检查。'};
}
