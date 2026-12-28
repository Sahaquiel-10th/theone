import {useEffect,useMemo,useReducer,useState} from 'react';
import {ApiError,type api as Api} from './oneApi';
import {readSessions,type Directory,type ProjectSessions} from './projectDirectory';

const empty:ProjectSessions=[];

// A sidebar refresh must not restart full-text reads. A visit is scoped to
// the authenticated API and explicit entry, independent of task polling.
export function useProjectSessions(api:typeof Api,active:boolean,epoch:number){
  const [attempt,retry]=useReducer((n:number)=>n+1,0);
  const visit=useMemo(()=>({api,epoch}),[api,epoch]);
  const request=useMemo(()=>({visit,active,attempt}),[visit,active,attempt]);
  const [state,setState]=useState<{request:typeof request;sessions:ProjectSessions;loading:boolean;error:string}>();

  useEffect(()=>{
    if(!request.active)return;
    const controller=new AbortController();
    const live=()=>!controller.signal.aborted;
    const read=(url:string)=>{
      const timeout=AbortSignal.timeout(15_000);
      const signal=AbortSignal.any?AbortSignal.any([controller.signal,timeout]):timeout;
      return request.visit.api<Directory>(url,{cache:'no-store',signal});
    };
    void readSessions(read,live,sessions=>{
      // Keep a complete preview on screen while returning from a chat. Do
      // not replace it with page one and lose the selected session.
      setState(old=>old?.request.visit===request.visit&&!old.loading&&!old.error
        ?old:{request,sessions,loading:true,error:''});
    }).then(sessions=>{
      if(live()&&sessions)setState({request,sessions,loading:false,error:''});
    }).catch(reason=>{
      if(!live())return;
      const denied=reason instanceof ApiError && (reason.code==='SESSION_CHANGED'||[401,403,428].includes(reason.status??0));
      const error=reason instanceof ApiError?reason.message:'ONE 会话还没读完，请重新加载。';
      setState(old=>({request,error,loading:false,
        sessions:!denied&&old?.request.visit===request.visit?old.sessions:empty}));
    });
    return ()=>controller.abort();
  },[request]);

  return {
    sessions:state?.request.visit===visit?state.sessions:empty,
    loading:active&&(state?.request!==request||state.loading),
    error:active&&state?.request===request?state.error:'',
    retry,
  };
}
