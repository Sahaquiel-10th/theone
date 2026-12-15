import {ApiError} from './oneApi';

export type CoordinatorReadSource = 'snapshot' | `receipt:${string}` | `detail:${string}`;
export type CoordinatorReadFailure = 'network'|'timeout'|'busy'|'invalid'|'session'|'key'|'upgrade'|'access'|'other';
export type CoordinatorReadIssue = {kind:CoordinatorReadFailure;connection:boolean;message:string};
export type CoordinatorReadIssues = Partial<Record<CoordinatorReadSource,CoordinatorReadIssue>>;

function readFailure(error:unknown):CoordinatorReadFailure {
  if(error instanceof TypeError)return 'network';
  if(error instanceof DOMException&&['AbortError','TimeoutError'].includes(error.name))return 'timeout';
  if(!(error instanceof ApiError))return 'other';
  if(error.status===401||error.code==='SESSION_CHANGED')return 'session';
  if(error.code==='ONE_KEY_UPGRADE_REQUIRED')return 'upgrade';
  if(error.status===428||error.code==='ONE_KEY_LOGIN_REQUIRED'||error.code==='ONE_KEY_REQUIRED')return 'key';
  if(error.status===403)return 'access';
  if(error.code==='COORDINATOR_READ_TIMEOUT'||error.status===408||error.status===504)return 'timeout';
  if(error.status===429||(error.status??0)>=500)return 'busy';
  if(error.code==='INVALID_RESPONSE'||error.code==='INVALID_COORDINATOR_RECEIPT')return 'invalid';
  return 'other';
}

/** Read connectivity does not establish whether a submitted task succeeded. */
export function coordinatorReadIssue(source:CoordinatorReadSource,error:unknown):CoordinatorReadIssue {
  const kind=readFailure(error);
  const connection=['network','timeout','busy','invalid'].includes(kind);
  const message=connection
    ? source.startsWith('detail:')?'这件事的详细进度暂时没连上，正在重新查看。'
      :source.startsWith('receipt:')?'这条消息的接收状态暂时没连上，正在重新查看。'
        :'任务进度暂时没连上，正在恢复连接。'
    :error instanceof Error?error.message:'任务进度暂时无法读取，请查看连接状态。';
  return {kind,connection,message};
}

export function coordinatorReadFeedback(issues:CoordinatorReadIssues) {
  const values=Object.values(issues).filter((issue):issue is CoordinatorReadIssue=>Boolean(issue));
  return {
    error:values.filter(issue=>!issue.connection).at(-1)?.message??'',
    notice:values.filter(issue=>issue.connection).at(-1)?.message??'',
  };
}
