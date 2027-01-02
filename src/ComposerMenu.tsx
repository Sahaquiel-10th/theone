import {useEffect,useId,useRef,useState,type ReactNode} from 'react';
import {Paperclip,Plus,Sparkles} from 'lucide-react';

// Render in the top layer so menus aren't clipped by the conversation's
// scrolling surface. Older browsers keep a keyboard-accessible fallback.
export function ComposerMenu({label,trigger,children,disabled=false,kind='add'}:{
 label:string;trigger:ReactNode;children:ReactNode;disabled?:boolean;kind?:'add'|'mode'|'options';
}){
 const id=useId(),panel=useRef<HTMLDivElement>(null),button=useRef<HTMLButtonElement>(null);
 const [open,setOpen]=useState(false);
 function close(restore=false){
   const el=panel.current;
   if(el&&el.hidePopover&&el.matches(':popover-open'))el.hidePopover();
   setOpen(false);
   if(restore)button.current?.focus();
 }
 useEffect(()=>{
   if(!open)return;
   const el=panel.current!,anchor=button.current!;
   const place=()=>{
     const pos=anchor.getBoundingClientRect(),above=pos.top>innerHeight-pos.bottom;
     el.style.maxHeight=Math.max(80,(above?pos.top:innerHeight-pos.bottom)-18)+'px';
     el.style.left=Math.max(8,Math.min(pos.left,innerWidth-el.offsetWidth-8))+'px';
     el.style.top=(above?pos.top-el.offsetHeight-6:pos.bottom+6)+'px';
   };
   const outside=(e:Event)=>{if(!el.contains(e.target as Node)&&!anchor.contains(e.target as Node))close()};
   const esc=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.preventDefault();close(true)}};
   const dismiss=()=>{if(!el.matches(':popover-open'))setOpen(false)};
   el.showPopover?.();place();
   (el.querySelector<HTMLButtonElement>('button[aria-pressed=true]')??el.querySelector<HTMLButtonElement>('button:not(:disabled)'))?.focus({preventScroll:true});
   const resize=new ResizeObserver(place);resize.observe(anchor);resize.observe(el);
   el.addEventListener('toggle',dismiss);
   window.addEventListener('resize',place);
   document.addEventListener('pointerdown',outside,true);
   document.addEventListener('focusin',outside,true);
   document.addEventListener('keydown',esc,true);
   return ()=>{resize.disconnect();el.removeEventListener('toggle',dismiss);window.removeEventListener('resize',place);
    document.removeEventListener('pointerdown',outside,true);document.removeEventListener('focusin',outside,true);document.removeEventListener('keydown',esc,true)};
 },[open]);
 useEffect(()=>{if(disabled)close()},[disabled]);
 return <div className={'one-composer-menu menu-'+kind}>
   <button ref={button} className="one-menu-trigger" type="button" aria-label={label} title={label} aria-expanded={open} aria-controls={id} disabled={disabled}
    onClick={()=>open?close():setOpen(true)}>{trigger}</button>
   <div ref={panel} id={id} popover="manual" role="group" aria-label={label} hidden={!open} className="one-composer-options"
     onClickCapture={e=>{if((e.target as Element).closest('button:not(:disabled)'))close(true)}}>
     {children}
   </div>
 </div>
}

export function ComposerAdd({onFiles,uploading,accept,onSkills,children}:{
 onFiles?:(files:File[])=>void;uploading:boolean;accept?:string;onSkills?:()=>void;children?:ReactNode;
}){
 const input=useRef<HTMLInputElement>(null);
 return <>
   <ComposerMenu label="添加附件和工具" trigger={<Plus size={18} aria-hidden/>}>
     {onFiles&&<button type="button" disabled={uploading} onClick={()=>input.current?.click()}><Paperclip size={16}/>{uploading?'上传中…':'添加附件'}</button>}
     {onSkills&&<button type="button" onClick={onSkills}><Sparkles size={16}/>选择 Skills</button>}
     {children}
   </ComposerMenu>
   {onFiles&&<input hidden type="file" multiple ref={input} accept={accept} aria-label="添加附件" disabled={uploading}
      onChange={e=>{const files=Array.from(e.currentTarget.files??[]);e.currentTarget.value='';if(files.length)onFiles(files)}}/>}
 </>
}
