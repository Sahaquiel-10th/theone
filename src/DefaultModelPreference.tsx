import {useEffect, useState} from 'react';
import {ChevronDown} from 'lucide-react';
import {GuideModelPreference} from './GuideModelPreference';
import type {QualityRequest} from './modelQuality';
import {modelInUse, type ModelPreference} from './modelPreference';
import {SearchPicker} from './SettingsControls';
import './default-model-preference.css';

export function DefaultModelPreference({value,pinnedId,onSelect,onCheck,api}:{
  api?:QualityRequest;
  value:ModelPreference;
  pinnedId?:string;
  onSelect:(id:string)=>Promise<void>;
  onCheck:()=>Promise<void>;
}){
  const {models,defaultModelId,phase,requestedId,selection}=value;
  const [open,setOpen]=useState(false);
  // A model may have been added or withdrawn while this tab was open.
  useEffect(()=>{if(api)void onCheck();},[api,onCheck]);
  const options=models.filter(m=>m.kind==='chat').map(m=>({value:m.id,label:m.name}));
  const name=(id?:string)=>models.find(model=>model.id===id)?.name;
  const busy=phase==='saving'||phase==='checking';
  const unresolved=phase==='unavailable'||phase==='unknown';
  const chat=modelInUse(value,'chat'),task=modelInUse(value,'task');
  const chosen=selection==='chosen'||!selection;
  const one=name(value.oneChatModelId);
  const choices=[{value:'',label:'跟随 ONE 默认',hint:one?'主对话使用 '+one:'默认对话模型暂不可用'},...options];
  const requested=requestedId===''?'跟随 ONE 默认':name(requestedId);
  const feedback=phase==='saving'?'正在保存，完成前仍沿用原设置。'
    :phase==='checking'?'正在核对保存结果…'
    :phase==='confirmed'?(chosen?'已保存「'+chat?.name+'」。':'已恢复跟随 ONE 默认。')
    :phase==='unknown'?'还不能确认刚才的选择是否已保存。请先核对，不用重复提交。'
    :phase==='unavailable'?'暂时连不上，无法确认当前模型。'
    :phase==='unchanged'?(requested?'未保存「'+requested+'」，仍沿用原设置。':'所选模型暂不可用，请从列表重新选择。')
    :'';
  return <section className="account-panel account-span-full" aria-label="对话模型">
    <div className="one-model-preference">
      <div className="one-model-heading">
        <h3>对话模型</h3>
        {!!options.length&&!unresolved&&<fieldset disabled={busy}>
          <SearchPicker compact label="对话模型" value={chosen?defaultModelId:''} onChange={id=>void onSelect(id)} options={choices}/>
        </fieldset>}
      </div>
      {feedback&&<div className="one-model-result" role={phase==='unchanged'||unresolved?'alert':'status'}>
        <span>{feedback}</span>
        {unresolved?<button type="button" onClick={()=>void onCheck()}>重新核对</button>
          :phase==='unchanged'&&requestedId!==undefined&&requested?<button type="button" onClick={()=>void onSelect(requestedId)}>重试保存</button>:null}
      </div>}
      {!unresolved&&(!options.length?<div className="one-model-result" role="alert">
        <span>暂时没有可用的对话模型，请联系管理员。</span>
        <button type="button" onClick={()=>void onCheck()}>重新核对</button>
      </div>:<>
        {!chosen&&<p className="one-model-active">
          主对话 <strong>{chat?.name??'默认模型暂不可用'}</strong>
          {chat&&chat.id===task?.id?' · 新通用任务也使用这个模型':<> · 新通用任务 <strong>{task?.name??'默认模型暂不可用'}</strong></>}
        </p>}
        {selection==='unavailable'&&<p role="status">原选模型暂不可用，当前沿用 ONE 默认。可重新选择，或选「跟随 ONE 默认」清除原偏好。</p>}
        {pinnedId&&pinnedId!==chat?.id&&<p><strong>{name(pinnedId)?'当前对话或草稿已指定「'+name(pinnedId)+'」。':'原对话或草稿指定的模型暂不可用。'}</strong></p>}
        <p>本账号各空间共用，从下一条主对话和新建通用任务起生效。已开始的任务、分身和指定模型的功能不变。</p>
        <details className="one-model-more" onToggle={e=>setOpen(e.currentTarget.open)}>
          <summary>网页制作偏好 <ChevronDown size={14} aria-hidden="true"/></summary>
          {api&&open?<GuideModelPreference api={api} current={defaultModelId} disabled={busy}/>:null}
        </details>
      </>)}
    </div>
  </section>;
}
