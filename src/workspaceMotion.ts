import {useEffect, useMemo} from 'react';

type Readout = {
  pendingOperationId?:string;
  transfers?:readonly {id:string;running:boolean;queued:number;paused?:boolean}[];
  notices:readonly {id:string;taskId:string;state:string;outcome?:string;read?:boolean}[];
  recentReportedReceiptIds?:readonly string[];
};
type Skill = {operationId:string;status:string};
type Signal = 'accepted'|'completed';
type Params = {
  enabled:boolean;
  scope:string;
  coordinator:{enabled:boolean;ready:boolean;snapshot:Readout|null};
  featureRuns:readonly Skill[];
};

/** Only server observations count. A click, a local pending draft, a completed
 * dispatch or a task disappearing from the queue is not a successful result. */
export function createWorkspaceCues(){
  let baseline=true,previousRequest:string|undefined;
  let active=new Set<string>(),skills=new Set<string>();
  const seen=new Set<string>();
  return (snapshot:Readout,runs:readonly Skill[])=>{
    const request=snapshot.pendingOperationId;
    const nextActive=new Set(snapshot.transfers?.filter(t=>!t.paused&&(t.running||t.queued>0)).map(t=>t.id));
    const nextSkills=new Set(runs.filter(r=>r.status==='pending').map(r=>r.operationId));
    const accepted=Boolean(request&&request!==previousRequest)
      ||(!previousRequest&&!request&&[...nextActive].some(id=>!active.has(id)))
      ||[...nextSkills].some(id=>!skills.has(id));
    const delivered:string[]=[];
    for(const notice of snapshot.notices){
      const success=['completed','returned'].includes(notice.state)
        &&['completed','returned'].includes(notice.outcome??notice.state);
      if(!success)continue;
      if(baseline||notice.read)seen.add(notice.id);
      if(!seen.has(notice.id)&&(active.has(notice.taskId)||snapshot.recentReportedReceiptIds?.includes(notice.id))){
        delivered.push(notice.id);
        seen.add(notice.id);
      }
    }
    // Keep a bounded window across inbox pagination without retaining messages.
    while(seen.size>200)seen.delete(seen.values().next().value!);
    const done=delivered.length>0||runs.some(r=>r.status==='completed'&&skills.has(r.operationId));
    const signal:Signal|undefined=baseline?undefined:done?'completed':accepted?'accepted':undefined;
    baseline=false;previousRequest=request;active=nextActive;skills=nextSkills;
    return signal?{signal,delivered}:undefined;
  };
}

/** Normalize a pointer in the unchanged hit rectangle. Limit *total* icon travel
 * even at the corners of a square button, or when the pointer has already left. */
export function workspacePointer(x:number,y:number){
  const u=Math.max(0,Math.min(1,x)),v=Math.max(0,Math.min(1,y));
  const dx=2*u-1,dy=2*v-1,k=2/Math.max(1,Math.hypot(dx,dy));
  return {x:dx*k,y:dy*k,light:u*100};
}

function pointerLighting(){
  const fine=matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  let frame=0,target:HTMLElement|null=null,left=0,top=0;
  function clear(){
    if(frame)cancelAnimationFrame(frame);
    frame=0;
    if(!target)return;
    target.style.removeProperty('--one-send-x');
    target.style.removeProperty('--one-send-y');
    target.style.removeProperty('--one-glint-x');
    target=null;
  }
  function paint(){
    frame=0;
    if(!target?.isConnected||target.matches(':disabled'))return clear();
    const rect=target.getBoundingClientRect();
    if(!rect.width||!rect.height)return clear();
    const point=workspacePointer((left-rect.left)/rect.width,(top-rect.top)/rect.height);
    if(target.id==='one-studio-send'){
      target.style.setProperty('--one-send-x',point.x+'px');
      target.style.setProperty('--one-send-y',point.y+'px');
    }else target.style.setProperty('--one-glint-x',point.light+'%');
  }
  function move(event:PointerEvent){
    if(!fine.matches||event.pointerType!=='mouse'||document.hidden)return;
    const next=event.target instanceof Element?event.target.closest<HTMLElement>(
      'main.one-fluid-workspace :is(#one-studio-send,.studio-suggestions>button,.studio-composer .composer-row)'
    ):null;
    if(next!==target)clear();
    if(!next||next.matches(':disabled'))return;
    target=next;left=event.clientX;top=event.clientY;
    if(!frame)frame=requestAnimationFrame(paint);
  }
  document.addEventListener('pointermove',move,{passive:true});
  document.addEventListener('pointerleave',clear);
  document.addEventListener('visibilitychange',clear);
  window.addEventListener('blur',clear);
  fine.addEventListener('change',clear);
  return ()=>{
    clear();
    document.removeEventListener('pointermove',move);
    document.removeEventListener('pointerleave',clear);
    document.removeEventListener('visibilitychange',clear);
    window.removeEventListener('blur',clear);
    fine.removeEventListener('change',clear);
  };
}

function respond(signal:Signal){
  if(document.hidden||matchMedia('(prefers-reduced-motion: reduce)').matches||document.querySelector('dialog[open], #root[inert]'))return;
  const workspace=document.querySelector('main.one-fluid-workspace:not(.is-industry-page)');
  workspace?.querySelector('[data-one-fluid-surface]')?.dispatchEvent(new CustomEvent('one-workspace-response',{detail:signal}));
  return workspace;
}

export function useWorkspaceMotion({enabled,scope,coordinator,featureRuns}:Params){
  const {ready,enabled:live,snapshot}=coordinator;
  const active=enabled&&ready&&live&&Boolean(snapshot);
  const observe=useMemo(()=>createWorkspaceCues(),[scope,active]);
  useEffect(()=>{
    if(!enabled)return;
    const detach=pointerLighting();
    function saved(event:AnimationEvent){
      if(event.animationName==='one-method-checked'&&event.target instanceof Element
        &&event.target.closest('main.one-fluid-workspace [data-method-saved="true"]'))respond('accepted');
    }
    document.addEventListener('animationstart',saved);
    return ()=>{detach();document.removeEventListener('animationstart',saved);};
  },[enabled,scope]);

  useEffect(()=>{
    if(!active||!snapshot)return;
    const cue=observe(snapshot,featureRuns);
    if(!cue)return;
    const root=respond(cue.signal);
    if(!root||!cue.delivered.length)return;
    // Highlight only this receipt. Never flash the latest unrelated reply.
    const reported=cue.delivered.some(id=>snapshot.recentReportedReceiptIds?.includes(id));
    const receipt=reported?root.querySelector('.coordinator-system-report[data-task-return-anchor] .coordinator-report-items'):
      root.querySelector('.fluid-activity-panel[data-open="true"] [data-task-receipt-id="'+CSS.escape(cue.delivered[0])+'"]');
    receipt?.animate?.([{opacity:.55},{opacity:1}],{duration:220,easing:'ease-out'});
  },[active,observe,snapshot,featureRuns]);
}
