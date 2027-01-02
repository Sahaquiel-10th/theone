import {ArrowUpRight,Check,ChevronRight,Clock3,MessageCircleQuestion,LoaderCircle,X} from 'lucide-react';
import type {ActivityRow} from './fluid/workActivity';
import './work-activity.css';

const groups=[
  {kind:'action',title:'需要你确认',icon:MessageCircleQuestion},
  {kind:'working',title:'正在进行',icon:LoaderCircle},
  {kind:'done',title:'已完成',icon:Check},
] as const;

export function WorkActivity({rows,onOpen,onDismiss}:{
  rows:ActivityRow[];onOpen:(row:ActivityRow)=>void;onDismiss:(row:ActivityRow)=>void;
}){
  if(!rows.length)return null;
  return <div className="project-notices" aria-label="后台动态">
    {groups.map(({kind,title,icon:Icon})=>{
      const items=rows.filter(row=>row.group===kind);
      if(!items.length)return null;
      return <section key={kind} data-group={kind}>
        <h3>{kind==='done'&&items.some(row=>row.label.includes('已停止'))?'已结束':title}<span>{items.length}</span></h3>
        {items.map(row=>{
          const suffix=row.project&&row.project!==row.title?row.project:'';
          const Next=kind==='working'?ChevronRight:ArrowUpRight;
          const StateIcon=kind==='working'&&!row.executing?Clock3:Icon;
          return <div className="work-activity-row" key={row.source+':'+row.id}>
            <button type="button" className="work-activity-link" onClick={()=>onOpen(row)}
              title={[suffix,row.title,row.label].filter(Boolean).join(' · ')}>
              <StateIcon size={15} aria-hidden="true"/>
              <span><strong>{row.title}</strong><small>{suffix&&<span>{suffix}</span>}{row.label}</small></span>
              {!row.settled&&<Next size={14} aria-hidden="true"/>}
            </button>
            {row.settled&&<button className="work-activity-dismiss" type="button" aria-label={'收起「'+row.title+'」的动态'} title="仅收起这条动态" onClick={()=>onDismiss(row)}><X size={13}/></button>}
          </div>;
        })}
      </section>;
    })}
  </div>;
}
