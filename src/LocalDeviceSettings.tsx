import { useEffect, useMemo, useRef, useState } from 'react';
import type { api as Api } from './oneApi';
import {windowsFolderHint} from './folderPickerHint';
import './local-device.css';
import {SettingsDialog} from './SettingsControls';
import {localDeviceStatus,localExecutorOffer,type LocalExecutorState} from './localDeviceStatus';
import {localReadinessStatus} from './localDeviceReadiness';
import {useLocalDeviceReadiness} from './useLocalDeviceReadiness';
import {refreshLocalDeviceReadiness,ONE_LOCAL_SETTINGS_EVENT} from './localDeviceReadinessStore';
type ExecutorState=LocalExecutorState;

export function LocalDeviceSettings({ api }: { api: typeof Api }) {
  const [busy, setBusy] = useState(false), [choosing, setChoosing] = useState(false), [error, setError] = useState('');
  const readiness=useLocalDeviceReadiness(api),lastDirectory=useMemo(()=>({value:''}),[api]);
  if(readiness.value?.folder.state==='ready')lastDirectory.value=readiness.value.folder.targetName??'';
  const directory=readiness.value?.folder.targetName??lastDirectory.value;
  const [executor, setExecutor] = useState<ExecutorState>(), [preparing, setPreparing] = useState(false), [executorError, setExecutorError] = useState('');
  const [checking,setChecking]=useState(false);
  const [help,setHelp]=useState<'folder'|'executor'|null>(null);
  const executorRequest=useRef(false);
  async function refreshReadiness(){const result=refreshLocalDeviceReadiness(api);window.dispatchEvent(new Event(ONE_LOCAL_SETTINGS_EVENT));await result;}
  async function checkExecutor(install = false,refreshAfter=true) {
    if(executorRequest.current)return;
    executorRequest.current=true;setChecking(true);setPreparing(install); setExecutorError('');
    try {
      const result=await api<ExecutorState>('/api/me/executor', { method: install ? 'POST' : 'GET' });
      setExecutor(result);
      if(refreshAfter&&!result.preparing)await refreshReadiness();
    }
    catch (e) { setExecutor(undefined);setExecutorError(e instanceof Error ? e.message : '工具状态暂时无法确认，请重新检查');if(refreshAfter)await refreshReadiness(); }
    finally { setPreparing(false);setChecking(false);executorRequest.current=false; }
  }
  async function load(change = false) {
    setBusy(true); setChoosing(change); setError('');
    try {
      if(change)await api<{targetName?:string}>('/api/me/local-device',{method:'POST'});
      await refreshReadiness();
    } catch (e) { setError(e instanceof Error ? e.message : '无法取得电脑设置');await refreshReadiness(); }
    finally { setBusy(false); }
  }
  useEffect(() => { void checkExecutor(false,false); }, [api]);
  useEffect(() => {
    // Poll only after acknowledgement. Never overlap the POST, repeat the
    // installation, or overwrite the final version with a delayed response.
    if (checking || !executor?.preparing) return;
    const timer = window.setTimeout(() => void checkExecutor(), 3000);
    return () => window.clearTimeout(timer);
  }, [api, checking, executor]);
  const preparingTool=preparing||!!executor?.preparing;
  const status=preparingTool?localDeviceStatus(executor,false,true)
    :localReadinessStatus(readiness.value,readiness.status==='idle'||readiness.status==='checking'||checking,readiness.error);
  const offer=preparingTool||readiness.error||!readiness.value?.connected?undefined:localExecutorOffer(executor);
  const checkedAt=readiness.status==='confirmed'&&readiness.value?new Date(readiness.value.checkedAt).toLocaleString('zh-CN'):'';
  const builtin=executor?.installedSource==='builtin';
  const hint=windowsFolderHint(readiness.value?.platform);
  return <div className="local-device-settings local-device-grid" aria-label="电脑设置"><section className="account-panel">
    <header className="settings-card-heading"><h3>ONE 工作文件夹</h3></header>
    <p style={{ overflowWrap: 'anywhere' }}>{directory || (busy||readiness.status==='idle'||readiness.status==='checking' ? '正在查看工作文件夹…' : readiness.value?.folder.state==='unselected' ? '还没选，第一次需要在电脑上做事时再选也行' : '当前还没确认工作文件夹，先检查连接就好')}</p>
    {directory&&readiness.value?.folder.state!=='ready'?<small role="status">正在检查之前选的文件夹，不用重复选择。</small>:null}
    <div className="local-directory-actions"><button type="button" className="primary" disabled={busy || preparingTool || !readiness.value?.connected} onClick={() => void load(true)}>{busy ? choosing ? '请查看电脑上的选择窗口' : '正在检查…' : directory ? '更换工作文件夹' : '选择 ONE 工作文件夹'}</button>
    <button type="button" className="settings-help-button folder-permission-help" aria-label="了解工作文件夹的权限" aria-haspopup="dialog" title="了解工作文件夹的权限" onClick={()=>setHelp('folder')}>ⓘ</button>
    <button type="button" disabled={busy} onClick={() => void load()}>检查文件夹连接</button></div>
    {hint&&<p className="hint">{hint}</p>}
    {checkedAt&&readiness.value?.folder.state==='ready'&&!busy&&!error?<small role="status">文件夹已检查 · {checkedAt}</small>:null}
    <p className="hint">未加入项目的对话默认把文件放在这里。每个项目都有自己的文件夹。</p>
    {error ? <p role="alert">{error}</p> : null}
    </section><section className="account-panel"><header className="settings-card-heading"><h3>在电脑上处理文件</h3><button type="button" className="settings-help-button" aria-label="查看执行工具说明" onClick={()=>setHelp('executor')}>ⓘ</button></header>
    <div className="local-device-readiness" data-readiness={status.state}><strong role="status">{status.title}</strong><p className="hint">{status.description}</p></div>
    {offer?<p role="status">{offer.message}</p>:null}
    {executor?.preparationWarning&&!preparingTool?<p role="alert">{executor.preparationWarning}</p>:null}
    {checkedAt&&!checking&&!executor?.preparing&&!executorError?<small role="status">状态已更新 · {checkedAt}</small>:null}
    <div className="local-directory-actions">
      {offer?.label ? <button type="button" className="primary" disabled={busy || checking || readiness.value?.executor.state==='busy'} onClick={() => void checkExecutor(true)}>{offer.label}</button> : null}
      <button type="button" disabled={checking || preparing || executor?.preparing} onClick={() => void checkExecutor()}>{checking?'正在检查…':'检查工具状态'}</button>
    </div>
    <details className="local-device-details"><summary>工具与版本</summary><dl><div><dt>执行工具</dt><dd>{builtin?'ONE 内置文件工具':'Codex'}</dd></div><div><dt>{builtin?'启动器版本':'当前版本'}</dt><dd>{executor?.installedVersion||'尚未确认'}</dd></div>{executor?.installedVersion?<div><dt>安装方式</dt><dd>{builtin?'随 ONE 启动器提供':executor.installedSource==='existing'?'使用本机已有工具':'由 ONE 准备'}</dd></div>:null}</dl>{executor?.message?<p>{executor.message}</p>:null}</details>
    {executorError||readiness.error ? <p role="alert">{executorError||readiness.error}</p> : null}
    {executor?.error ? <p role="alert">{executor.error}</p> : null}
  </section>{help?<SettingsDialog title={help==='folder'?'这个文件夹会用来做什么？':'执行工具说明'} onClose={()=>setHelp(null)}>{help==='folder'?<><p>选好后，ONE 可以按你的要求在这个文件夹里查看、修改和新建文件。</p><p>如果要访问其他位置，请按系统提示确认。聊天和搜索不用先选文件夹。</p><p>这个选择只在这台电脑上生效。如果 ONE 正在处理文件，等它做完或停止后再更换。</p></>:<p>{builtin?'Windows 使用内置文件工具，随 ONE 启动器一起更新。':executor?.installedVersion?executor.installedSource==='existing'?'ONE 会用电脑上已有的 Codex，保留你的个人设置。':'使用 ONE 准备的 Codex，无需第三方登录。':`ONE 会先检查这台电脑上的 Codex。如果需要下载，会请你确认${executor?.size?`（约 ${Math.ceil(executor.size/1024/1024)} MB）`:''}。`} 检查和安装工具不会启动工作，也不会授予全盘访问权限。</p>}</SettingsDialog>:null}</div>;
}
