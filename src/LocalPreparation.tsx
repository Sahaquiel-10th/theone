import {useEffect, useRef, useState} from 'react';
import type {api as Api} from './oneApi';
import {useLocalDeviceReadiness} from './useLocalDeviceReadiness';
import {localDeviceReadinessResource} from './localDeviceReadinessStore';
import {localPreparationView,performLocalSetup} from './localPreparationState';
import './local-preparation.css';

type Props = {
  api:typeof Api;
  disabled?:boolean;
  onReady?:(button:HTMLButtonElement)=>void;
  readyLabel?:string;
  readyNote?:string;
  onSettings?:()=>void;
  existingTarget?:string;
  hideWhenReady?:boolean;
  projectSetup?:boolean;
};

/** Embed in the original task or composer. Only the parent knows whether
 * the ready button should focus the draft, start or continue that task. */
export function LocalPreparation({api,disabled,onReady,readyLabel='继续这件事',readyNote,onSettings,existingTarget,hideWhenReady,projectSetup}:Props) {
  const readiness=useLocalDeviceReadiness(api);
  const active=useRef<AbortController|null>(null);
  const [pending,setPending]=useState('');
  const [result,setResult]=useState<Awaited<ReturnType<typeof performLocalSetup>>>();
  useEffect(()=>{
    setPending('');setResult(undefined);
    return ()=>{active.current?.abort();active.current=null;};
  },[api,existingTarget]);
  const options={existingTarget,allowNativePicker:!!onReady&&!result,failedInstall:result==='failedInstall'};
  const view=localPreparationView(readiness,options);
  const ready=view.action==='ready';
  const checkBeforeSetup=result==='checkAgain'&&(view.action==='folder'||view.action==='install');
  if(!pending&&hideWhenReady&&(ready||view.action==='checking'))return null;
  // The project page already provides its own native folder picker. Keep
  // installation and its progress here so setup never leads to global grants.
  if(projectSetup&&!pending){
    const device=readiness.status==='confirmed'?readiness.value:undefined;
    if(!device?.connected||!['ready','unselected'].includes(device.folder.state))return null;
    if(device.executor.state==='ready')return null;
  }
  async function act(button:HTMLButtonElement) {
    if(disabled||active.current)return;
    const current=localDeviceReadinessResource(api).getSnapshot();
    if(localPreparationView(current,options).action!==view.action||view.action==='checking')return;
    if(view.action==='ready'){onReady?.(button);return;}
    const controller=new AbortController();
    active.current=controller;
    try{
      const response=await performLocalSetup(api,checkBeforeSetup?'refresh':view.action,controller.signal,setPending);
      if(!controller.signal.aborted)setResult(response);
    }finally{
      if(active.current===controller){active.current=null;setPending('');}
    }
  }
  const message=pending||(ready&&readyNote!==undefined?readyNote:ready&&!onReady?'这台电脑已就绪。请核对原要求后再发送。':
    result==='checkAgain'&&view.action==='folder'&&!existingTarget?'还没确认项目文件夹。请先检查电脑上的选择窗口。':
    result==='checkAgain'&&view.action==='install'?'下载结果尚未确认。请先检查电脑上的提示。':view.message);
  return <div className="local-preparation" data-mode={pending?'pending':view.action}>
    {message&&<span className="local-preparation-note" role="status">{message}</span>}
    {!pending&&view.action!=='checking'&&<div className="local-preparation-actions">
      {(!ready||onReady)?<button type="button" disabled={disabled} onClick={event=>void act(event.currentTarget)}>
        {checkBeforeSetup?'重新检查':ready?readyLabel:view.label}
      </button>:null}
      {view.settings&&onSettings?<button type="button" onClick={onSettings}>电脑设置</button>:null}
    </div>}
  </div>;
}
