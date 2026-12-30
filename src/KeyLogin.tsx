import {useLayoutEffect,useRef,useState} from 'react';
import {LogOut} from 'lucide-react';
import {OneEye} from './OneEye';
import type {KeyLoginState} from './keySession';

const keySteps:Record<KeyLoginState,[string,string,string]>={
  start:['从 ONE Key 打开','把 ONE Key 插入电脑，打开 U 盘，双击与你的系统对应的 ONE 图标。','已打开，检查登录'],
  expired:['登录链接已过期或已使用','请打开 ONE Key 所在的 U 盘，重新双击 ONE，在新打开的页面继续。刷新旧链接无法重新登录。','已重新打开，检查登录'],
  disconnected:['正在重新连接 ONE Key','请保持原来的 Key 插在这台电脑上。连接恢复后会自动打开，无需重启。','立即检查连接'],
  unavailable:['需要核对账号或 Key','请联系给你开通 ONE 的管理员，核对账号状态和这枚 Key 的绑定。恢复后再从 U 盘双击 ONE。','已恢复，检查登录'],
  upgrade:['需要更新 ONE 启动器','请联系管理员更新 U 盘中的 ONE 启动器。更新完成后，再从 U 盘双击 ONE。','已更新，检查登录'],
  offline:['暂时连不上 ONE','请检查网络后再试。如果网络正常但仍无法连接，请联系管理员。','重新连接'],
  unknown:['还没确认是否登录成功','请先检查网络，再核对登录状态。如果仍未登录，请从 U 盘重新双击 ONE。','核对登录状态'],
  'signed-out':['已退出账号','如需再次登录，请打开 ONE Key 所在的 U 盘，双击 ONE。','已重新打开，检查登录'],
};

export function KeyLogin({state,update,onCheck,onAdmin,retriesExhausted}:{state:KeyLoginState;update:string;onCheck:()=>void;onAdmin:()=>void;retriesExhausted?:boolean}){
  const [title,instruction,action]=state==='disconnected'&&retriesExhausted
    ? ['还没连上 ONE Key','请检查网络和 U 盘，再点“检查连接”。如果启动器已退出，请双击盘里的 ONE。','检查连接']
    : keySteps[state];
  return <main className="one-key-welcome key-entry">
    <OneEye size="hero"/>
    <h1>{update?'重新打开 ONE，完成更新':title}</h1>
    <p role="status">{update||instruction}</p>
    <button type="button" className="primary" onClick={onCheck}>{update?'我已重新打开，检查连接':action}</button>
    <div className="key-login-help">
      <details><summary>第一次使用 ONE Key</summary>
        <p>Mac 请在访达里打开 U 盘，双击 ONE for Mac。Windows 请在文件资源管理器里打开 U 盘，双击 ONE for Windows。浏览器会自动打开登录页面。</p>
      </details>
      <details><summary>已插入 Key，电脑没有反应</summary>
        <p>先确认电脑能看到 U 盘。看不到时请换一个 USB 接口。能看到时，双击盘里的 ONE，并允许它读取 U 盘。若提示 Key 已挂失或凭证无效，请联系管理员核对。</p>
      </details>
      {state!=='expired'?<details><summary>登录链接已过期或已使用</summary>
        <p>登录链接只能用一次。请从 U 盘重新双击 ONE，使用新打开的页面。</p>
      </details>:null}
      <details><summary>还没有 ONE Key</summary>
        <p>请联系邀请你使用 ONE 的人或管理员，领取绑定到自己账号的 ONE Key。</p>
      </details>
    </div>
    <button type="button" className="key-admin-entry" onClick={onAdmin}>超级管理员登录</button>
  </main>;
}

export function LogoutAction({onLogout,returnToLogin=false}:{onLogout:()=>Promise<void>;returnToLogin?:boolean}){
  const [status,setStatus]=useState<'idle'|'pending'|'failed'>('idle');
  const pending=useRef(false);
  const action=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    // In a scrolled settings pane the new explanation may be below the fold.
    if(status==='failed')action.current?.scrollIntoView({block:'nearest',inline:'nearest'});
  },[status]);
  async function logout(){
    if(pending.current)return;
    pending.current=true;setStatus('pending');
    try{await onLogout();}
    catch{pending.current=false;setStatus('failed');}
  }
  return <div className="account-signout" ref={action}>
    <button type="button" disabled={status==='pending'} onClick={()=>void logout()}>
      <LogOut size={14} aria-hidden="true"/>
      {status==='pending'?'正在退出…':status==='failed'?'重试退出':returnToLogin?'退出并返回登录':'退出账号'}
    </button>
    {status==='failed'?<p role="alert">退出未确认，当前页面仍在使用此账号。请检查网络并重试，确认退出后再离开。</p>:null}
  </div>;
}
