import {useEffect,useRef,useState} from 'react';
import {SearchPicker} from './SettingsControls';
import type {QualityRequest} from './modelQuality';
import {changeWorkModel,readWorkModel,type WorkChoice,type WorkModelStatus} from './workModel';

type View={api:QualityRequest;status?:WorkModelStatus;phase:'loading'|'ready'|'saving'|'saved'|'unchanged'|'unknown'};

export function WorkModelPreference({api}:{api:QualityRequest}){
  const [view,setView]=useState<View>();
  const generation=useRef(0);
  async function load(change?:WorkChoice){
    const token=++generation.current;
    setView({api,phase:change?'saving':'loading',status:change?view?.status:undefined});
    try{
      const status=await(change?changeWorkModel(api,change):readWorkModel(api));
      if(generation.current!==token)return;
      const saved=status.selection!=='unavailable'&&status.selectedModelId===change?.modelId;
      setView({api,status,phase:!change?'ready':saved?'saved':'unchanged'});
    }catch{if(generation.current===token)setView({api,phase:'unknown'});}
  }
  useEffect(()=>{void load();return()=>{generation.current++;};},[api]);
  if(view?.api!==api||view.phase==='loading')return <p role="status">正在核对工作模型…</p>;
  const value=view.status;
  if(!value||!value.models.length)return <div className="one-model-result" role="alert">
    <span>{!value?'暂时无法核对工作模型。':'工作形态暂无可用模型，请联系管理员。'}</span>
    <button type="button" onClick={()=>void load()}>重新核对</button>
  </div>;
  const unavailable=value.selection==='unavailable';
  const primary=value.models.find(m=>m.id===value.defaultModelId)!;
  const options=[
    {value:'',label:'默认 · '+primary.name,hint:'跟随 ONE 的工作模型设置'},
    ...value.models.map(m=>({value:m.id,label:m.name,hint:'固定使用这个模型'})),
  ];
  const selected=unavailable?'__unavailable__':value.selectedModelId??'';
  return <section className="one-work-model" aria-label="工作模型">
    <div className="one-model-heading">
      <h3>工作模型</h3>
      {value.models.length===1&&value.selection==='one'?<strong>{primary.name}</strong>:<fieldset disabled={view.phase==='saving'}>
        <SearchPicker compact label="工作模型" value={selected} options={options}
          onChange={id=>{if(id!==selected)void load({modelId:id||null,revision:value.revision});}}/>
      </fieldset>}
    </div>
    <p>{value.models.length===1?'目前仅开放这款工作模型。':'仅列出支持工作形态的模型。'}下次用工作形态时生效，按所选模型计费。正在做的工作不受影响。</p>
    {unavailable?<div className="one-model-result" role="alert">上次选择的工作模型已不可用。请重新选择，ONE 不会自动换用其他模型。</div>
      :view.phase!=='ready'&&<div className="one-model-result" role={view.phase==='unchanged'?'alert':'status'}>
        {view.phase==='saving'?'正在保存工作模型…':view.phase==='saved'?'已保存，正在进行的工作不变。':'工作模型未切换，已重新读取当前设置。'}
      </div>}
  </section>;
}
