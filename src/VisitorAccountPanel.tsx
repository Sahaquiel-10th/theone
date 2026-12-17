import {useCallback,useEffect,useRef,useState} from 'react';
import {PaymentPanel} from './PaymentPanel';
type Me={user:{id:string;username:string};balanceMicros:number;availableMicros:number;rechargeCnyPerPower:number};
class VisitorError extends Error {
  constructor(message:string,readonly status:number,readonly code?:string){super(message);}
}
async function request<T>(path:string,options:RequestInit={},expectedUser?:string):Promise<T>{
  const headers=new Headers(options.headers);headers.set('Content-Type','application/json');if(expectedUser)headers.set('X-ONE-Visitor',expectedUser);
  const r=await fetch(`/api/visitors${path}`,{...options,headers,credentials:'same-origin',cache:'no-store'}),d=await r.json();
  if(!r.ok)throw new VisitorError(d.error||'暂时无法完成',r.status,d.code);
  return d;
}
export function VisitorAccountPanel({required,onChanged,onRefreshed}:{required:boolean;onChanged:()=>void;onRefreshed?:()=>void}){
  const [currentPassword,setCurrentPassword]=useState(''),[newPassword,setNewPassword]=useState('');
  const [me,setMe]=useState<Me>(),[mode,setMode]=useState<'login'|'register'>('login'),[username,setUsername]=useState(''),[password,setPassword]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
  const [revision,setRevision]=useState(0);
  const generation=useRef(0);
  const currentId=useRef<string|undefined>(undefined);
  const identityChanged=useRef(onChanged);
  identityChanged.current=onChanged;
  const adopt=useCallback((next?:Me)=>{
    const changed=currentId.current!==next?.user.id;
    currentId.current=next?.user.id;
    setMe(next);
    if(changed){
      setPassword('');setCurrentPassword('');setNewPassword('');setMessage('');
    }
    return changed;
  },[]);
  const load=useCallback(async(initial=false)=>{
    const token=++generation.current;
    let next:Me|undefined;
    try{
      next=await request<Me>('/me',{signal:AbortSignal.timeout(12000)});
      if(!next?.user?.id)throw new Error('暂时无法确认账号，请稍后刷新。');
    }catch(error){
      if(!(error instanceof VisitorError && error.status===401))throw error;
    }
    if(token!==generation.current)return;
    if(adopt(next)&&!initial)identityChanged.current();
    return next;
  },[adopt]);
  useEffect(()=>{
    void load(true).catch(()=>setMessage('暂时无法确认登录状态，请刷新页面。'));
    const reconcile=()=>{if(!document.hidden)void load().catch(()=>{});};
    document.addEventListener('visibilitychange',reconcile);
    return()=>{generation.current++;document.removeEventListener('visibilitychange',reconcile);};
  },[load]);
  const memberApi=useCallback(async<T,>(path:string,options:RequestInit={})=>{
    const owner=me?.user.id;
    if(!owner||owner!==currentId.current)throw new Error('账号已切换，请重新确认。');
    try{
      const data=await request<T>(path.replace(/^\/api\/me/,''),options,owner);
      if(currentId.current!==owner)throw new Error('账号已切换，请重新确认。');
      return data;
    }catch(error){
      if(error instanceof VisitorError && (error.status===401||error.status===409&&!error.code&&error.message.includes('账号已切换'))){
        await load().catch(()=>{});
      }
      throw error;
    }
  },[me?.user.id,load]);
  async function refreshAccount(){
    const owner=me?.user.id;
    if(!owner||owner!==currentId.current)return;
    const refreshed=await load();
    if(refreshed?.user.id===owner)onRefreshed?.();
  }
  async function auth(){
    setBusy(true);setMessage('');
    try{
      generation.current++;
      const result=await request<{user:Me['user']}>(`/${mode}`,{method:'POST',body:JSON.stringify({username,password})});
      if(!result?.user?.id)throw new Error('登录状态未确认，请刷新页面核对。');
      setPassword('');
      if(currentId.current!==result.user.id){currentId.current=result.user.id;onChanged();}
      await load().catch(()=>setMessage('已登录，暂时无法读取额度。请刷新页面核对。'));
    }catch(e){setMessage(e instanceof Error?e.message:'未能登录');}finally{setBusy(false);}
  }
  async function changePassword(){if(!me)return;setBusy(true);setMessage('');try{await request('/password',{method:'POST',body:JSON.stringify({currentPassword,newPassword})},me.user.id);setCurrentPassword('');setNewPassword('');setMessage('密码已更新，其他设备的访客登录已失效');}catch(e){setMessage(e instanceof Error?e.message:'未能更新密码');}finally{setBusy(false);}}
  async function logout(){
    setBusy(true);setMessage('');
    try{
      generation.current++;
      const result=await request<{ok:boolean}>('/logout',{method:'POST'});
      if(result?.ok!==true)throw new Error();
      generation.current++;
      if(adopt())onChanged();
    }catch{setMessage('退出未确认，请检查网络后再次点「退出账号」。');}finally{setBusy(false);}
  }
  async function refreshManually(){
    setBusy(true);setMessage('');
    try{
      await refreshAccount();
      if(currentId.current===me?.user.id)setRevision(n=>n+1);
    }catch{setMessage('额度还没刷新，请稍后重试。');}
    finally{setBusy(false);}
  }
  return <details open={required&&!me?true:undefined} className="sharing-form visitor-account"><summary>{me?`${me.user.username} · 会员与额度`:required?'登录后使用':'账号与会员（可选）'}</summary>{!me?<><div className="settings-tabs"><button type="button" aria-pressed={mode==='login'} onClick={()=>setMode('login')}>登录</button><button type="button" aria-pressed={mode==='register'} onClick={()=>setMode('register')}>注册</button></div><label>账号<input autoComplete="username" maxLength={64} value={username} onChange={e=>setUsername(e.target.value)}/></label><label>密码<input type="password" autoComplete={mode==='login'?'current-password':'new-password'} maxLength={128} value={password} onChange={e=>setPassword(e.target.value)}/></label>{mode==='register'?<p className="hint">账号 4–32 位，以字母开头，可用数字和下划线；密码至少 10 位。请保存好账号密码。</p>:null}<button type="button" disabled={busy||!username.trim()||!password} onClick={()=>void auth()}>{mode==='login'?'登录':'注册并登录'}</button></>:<>
    <div className="visitor-account-actions">
      <button type="button" disabled={busy} onClick={()=>void refreshManually()}>刷新额度</button>
      <button type="button" disabled={busy} onClick={()=>void logout()}>退出账号</button>
    </div>
    {message?<p role="status">{message}</p>:null}
    <details><summary>修改密码</summary><label>当前密码<input type="password" autoComplete="current-password" maxLength={128} value={currentPassword} onChange={e=>setCurrentPassword(e.target.value)}/></label><label>新密码<input type="password" autoComplete="new-password" minLength={10} maxLength={128} value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label><button type="button" disabled={busy||!currentPassword||newPassword.length<10} onClick={()=>void changePassword()}>更新密码</button></details>
    <PaymentPanel refreshRevision={revision} key={me.user.id} api={memberApi} userId={me.user.id} rate={me.rechargeCnyPerPower} balance={me.balanceMicros} showPriceDetails={false} onPaid={refreshAccount}/>
  </>}{!me&&message?<p role="status">{message}</p>:null}</details>;
}
