import {useEffect,useRef} from 'react';
import type {ModelPreference} from './modelPreference';
import {ChevronDown} from 'lucide-react';
import {SearchPicker} from './SettingsControls';
import './default-model-preference.css';

export function DefaultModelPreference({value,pinnedId,onSelect,onCheck}:{
  value:ModelPreference;
  pinnedId?:string;
  onSelect:(id:string)=>Promise<void>;
  onCheck:()=>Promise<void>;
}){
  const {models,defaultModelId,phase,requestedId}=value;
  const panel=useRef<HTMLDetailsElement>(null);
  function showSelection(){
    if(panel.current?.open&&panel.current.getClientRects().length)
      panel.current.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  useEffect(()=>{
    if(phase==='idle'||!panel.current?.open)return;
    const frame=requestAnimationFrame(showSelection);
    return ()=>cancelAnimationFrame(frame);
  },[phase]);
  const options=models.filter(m=>m.kind==='chat').map(m=>({value:m.id,label:m.name}));
  const name=(id?:string)=>models.find(model=>model.id===id)?.name;
  const busy=phase==='saving'||phase==='checking';
  const current=name(defaultModelId),pinned=name(pinnedId),requested=name(requestedId);
  const feedback=phase==='saving'?`正在保存「${requested}」，完成前仍使用「${current}」。`
    :phase==='checking'?'正在核对已保存的偏好…'
    :phase==='confirmed'?`已保存「${current}」。`
    :phase==='unknown'?`暂时无法确认保存结果。本页仍使用「${current}」作为偏好。`
    :phase==='unchanged'?(requested?`未切换到「${requested}」。仍用「${current}」。`:'所选模型暂不可用，请从列表重新选择。')
    :'';
  return <details ref={panel} onToggle={showSelection} className="account-panel account-span-full account-advanced-settings">
    <summary><span>高级设置 · 默认模型</span>
      <span className="model-current">{phase==='unknown'?'待核对':current}</span><ChevronDown size={15} aria-hidden="true"/>
    </summary>
    <div className="one-model-preference">
      {options.length?<fieldset disabled={busy}>
        <SearchPicker label="默认模型" value={defaultModelId} onChange={id=>void onSelect(id)} options={options}/>
      </fieldset>:<p>暂时没有可选择的对话模型。</p>}
      {feedback?<div className="one-model-result" role={phase==='unchanged'||phase==='unknown'?'alert':'status'}>
        <span>{feedback}</span>
        {phase==='unknown'?<button type="button" onClick={()=>void onCheck()}>重新核对</button>
          :phase==='unchanged'&&requestedId&&requested?<button type="button" onClick={()=>void onSelect(requestedId)}>重试保存</button>:null}
      </div>:null}
      {pinned&&pinnedId!==defaultModelId?<p><strong>当前对话或草稿仍使用「{pinned}」。</strong></p>:null}
      <p>从主对话的下一条消息起使用这项偏好。新对话也会沿用，进行中的任务不变。</p>
      <p>分身和 Skills 可以单独指定模型。ONE 也会根据任务需要选用模型。</p>
    </div>
  </details>;
}
