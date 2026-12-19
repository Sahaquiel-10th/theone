import {createContext,useContext,useState,useRef,useEffect,type ReactNode} from 'react';
import {ArrowUpRight,X} from 'lucide-react';
import {CoverLift} from './CoverLift';
import {exampleDraft,examples} from './industryExamplesData';

type Request={draft:string;topic?:string};
const ExamplesContext=createContext<(()=>void)|null>(null);
export function IndustryExamplesButton({directory=false}:{directory?:boolean}){
 const show=useContext(ExamplesContext);
 if(!show)return null;
 return <button type="button" className={directory?'industry-open-examples':'example-link'} onClick={show}>{directory?'看看成品，再决定怎么做':'行业案例'} <ArrowUpRight size={15} aria-hidden/></button>;
}
export function IndustryExamples({children,draft,topic,enabled,onDraft}:Request&{
 children:ReactNode;enabled:boolean;onDraft:(text:string,expected:string)=>string|void;
}){
 const [source,select]=useState<Request>();
 const [index,setIndex]=useState(0),[error,setError]=useState('');
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{if(source&&enabled)dialog.current?.showModal();else dialog.current?.close();},[source,enabled]);
 const active=examples[index];
 const open=()=>{setError('');select({draft,topic});};
 const close=()=>{dialog.current?.close();select(undefined);};
 function apply(){
  if(!source||topic!==source.topic||draft!==source.draft){setError('话题或草稿已变化。原话保留，请重新打开案例。');return;}
  const problem=onDraft(exampleDraft(active,draft),draft);
  if(problem){setError(problem);return;}
  close();
 }
 return <ExamplesContext.Provider value={enabled?open:null}>
   {children}
   {source&&enabled?<dialog ref={dialog} className="industry-samples" aria-labelledby="sample-title" onClose={()=>select(undefined)}
    onCancel={close} onKeyDown={e=>{if(e.key==='Escape')e.stopPropagation();}}>
    <header><h2 id="sample-title">行业案例</h2><button type="button" onClick={close} aria-label="关闭案例"><X size={18}/></button></header>
    <nav aria-label="选择案例">{examples.map((e,i)=><button type="button" key={e.id} aria-pressed={index===i} onClick={()=>{setIndex(i);setError('');}}>
      <CoverLift><img src={`/industry-examples/${e.id}-cover.svg`} width="660" height="400" alt="" draggable="false"/></CoverLift>
      <span>{e.name}</span>
    </button>)}</nav>
    <div className="sample-body">
      <a className="example-cover" href={`/industry-examples/${active.id}.html`} target="_blank" rel="noopener noreferrer">
        <span>{active.audience}</span><strong>{active.title}</strong><p>{active.detail}</p>
        <b>打开示例成品 <ArrowUpRight aria-hidden size={18}/></b>
      </a>
      <div><h3>换成你的材料</h3><p>{active.input}</p><p>{active.source}</p>
      <h3>ONE 会留意</h3><p>{active.pitfall}</p></div>
    </div>
    <footer><small>示例使用虚构材料。只把要求放入草稿，内容由你确认后再发送。</small>
      <button type="button" onClick={apply}>照这个效果做</button></footer>
    {error?<p className="sample-error" role="alert">{error}</p>:null}
   </dialog>:null}
 </ExamplesContext.Provider>;
}
