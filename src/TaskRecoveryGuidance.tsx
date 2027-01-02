import {useState} from 'react';
import {recoveryGuidance} from './recoveryGuidance';
import type {TaskRecovery} from './taskRecovery';
import type {TaskWorkflowView} from './taskWorkflowView';

function RecoveryRequestId({id}:{id:string}){
 const [label,setLabel]=useState('复制编号');
 return <small className="recovery-request-id">
  <span>问题编号：<span>{id}</span></span>
  <button type="button" onClick={async()=>{
   try{await navigator.clipboard.writeText(id);setLabel('已复制');}
   catch{setLabel('请手动复制编号');}
  }}><span aria-live="polite">{label}</span></button>
 </small>;
}

export function CheckTimeoutResult({onCheck,disabled}:{onCheck:()=>Promise<unknown>;disabled:boolean}){
 const [state,setState]=useState<'idle'|'checking'|'checked'|'failed'>('idle');
 return <>
  <button type="button" disabled={disabled||state==='checking'} onClick={async()=>{
    setState('checking');
    try{await onCheck();setState('checked');}
    catch{setState('failed');}
  }}>{state==='checking'?'正在核对…':'核对已有结果'}</button>
  {state==='checked'?<span role="status">已重新读取原对话。</span>:state==='failed'?<span role="alert">暂时无法读取原对话，请稍后再核对。</span>:null}
 </>;
}

export function TaskRecoveryGuidance({recovery,workflow,compact=false}:{recovery:TaskRecovery;workflow?:TaskWorkflowView;compact?:boolean}){
 const guide=recoveryGuidance({recovery,workflow});
 return <div className="task-recovery-guidance" data-recovery-mode={guide.automatic?'automatic':recovery.kind}>
  {guide.completed.length?<p><strong>已完成：</strong>{guide.completed.slice(-3).join('、')}{guide.completed.length>3?'等':''}。</p>:null}
  {guide.step?<p><strong>{guide.automatic?'正在处理：':'停在：'}</strong>{guide.step}</p>:null}
  <p>{compact&&recovery.modelTimeout?<strong>回复超时。</strong>:null}{guide.reason}</p>
  {!guide.next||compact&&recovery.kind==='input'?null:<p role="status"><strong>{guide.automatic?'不用操作。':'下一步：'}</strong>{guide.next}</p>}
  {recovery.requestId&&/^(?:req|coord|work|status)_[A-Za-z0-9_-]{1,120}$/.test(recovery.requestId)?<RecoveryRequestId key={recovery.requestId} id={recovery.requestId}/>:null}
  {!compact&&guide.completed.length>3?<details><summary>查看全部已完成步骤</summary><ul>{guide.completed.map((title,index)=><li key={index}>{title}</li>)}</ul></details>:null}
 </div>;
}
