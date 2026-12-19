import {useEffect,useRef,useState} from 'react';
import {PanelsTopLeft} from 'lucide-react';
import {CoverLift} from './CoverLift';
import type {api as Api} from './oneApi';
export type ProposalView={round:number;path:string;sameDevice:boolean;canCheck:boolean;messageId:string;title?:string;checkedAt?:string;amountGroups?:number;issue?:string};
type Item={id:string;reportRound?:number;status:string;proposal?:ProposalView};
type ReviewState={busy?:boolean;error?:string;url?:string;done?:string};
const requestKey=(t:Item)=>JSON.stringify([t.id,t.reportRound??0,t.proposal?.path]);
export function previewForFile(url:string,filename:string){
 try{
  const u=new URL(url);
  return u.protocol==='http:'&&u.hostname==='127.0.0.1'&&!u.username&&!u.password&&!!u.port&&
    !u.search&&!u.hash&&/^\/[a-f0-9]{32}\/[^/]+$/.test(u.pathname)&&decodeURIComponent(u.pathname.split('/')[2])===filename;
 }catch{return false;}
}

/** The review never generates an execution or authorizes a repair. The
 * pending list is scoped to this Studio (account, workspace and Key). */
export function useLocalProposals(tasks:Item[],api:typeof Api,refresh:()=>void){
 const seen=useRef(new Set<string>()),pending=useRef(new Set<string>());
 const [items,setItems]=useState<Record<string,ReviewState>>({});
 const current=useRef(tasks);current.current=tasks;
 const latest=useRef(api);latest.current=api;
 const active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 async function act(task:Item,open=false){
   const p=task.proposal,key=requestKey(task);
   if(!p?.canCheck||pending.current.has(key))return;
   seen.current.add(key);pending.current.add(key);
   const ok=()=>active.current&&latest.current===api&&current.current.some(t=>requestKey(t)===key&&t.proposal?.canCheck);
   const put=(value:ReviewState)=>{if(ok())setItems(all=>({...all,[key]:value}));};
   put({busy:true});
   const tab=open?window.open('about:blank','_blank'):null;
   if(tab){tab.opener=null;tab.document.body.textContent='正在原电脑核对文件版本…';}
   try{
     const result=await api<{status:string;url?:string;title?:string}>(`/api/executions/${encodeURIComponent(task.id)}/proposal`,
       {method:'POST',body:JSON.stringify({action:open?'open':'review',round:p.round}),signal:AbortSignal.timeout(49000)});
     if(!ok()){tab?.close();return;}
     if(open&&result.status==='ready'&&result.url&&previewForFile(result.url,p.path)){
       if(tab&&!tab.closed){tab.location.replace(result.url);put({done:'已在这台电脑打开预览。'});}
       else put({url:result.url});
     }else if(!open&&result.status==='checked'&&result.title){
       put({done:'网页已核对，正在取回交付记录。'});refresh();
     }else throw new Error('没有收到这份方案的核对结果，请检查 ONE Key 后再试。');
   }catch(e){
     tab?.close();put({error:e instanceof Error&&e.name!=='TimeoutError'?e.message:'还未确认原电脑上的文件。请保持连接，再核对一次。'});
     if(ok())refresh();
   }finally{pending.current.delete(key);}
 }
 useEffect(()=>{
   const next=tasks.find(t=>t.proposal?.canCheck&&!t.proposal.checkedAt&&!t.proposal.issue&&!seen.current.has(requestKey(t)));
   if(next)void act(next);
 },[tasks]);
 function render(task:Item){
   const p=task.proposal;
   if(!p||task.status!=='completed')return null;
   const state=items[requestKey(task)],checked=!!p.checkedAt;
   const label=!p.sameDevice?'请回原电脑查看这份方案。':!p.canCheck?'请先在原电脑核对本轮操作和文件。':
    state?.busy?checked?'正在核对原文件…':'正在检查这份网页…':state?.error||p.issue||
     (checked?state?.url?'预览已就绪，仅限这台电脑。':state?.done?.includes('打开')?state.done:'已检查手机和桌面布局、打印与跳转。':state?.done||'核对后再打开，不会重新制作。');
   return <section className="one-local-proposal" aria-label="本机方案">
    {checked&&p.canCheck&&p.sameDevice&&<button type="button" className="proposal-mark" disabled={!!state?.busy}
      aria-label={`预览${p.title||'这份方案'}`} onClick={()=>void act(task,true)}>
      <CoverLift><PanelsTopLeft size={26} strokeWidth={1.45} aria-hidden="true"/></CoverLift>
    </button>}
    <b>{checked?p.title:'网页待核对'}</b>
    <small>原项目文件夹 / {p.path}</small><p role="status">{label}</p>
    {checked&&<p>{p.amountGroups?`已核对 ${p.amountGroups} 组分项和合计。请对照原报价确认价格。`:'没有可核算的分项合计。关键事实请对照原材料确认。'}</p>}
    {p.canCheck&&<button type="button" disabled={!!state?.busy} onClick={()=>void act(task,checked)}>{checked?'打开方案 ↗':'核对方案'}</button>}
    {state?.url&&<a href={state.url} target="_blank" rel="noopener noreferrer">打开本机预览 ↗</a>}
   </section>;
 }
 return render;
}
