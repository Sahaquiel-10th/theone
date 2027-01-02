import {BriefcaseBusiness,Check,ChevronDown,MessageCircle} from 'lucide-react';
import {ComposerMenu} from './ComposerMenu';
import type {ProjectMode,ProjectGate} from './projectExecution';

const modes=[
  {id:'codex',name:'工作形态',hint:'查看、修改或新建项目文件。',Icon:BriefcaseBusiness},
  {id:'chat',name:'聊天形态',hint:'讨论想法、写草稿，不改文件。',Icon:MessageCircle},
] as const;
export function ProjectConversationMode({value,onChange,disabled}:{value:ProjectMode;onChange:(mode:ProjectMode)=>void;disabled:boolean}){
  const current=modes.find(m=>m.id===value)!;
  return <ComposerMenu kind="mode" label={current.name+'，切换形态'} disabled={disabled}
    trigger={<><current.Icon size={15}/>{current.name}<ChevronDown size={13}/></>}>
    {modes.map(({id,name,hint,Icon})=><button type="button" key={id} aria-label={name} aria-pressed={value===id} onClick={()=>onChange(id)}>
      <Icon size={16}/><span>{name}<small>{hint}</small></span>{id===value&&<Check size={15}/>}
    </button>)}
  </ComposerMenu>;
}
export function ProjectExecutionHint({gate,onAction}:{gate:ProjectGate;onAction:(action:NonNullable<ProjectGate['action']>)=>void}){
  const name=gate.action;
  return <div className="project-execution-hint" role="status">
    <span>{gate.label}</span>
    {name&&<button type="button" onClick={()=>onAction(name)}>{gate.button??{folder:'项目文件夹',check:'重新检查',settings:'电脑设置',new:'新建对话',status:'查看进度'}[name]}</button>}
  </div>;
}
