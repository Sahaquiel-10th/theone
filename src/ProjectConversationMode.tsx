import {MessageSquare,Terminal} from 'lucide-react';
import type {ProjectMode,ProjectGate} from './projectExecution';

export function ProjectConversationMode({value,onChange,disabled}:{value:ProjectMode;onChange:(mode:ProjectMode)=>void;disabled:boolean}){
  return <div className="project-mode" role="group" aria-label="对话模式">
    <button type="button" title="在已授权的项目文件夹里工作" aria-pressed={value==='codex'} disabled={disabled} onClick={()=>onChange('codex')}><Terminal size={14}/>Codex</button>
    <button type="button" title="与 ONE 讨论，不操作本机" aria-pressed={value==='chat'} disabled={disabled} onClick={()=>onChange('chat')}><MessageSquare size={13}/>仅讨论</button>
  </div>;
}
export function ProjectExecutionHint({gate,onAction}:{gate:ProjectGate;onAction:(action:NonNullable<ProjectGate['action']>)=>void}){
  const name=gate.action;
  return <div className="project-execution-hint" role="status">
    <span>{gate.label}</span>
    {name&&<button type="button" onClick={()=>onAction(name)}>{{folder:'项目文件夹',check:'重新检查',settings:'本机设置',new:'新建对话',status:'核对结果'}[name]}</button>}
  </div>;
}
