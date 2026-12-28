import {useId,useLayoutEffect,useRef,useState} from 'react';
import {Check,ChevronDown,CircleAlert,X} from 'lucide-react';
import type {ModelPreference} from './modelPreference';
import {quickModelState} from './quickModelState';
import './quick-model-picker.css';

type Props={
  value:ModelPreference;
  onSelect:(id:string)=>Promise<void>;
  onCheck:()=>Promise<void>;
};

export function QuickModelPicker({value,onSelect,onCheck}:Props){
  const id=useId();
  const trigger=useRef<HTMLButtonElement>(null);
  const popup=useRef<HTMLDialogElement>(null);
  const [open,setOpen]=useState(false);
  const requested=useRef<string | undefined>(undefined);
  const {label,one,choices,selected,busy,unresolved,feedback}=quickModelState(value);
  const canChoose=!unresolved&&choices.length>0;

  // A native dialog escapes the clipped fluid canvas without losing its theme.
  useLayoutEffect(()=>{
    const node=popup.current,button=trigger.current;
    if(!open||!node||!button)return;
    const place=()=>{
      const anchor=button.getBoundingClientRect();
      const above=anchor.top-20,below=window.innerHeight-anchor.bottom-20;
      const up=above>=below;
      node.style.maxHeight=Math.max(80,up?above:below)+'px';
      node.style.left=Math.max(12,Math.min(anchor.left,window.innerWidth-node.offsetWidth-12))+'px';
      node.style.bottom=up?window.innerHeight-anchor.top+8+'px':'auto';
      node.style.top=up?'auto':anchor.bottom+8+'px';
    };
    node.showModal();
    place();
    node.querySelector<HTMLButtonElement>('button[aria-pressed="true"],button[data-check]')?.focus();
    window.addEventListener('resize',place);
    return ()=>{
      window.removeEventListener('resize',place);
      node.close();
      button.focus({preventScroll:true});
    };
  },[open]);

  // A fulfilled selection promise can mean that the server could not confirm it.
  useLayoutEffect(()=>{
    if(open&&requested.current!==undefined&&value.phase==='confirmed'&&selected===requested.current)setOpen(false);
  },[open,selected,value.phase]);

  function choose(modelId:string){
    if(busy)return;
    if(modelId===selected){setOpen(false);return;}
    requested.current=modelId;
    void onSelect(modelId);
  }
  return <>
    <button ref={trigger} type="button" className="quick-model-trigger" aria-haspopup="dialog"
      aria-expanded={open} aria-controls={open?id:undefined} aria-label={'切换助理模型，'+label}
      title={feedback||'切换助理模型 · '+label} onClick={()=>{
        requested.current=undefined;setOpen(true);
        if(!busy&&!unresolved)void onCheck();
      }}>
      {feedback&&!busy?<CircleAlert size={14} aria-hidden="true"/>:null}
      <span aria-live="polite">{label}</span><ChevronDown size={14} aria-hidden="true"/>
    </button>
    {open&&<dialog ref={popup} id={id} className="quick-model-dialog" aria-labelledby={id+'-title'} aria-describedby={id+'-scope'}
      onCancel={event=>{event.preventDefault();setOpen(false);}}
      onClick={event=>{
        if(event.target!==event.currentTarget)return;
        const r=event.currentTarget.getBoundingClientRect();
        if(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom)setOpen(false);
      }}>
      <div className="quick-model-heading"><strong id={id+'-title'}>助理模型</strong>
        <button type="button" aria-label="关闭模型选择" onClick={()=>setOpen(false)}><X size={16}/></button></div>
      {busy?<div role="status">{label}</div>:feedback?<div role="alert">{feedback}
        {!canChoose&&<button type="button" data-check onClick={()=>void onCheck()}>重新核对</button>}</div>:null}
      {canChoose&&[{id:'',name:'跟随 ONE 默认'},...choices].map(option=>
        <button type="button" className="quick-model-option" key={option.id} aria-pressed={selected===option.id}
          disabled={busy} onClick={()=>choose(option.id)}>
          <span>{option.name}{!option.id&&value.oneChatModelId!==undefined&&<small>{one||'默认模型暂不可用'}</small>}</span>
          {selected===option.id&&<Check size={16} aria-hidden="true"/>}
        </button>)}
      <p id={id+'-scope'}>本账号各空间共用。适用于下一条助理回复、新对话和新通用任务。已有项目对话、指定模型的功能和本机 Codex 不变。</p>
    </dialog>}
  </>;
}
