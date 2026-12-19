import type {PointerEvent,ReactNode} from 'react';

export function coverLight(x:number,y:number){
  const clamp=(t:number)=>Math.min(1,Math.max(0,t));
  const u=clamp(x),v=clamp(y);
  return {pitch:(1-2*v)*1.8,yaw:(2*u-1)*2.2,x:100*u,y:100*v};
}

/** The parent action and the text stay put. Only its illustration moves. */
export function CoverLift({children}:{children:ReactNode}){
  function follow(e:PointerEvent<HTMLSpanElement>){
    if(e.pointerType!=='mouse'||!window.matchMedia('(hover:hover) and (pointer:fine) and (prefers-reduced-motion:no-preference)').matches)return;
    const el=e.currentTarget;
    const b=el.getBoundingClientRect();
    if(!b.width||!b.height)return;
    const light=coverLight((e.clientX-b.left)/b.width,(e.clientY-b.top)/b.height);
    el.style.setProperty('--cover-pitch',light.pitch+'deg');
    el.style.setProperty('--cover-yaw',light.yaw+'deg');
    el.style.setProperty('--cover-x',light.x+'%');
    el.style.setProperty('--cover-y',light.y+'%');
  }
  return <span className="one-cover" aria-hidden="true" onPointerMove={follow}>
    <span className="one-cover-face">{children}</span>
  </span>;
}
