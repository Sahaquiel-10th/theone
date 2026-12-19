import {ApiError} from './oneApi';

type SessionOwner={id:string;defaultWorkspaceId:string;role:string;enabled:boolean;access?:unknown};

/** A tab notification never supplies identity. Compare the server's response
 * to the exact scope that owns the draft, including company privileges. */
export function sameWorkspaceSession(before:SessionOwner|null,after:SessionOwner,access?:unknown){
  return !!before?.id && !!before.defaultWorkspaceId && before.enabled && after.enabled &&
    before.id===after.id && before.defaultWorkspaceId===after.defaultWorkspaceId &&
    before.role===after.role && JSON.stringify(before.access)===JSON.stringify(access);
}

export type KeyLoginState='start'|'expired'|'unavailable'|'disconnected'|'upgrade'|'offline'|'unknown'|'signed-out';

/** A tab return must not race a one-use code with an unauthenticated GET.
 * The code lives only in the original request, never in the verification. */
export function startKeyLogin<T>(redeem:()=>Promise<T>,checkIdentity:()=>Promise<T>){
  let verify=false;
  const result=redeem().then(identity=>verify?checkIdentity():identity);
  return {result,verifyOnReturn(){verify=true;}};
}

export function keyLoginFailure(error:unknown,redeeming:boolean,previous?:KeyLoginState):KeyLoginState {
  if(error instanceof ApiError){
    if(error.code==='ONE_KEY_UPGRADE_REQUIRED')return 'upgrade';
    if(error.code==='ACCOUNT_UNAVAILABLE'||error.status===403||redeeming&&error.message.includes('绑定已失效'))return 'unavailable';
    // Older servers return REQUEST_FAILED and append a request number.
    if(redeeming&&(error.code==='LOGIN_CODE_EXPIRED'||error.status===400&&error.message.includes('登录码已过期或已使用')))return 'expired';
    if(error.status===428)return 'disconnected';
    if(error.status===401)return previous==='expired'||previous==='signed-out'?previous:'start';
  }
  return redeeming?'unknown':'offline';
}

/** A resolved fetch alone (e.g. an HTML fallback or empty JSON) is not a logout receipt. */
export async function confirmLogout(request:(path:string,options:RequestInit)=>Promise<unknown>) {
  const receipt=await request('/api/auth/logout',{method:'POST',signal:AbortSignal.timeout(15_000)});
  if(!receipt||typeof receipt!=='object'||!('ok' in receipt)||receipt.ok!==true)throw new Error('退出未确认');
}
