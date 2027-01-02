import {useEffect,useRef,useState} from 'react';
import type {PowerReceipt,powerControlPreview} from '../server/adminPowerControls';
import {adminRead} from './adminRead';
import {confirmAction} from './ConfirmAction';
import {formatOneNumber} from './oneNumber';

type Api=<T>(url:string,options?:RequestInit)=>Promise<T>;
type Preview=ReturnType<typeof powerControlPreview>;
type Recipient={id:string;username:string;enabled:boolean;profile?:{displayName?:string};defaultWorkspaceId?:string;oneNumber?:string};
type Pending={userId:string;kind:'gift'|'reset';payload:Record<string,unknown>};
export const powerAmount=(micros:number)=>(micros/1e6).toLocaleString('zh-CN',{maximumFractionDigits:6});

export function PowerConfirmation({receipt,username,onLedger}:{receipt:PowerReceipt&{remark?:string};username:string;onLedger?:()=>void}){
  const gift=receipt.kind==='gift';
  return <div role="status" className="account-receipt">
    <strong>{gift?'已赠送给 '+username+' '+powerAmount(receipt.amountMicros)+' 电力':'本期套餐额度已恢复'}</strong>
    {receipt.availableBeforeMicros!==undefined&&receipt.availableAfterMicros!==undefined&&
      <span>实际可用 {powerAmount(receipt.availableBeforeMicros)} → {powerAmount(receipt.availableAfterMicros)}</span>}
    <span>{gift?'永久电力':'本期剩余'} {powerAmount(receipt.beforeMicros)} → {powerAmount(receipt.afterMicros)}</span>
    {receipt.remark&&<small>备注 · {receipt.remark}</small>}
    <small>流水号 <bdi>{receipt.entryId}</bdi></small>
    {onLedger&&<button type="button" className="secondary" onClick={onLedger}>查看电力流水</button>}
  </div>;
}

