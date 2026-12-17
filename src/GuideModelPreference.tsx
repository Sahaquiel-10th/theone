import {useEffect,useRef,useState} from 'react';
import {readQuality,changeQuality,type QualityRequest,type QualityStatus} from './modelQuality';

export function GuideModelPreference({api,current,disabled}:{api:QualityRequest;current:string;disabled:boolean}){
  const [value,setValue]=useState<QualityStatus>();
  const [phase,setPhase]=useState<'checking'|'saving'|'unknown'|'idle'|'saved'|'unchanged'>('checking');
  const version=useRef(0);
  const pending=useRef<boolean|undefined>(undefined);
  async function check(next?:boolean){
    if(next!==undefined)pending.current=next;
    const token=++version.current;
    setPhase(next===undefined?'checking':'saving');
    try{
      const result=await(next===undefined?readQuality(api):changeQuality(api,next,value?.revision));
      if(version.current!==token)return;
      setValue(result);
      const expected=pending.current;
      setPhase(expected===undefined?'idle':expected?result.active?'saved':'unchanged':!result.enabled?'saved':'unchanged');
      pending.current=undefined;
    }catch{if(version.current===token)setPhase('unknown');}
  }
  useEffect(()=>{
    void check();
    return ()=>{version.current++;};
  },[api,current]);
  if(phase==='unknown')return <div className="one-model-result" role="alert">
    <span>暂时无法确认网页制作偏好。请先核对，不用再保存。</span>
    <button type="button" onClick={()=>void check()}>重新核对</button>
  </div>;
  if(!value||phase==='checking')return <p role="status">正在核对网页制作偏好…</p>;
  const paused=value.enabled&&!value.active;
  const busy=phase==='saving'||disabled;
  const ready=value.reason==='ready';
  if(!ready&&!paused)return <p>{value.reason==='fixed'?'当前没有可自动选模型的网页功能。':'当前模型组合暂不支持自动择优，网页按原设置制作。'}</p>;
  return <section className="one-guide-quality" aria-label="操作指南网页">
    <div>
      <strong>操作指南网页</strong>
      <button disabled={busy} type="button" onClick={()=>void check(!value.enabled)}>
        {value.enabled?'关闭自动选择':'开启自动选择'}
      </button>
    </div>
    <p aria-live="polite">
      {phase==='saving'?'正在保存，还没确认生效。':(phase==='saved'?'已保存。':phase==='unchanged'?'未能切换。':'')+
        (paused?'可用模型有变化，自动选择已暂停。接下来按原设置制作。':value.active?'新做分支指南时，ONE 会优先选同类测试中表现更好的模型。':'目前按原设置制作。开启后，ONE 会为分支指南优先选同类测试中表现更好的模型。')}
    </p>
    <p>仅适用于本空间中支持此项的网页功能。已有任务不变，电力消耗可能不同。</p>
    {paused&&<button disabled={busy} type="button" onClick={()=>void check(ready?true:undefined)}>{ready?'按当前配置重新开启':'重新核对'}</button>}
  </section>;
}
