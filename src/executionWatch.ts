import type {api as Api} from './oneApi';
import {ApiError} from './oneApi';

export type ExecutionReadIssue={kind:'network'|'access'|'key'|'unavailable';retryMs?:number;checking?:boolean};
const retries=[3000,8000,20000];
export function readIssue(error:unknown,failures:number):ExecutionReadIssue{
 if(error instanceof ApiError){
  if(error.status===428)return {kind:'key'};
  if(error.status===401||error.status===403||error.code==='SESSION_CHANGED')return {kind:'access'};
  if(error.status&&error.status>=400&&error.status<500&&![408,429].includes(error.status))return {kind:'unavailable'};
 }
 return {kind:'network',retryMs:retries[failures]};
}

export function watchMessage(issue:ExecutionReadIssue){
 if(issue.checking)return '正在核对本机进度，不会重新执行。';
 if(issue.kind==='access')return '无法查看本机进度，请核对登录账号和工作空间。';
 if(issue.kind==='key')return '还没连上这台电脑。请插好 ONE Key 并打开 ONE，再核对进度。';
 if(issue.retryMs)return `暂时没读到本机进度，${issue.retryMs/1000} 秒后自动再查。不会重复执行。`;
 return '已暂停自动查询。连接恢复后请核对进度，先别重复提交。';
}

type ScopedExecution={id:string;userId:string;workspaceId:string;conversationId:string;updatedAt:string;status:string};
export function validExecution(task:ScopedExecution,userId:string,workspaceId:string){
 return Boolean(task&&task.userId===userId&&task.workspaceId===workspaceId
  &&typeof task.id==='string'&&task.id&&typeof task.conversationId==='string'&&task.conversationId
  &&typeof task.updatedAt==='string'&&['queued','selecting_target','running','completed','failed','cancelled'].includes(task.status));
}

// One read at a time, even when a dropped event stream, focus, and a click
// coincide. This monitor has no submit, stop, continue, or billing operation.
export function executionWatch<T extends ScopedExecution>(opts:{
 api:typeof Api;userId:string;workspaceId:string;
 receive:(tasks:T[])=>void; issue:(value:ExecutionReadIssue|null)=>void;
 visible:()=>boolean;timer?:(callback:()=>void,ms:number)=>()=>void;
}){
 const timer=opts.timer??((callback:()=>void,ms:number)=>{
   const id=setTimeout(callback,ms);return ()=>clearTimeout(id);
 });
 let active=false,poll=false,failed=0,receiptPending=false;
 let pending:Promise<void>|undefined,cancel:(()=>void)|undefined;
 let issue:ExecutionReadIssue|null=null;
 let generation=0,controller:AbortController|undefined;
 function schedule(){
  cancel?.();cancel=undefined;
  if(!active||pending||!opts.visible())return;
  const wait=issue?issue.retryMs:poll?3000:undefined;
  if(wait)cancel=timer(()=>{if(opts.visible())void check(false);},wait);
 }
 function check(reset=true):Promise<void>{
  if(!active)return Promise.resolve();
  if(pending)return pending;
  if(!reset&&issue&&!issue.retryMs)return Promise.resolve();
  if(reset)failed=0;
  cancel?.();cancel=undefined;
  const epoch=generation;
  const request=controller=new AbortController();
  if(issue)opts.issue({...issue,checking:true});
  const deadline=timer(()=>request.abort(),12_000);
  pending=Promise.resolve().then(async()=>{
    try{
     if(!active||epoch!==generation)return;
     const result=await opts.api<{tasks:T[]}>('/api/executions',{method:'GET',cache:'no-store',signal:request.signal});
     if(!active||epoch!==generation)return;
     if(request.signal.aborted||!Array.isArray(result?.tasks)||!result.tasks.every(t=>validExecution(t,opts.userId,opts.workspaceId)))
       throw new Error('未取得完整的本机进度');
     opts.receive(result.tasks);
     failed=0;issue=null;opts.issue(null);
    }catch(error){
     if(!active||epoch!==generation)return;
     issue=readIssue(error,failed++);opts.issue(issue);
    }finally{
     deadline();
     if(epoch===generation){
       pending=undefined;controller=undefined;
       const reread=receiptPending&&!issue&&opts.visible();receiptPending=false;
       if(reread)void check(false);else schedule();
     }
    }
  });
  return pending;
 }
 return {
  start(){active=true;},
  poll(value:boolean){poll=value;schedule();},
  check,
  receipt(){
    // The main conversation may get the result before an outstanding list read.
    if(!active||issue||!opts.visible())return;
    if(pending)receiptPending=true;else void check(false);
  },
  streamLost(){if(!issue&&opts.visible())void check(false);},
  visibility(){if(opts.visible())void check(false);else schedule();},
  dispose(){active=false;receiptPending=false;generation++;cancel?.();controller?.abort();pending=undefined;issue=null;failed=0;},
 };
}
