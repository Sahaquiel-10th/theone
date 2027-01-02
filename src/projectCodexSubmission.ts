import {ApiError,type api as Api} from './oneApi';
import {chatSubmission,forgetChatSubmission} from './chatSubmission';
import {validExecution} from './executionWatch';

export type ProjectInput={conversationId:string;expectedProjectId:string;expectedExecutionId:string|null;
  expectedRound:number;content:string;attachmentIds:string[];referenceMessageId?:string};
type Receipt={task:{id:string;userId:string;workspaceId:string;status:string;updatedAt:string;provider:string;conversationId:string;reportRound?:number};events:unknown[];accepted?:boolean;acceptedRound?:number};

// Never persist drafts or files with an uncertain execution. Remember just its
// request identifier and fingerprint, including the original execution round.
export async function submitProjectTurn<T extends Receipt>(api:typeof Api,userId:string,workspaceId:string,input:ProjectInput,previousProvider?:'codex'|'local_agent'){
  const owner='project-codex:'+JSON.stringify([userId,workspaceId,input.expectedProjectId,input.conversationId]);
  const operationId=await chatSubmission(owner,input);
  const done=(r:T)=>{
    const continuing=input.expectedExecutionId!==null&&previousProvider!=='local_agent';
    const round=continuing?input.expectedRound+1:0;
    if(!validExecution(r?.task,userId,workspaceId)||r.task.provider!=='codex'||r.task.conversationId!==input.conversationId||!Array.isArray(r.events)
      ||r.accepted!==true||r.acceptedRound!==round||(r.task.id===input.expectedExecutionId)!==continuing
      ||!Number.isSafeInteger(r.task.reportRound??0)||(r.task.reportRound??0)<round)throw new Error('未确认本次提交。');
    forgetChatSubmission(owner,operationId);
    return r;
  };
  try{
    const response=await api<T>('/api/executions/project',{method:'POST',body:JSON.stringify({...input,operationId}),signal:AbortSignal.timeout(60000)});
    return done(response);
  }catch(error){
    if(error instanceof ApiError&&(error.accepted===false||error.code==='SESSION_CHANGED'||error.status===401||error.status===403)){
      forgetChatSubmission(owner,operationId);
      throw error;
    }
    // A failed connection is never authority to repeat a native write.
    try{
      const params=new URLSearchParams({conversationId:input.conversationId,projectId:input.expectedProjectId});
      const receipt=await api<T>('/api/executions/project/'+encodeURIComponent(operationId)+'?'+params,{signal:AbortSignal.timeout(12000)});
      if(receipt.accepted===true)return done(receipt);
    }catch{/* Keep the original operation for an identical retry. */}
    throw new Error('还没核对到电脑回执，草稿已保留。请先查看原对话的进度，别重复交办。');
  }
}
