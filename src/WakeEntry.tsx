import {Component, lazy, Suspense, useLayoutEffect, useState, type ReactNode} from 'react';
import {createPortal} from 'react-dom';

// Fetch alongside the one-time exchange, without delaying authentication.
const loadWake=()=>import('./wake/OneWake');
export function prepareWake(){void loadWake().catch(()=>{});}
const Intro=lazy(loadWake);

class OptionalIntro extends Component<{children:ReactNode;onDone:()=>void}> {
  state={failed:false};
  static getDerivedStateFromError(){return {failed:true};}
  componentDidCatch(){this.props.onDone();}
  render(){return this.state.failed?null:this.props.children;}
}

function Waiting({onDone}:{onDone:()=>void}){
  // A stalled optional asset must not leave an authenticated workspace inert.
  useLayoutEffect(()=>{
    const timeout=window.setTimeout(onDone,1500);
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onDone();};
    window.addEventListener('keydown',key);
    return ()=>{clearTimeout(timeout);window.removeEventListener('keydown',key);};
  },[onDone]);
  return createPortal(<div className="wake-loading"><button type="button" onClick={onDone}>直接进入</button></div>,document.body);
}

export function WakeEntry({onDone,checkingUpdate}:{onDone:()=>void;checkingUpdate:boolean}){
  // Give the existing update receipt check a brief head start. The workspace
  // loads in parallel and an update handoff takes priority even on slow links.
  const [wait,setWait]=useState(checkingUpdate);
  useLayoutEffect(()=>{
    if(!wait)return;
    const timer=window.setTimeout(()=>setWait(false),350);
    return ()=>clearTimeout(timer);
  },[wait]);
  useLayoutEffect(()=>{
    const root=document.getElementById('root');
    if(!root)return;
    const wasInert=root.inert;
    const previous=document.activeElement;
    root.inert=true;
    root.dataset.waking='true';
    const urgent=()=>{if(document.querySelector('dialog[open]:not(.one-wake)'))onDone();};
    const observer=new MutationObserver(urgent);
    observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['open']});
    const onRestore=(event:PageTransitionEvent)=>{if(event.persisted)onDone();};
    window.addEventListener('pageshow',onRestore);
    urgent();
    return ()=>{
      observer.disconnect();
      window.removeEventListener('pageshow',onRestore);
      root.inert=wasInert;
      delete root.dataset.waking;
      if(previous instanceof HTMLElement && root.contains(previous) && !document.querySelector('dialog[open]'))
        previous.focus({preventScroll:true});
    };
  },[onDone]);
  const waiting=<Waiting onDone={onDone}/>;
  return <OptionalIntro onDone={onDone}>{wait&&checkingUpdate?waiting:
    <Suspense fallback={waiting}><Intro onDone={onDone}/></Suspense>}
  </OptionalIntro>;
}
