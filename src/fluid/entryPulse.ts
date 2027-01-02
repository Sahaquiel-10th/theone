import type {BubbleKind} from './types';

const duration=820;
const ease=(t:number)=>t*t*(3-2*t);

// Displace only the contact arc, in CSS pixels. Zero speed at both extrema
// keeps the return soft, with a single small rebound.
export function entryDisplacement(ms:number){
  if(ms<=0||ms>=duration)return 0;
  if(ms<240)return 3.4*ease(ms/240);
  if(ms<540)return 3.4-4*ease((ms-240)/300);
  return -.6*(1-ease((ms-540)/(duration-540)));
}

// Borrow the surface's frame loop only during a pulse. Polling for progress
// shouldn't restart the delay, and a hidden tab must not accumulate pulses.
export function createEntryPulse(wake:()=>void,schedule=(fn:()=>void,ms:number)=>{
  const id=window.setTimeout(fn,ms);
  return ()=>window.clearTimeout(id);
}){
  let edge:BubbleKind|undefined,started:number|undefined;
  let cancel:(()=>void)|undefined;
  function arm(delay:number){
    cancel=schedule(()=>{
      cancel=undefined;
      started=performance.now();
      wake();
    },delay);
  }
  return {
    set(next?:BubbleKind){
      if(next===edge)return;
      cancel?.();
      cancel=undefined;
      edge=next;
      started=undefined;
      if(edge)arm(2600);
    },
    sample(time:number){
      if(!edge||started===undefined)return;
      if(time-started>=duration){
        started=undefined;
        arm(14000);
        return;
      }
      return {edge,offset:entryDisplacement(time-started)};
    },
  };
}