export function AdminPowerControls({actorId,users,api,reload,recipient,onLedger}:{
  actorId:string;users:Recipient[];api:Api;reload:()=>Promise<void>;recipient?:Recipient;onLedger?:(result:PowerReceipt)=>void;
}){
  const [userId,setUserId]=useState(recipient?.id??''),[amount,setAmount]=useState('10'),[remark,setRemark]=useState('');
  const [preview,setPreview]=useState<Preview|null>(null),[loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [receipt,setReceipt]=useState<(PowerReceipt&{remark?:string})|null>(null);
  const pending=useRef<Pending|null>(null),lock=useRef(false);
  const [recovery,setRecovery]=useState(false),[storageError,setStorageError]=useState(false),[retry,setRetry]=useState(0);
  const storageKey='one-account-power-pending:'+actorId;
  const identity=recipient??users.find(u=>u.id===userId);
  const expected=identity?.defaultWorkspaceId;

  useEffect(()=>{
    try{
      const stored=localStorage.getItem(storageKey);
      if(!stored)return;
      const p=JSON.parse(stored) as Pending;
      if(!p.userId||!['gift','reset'].includes(p.kind)||typeof p.payload?.operationId!=='string')throw Error();
      if(recipient&&recipient.id!==p.userId){
        setStorageError(true);
        setNotice('另一个账号有待确认的操作。请到「充值与赠送 → 账户额度」核对，再重新打开这里。');
        return;
      }
      pending.current=p;setUserId(p.userId);setRecovery(true);
      setNotice('上次操作还没取得确认，请先核对。核对沿用同一流水，不会重复入账。');
    }catch{
      setStorageError(true);setNotice('无法读取操作记录，暂未开放提交，请检查浏览器存储。');
    }
  },[storageKey,recipient?.id]);

  async function readPreview(id:string){
    const data=await adminRead(signal=>api<Preview>('/api/admin/users/'+encodeURIComponent(id)+'/power-controls',{signal}));
    if(data.userId!==id||expected&&data.workspaceId!==expected)throw Error('所属空间已变化，请刷新账号列表再试。');
    return data;
  }
  useEffect(()=>{
    let current=true;setPreview(null);
    if(!userId){setLoading(false);return;}
    setLoading(true);
    readPreview(userId).then(p=>{if(current)setPreview(p);})
      .catch(e=>{if(current)setNotice(e instanceof Error?e.message:'额度读取失败，请重试');})
      .finally(()=>{if(current)setLoading(false);});
    return()=>{current=false;};
  },[userId,api,expected,retry]);

  async function submit(kind:'gift'|'reset'){
    if(lock.current||storageError)return;lock.current=true;setBusy(true);
    try{
      let p=pending.current;
      if(!p){
        if(!preview||preview.userId!==userId)throw Error('先选择账号并等额度读取完成');
        if(kind==='gift'&&(!Number.isSafeInteger(Number(amount)*1e6)||Number(amount)<=0||Number(amount)>1e6||!remark.trim()))throw Error('请输入有效电力和赠送备注');
        const period=preview.current;
        if(kind==='reset'&&!period)throw Error('这个账号当前没有生效中的套餐');
        const name=[identity?.profile?.displayName,formatOneNumber(identity?.oneNumber),preview.username].filter(Boolean).join(' · ');
        if(!await confirmAction({
          title:kind==='gift'?'确认赠送电力':'重置本期套餐额度',
          message:kind==='gift'?'给 '+name+' 赠送 '+amount+' 永久电力？\n备注 · '+remark.trim():name+'，本期剩余 '+powerAmount(period!.remainingMicros)+' → '+powerAmount(period!.grantedMicros)+' 电力',
          details:kind==='reset'?['保留原到期日、永久电力、后续月份和正在使用的预留。']:undefined,
          confirmLabel:kind==='gift'?'确认赠送':'恢复本期额度'
        }))return;
        if(localStorage.getItem(storageKey))throw Error('另有操作尚未核对，请重新打开账户额度。');
        const base={operationId:crypto.randomUUID(),expectedWorkspaceId:preview.workspaceId};
        p={userId,kind,payload:kind==='gift'?{...base,power:Number(amount),title:remark.trim()}:
          {...base,periodId:period!.id,expectedRemainingMicros:period!.remainingMicros,expectedGrantedMicros:period!.grantedMicros}};
        // Persist BEFORE sending. A retry must use exactly this actor, target and payload.
        localStorage.setItem(storageKey,JSON.stringify(p));pending.current=p;setRecovery(true);
      }
      if(p.userId!==userId||recipient&&p.userId!==recipient.id)throw Error('请先回到原账号核对上次操作。');
      setReceipt(null);setNotice('');
      const {result}=await api<{result:PowerReceipt}>('/api/admin/users/'+encodeURIComponent(p.userId)+'/'+(p.kind==='gift'?'power':'reset-membership'),{method:'POST',body:JSON.stringify(p.payload)});
      if(result?.kind!==p.kind||!result?.entryId)throw Error('未取得完整入账回执');
      if(localStorage.getItem(storageKey)===JSON.stringify(p))localStorage.removeItem(storageKey);
      pending.current=null;setRecovery(false);setRemark('');
      setReceipt({...result,remark:p.kind==='gift'?String(p.payload.title):undefined});
      try{
        const [fresh]=await Promise.all([readPreview(p.userId),reload()]);setPreview(fresh);
      }catch{setPreview(null);setNotice('已成功入账，页面刷新失败。请刷新查看，不要重复操作。');}
    }catch(error){
      const message=error instanceof Error?error.message:'操作未确认';
      if(message.includes('本期额度已变化')||message.includes('所属空间已变化')){
        if(localStorage.getItem(storageKey)===JSON.stringify(pending.current))localStorage.removeItem(storageKey);
        pending.current=null;setRecovery(false);setPreview(null);setRetry(r=>r+1);
      }
      setNotice(message+(pending.current?' 请核对上次操作，不要另开一次。':''));
    }finally{lock.current=false;setBusy(false);}
  }

  return <section className="admin-form account-power-controls" aria-label="账户额度操作">
    {!recipient&&<>
      <h3>账户额度</h3>
      <label>选择用户<select aria-label="额度操作用户" value={userId} disabled={busy||recovery||storageError} onChange={e=>{setUserId(e.target.value);setNotice('');setPreview(null);setReceipt(null);setRemark('');}}>
        <option value="">请选择账号</option>
        {users.filter(u=>u.enabled).map(u=><option key={u.id} value={u.id}>{u.profile?.displayName||u.username} · {u.username}</option>)}
      </select></label>
    </>}
    {loading?<p role="status">正在读取额度…</p>:!preview&&userId?
      <button className="secondary" type="button" disabled={busy} onClick={()=>{setNotice('');setRetry(r=>r+1);}}>重新读取额度</button>
      :preview&&!recipient?<p>实际可用 {powerAmount(preview.availableMicros)} · 永久电力 {powerAmount(preview.balanceMicros)}<br/>{preview.current?<>本期剩余 {powerAmount(preview.current.remainingMicros)} / {powerAmount(preview.current.grantedMicros)} 电力{preview.current.reservedMicros>0?'（其中 '+powerAmount(preview.current.reservedMicros)+' 已预占）':''}</>:'当前没有生效中的套餐'}</p>:null}
    {receipt&&<PowerConfirmation receipt={receipt} username={identity?.profile?.displayName??preview?.username??identity?.username??userId} onLedger={onLedger?()=>onLedger(receipt):undefined}/>}
    {notice?<p className="notice" role="status">{notice}</p>:null}
    {recovery?<button type="button" className="primary" disabled={busy} onClick={()=>void submit(pending.current!.kind)}>{busy?'核对中…':'核对上次操作'}</button>:<>
      <fieldset disabled={busy||storageError||!preview}>
        <legend>赠送永久电力</legend>
        <label>电力数量<input type="number" min="0.000001" max="1000000" step="0.000001" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <label>赠送备注<input value={remark} maxLength={80} onChange={e=>setRemark(e.target.value)} placeholder="例如，本次故障补偿"/></label>
        <button type="button" className="primary" onClick={()=>void submit('gift')}>确认赠送</button>
      </fieldset>
      {preview?.current&&<details className="quiet-details"><summary>恢复本期套餐额度</summary>
        <p className="hint">本期剩余将从 {powerAmount(preview.current.remainingMicros)} 恢复至 {powerAmount(preview.current.grantedMicros)} 电力。保留到期日和永久电力。</p>
        <button type="button" className="secondary" disabled={busy||storageError||preview.current.remainingMicros===preview.current.grantedMicros} onClick={()=>void submit('reset')}>恢复本期额度</button>
      </details>}
    </>}
  </section>;
}
