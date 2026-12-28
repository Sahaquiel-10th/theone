import {modelInUse, type ModelPreference} from './modelPreference';

/** The saved mode, the assistant route, and a pending request can all differ. */
export function quickModelState(value:ModelPreference){
  const {phase,selection,defaultModelId,oneChatModelId}=value;
  const choices=value.models.filter(m=>m.kind==='chat');
  const current=modelInUse(value,'chat')?.name;
  const one=choices.find(m=>m.id===oneChatModelId)?.name;
  const selected=selection==='one'?'':selection==='unavailable'?undefined:defaultModelId;
  const busy=phase==='saving'||phase==='checking';
  const unresolved=phase==='unknown'||phase==='unavailable';
  const label=phase==='saving'?'正在切换…':phase==='checking'?'正在核对…':
    unresolved?'模型待核对':current||'选择模型';
  const feedback=phase==='unknown'?'还不能确认是否切换成功，请先核对。':
    phase==='unavailable'?'暂时无法读取模型，请重新核对。':
    !choices.length?'没有可用的对话模型。':
    phase==='unchanged'?'切换未生效，请重新选择。':
    selection==='unavailable'&&current?'原模型已不可用，暂时跟随 ONE 默认。':
    !current?'默认模型暂不可用，请选择其他模型。':'';
  return {label,current,one,choices,selected,busy,unresolved,feedback};
}
