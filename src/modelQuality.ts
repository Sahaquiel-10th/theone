export type QualityStatus={enabled:boolean;active:boolean;reason:'ready'|'models'|'fixed'|'preference';revision?:string};
export type QualityRequest=<T>(url:string,options?:RequestInit)=>Promise<T>;
const endpoint='/api/me/model-quality';

export async function readQuality(api:QualityRequest,body?:{enabled:boolean;revision?:string}){
  const data=await api<QualityStatus>(endpoint,{
    ...(body?{method:'PATCH',body:JSON.stringify(body)}:{}),cache:'no-store',signal:AbortSignal.timeout(12000),
  });
  if(!data||typeof data.enabled!=='boolean'||typeof data.active!=='boolean'||!['ready','models','fixed','preference'].includes(data.reason)
    ||data.reason==='ready'&&!data.revision||data.active&&(!data.enabled||data.reason!=='ready'))
    throw Error('无法核对制作偏好');
  return data;
}
export async function changeQuality(api:QualityRequest,enabled:boolean,revision?:string){
  try{return await readQuality(api,{enabled,...(enabled?{revision}:{})});}
  catch{
    // A missing receipt is not a rejected write. Never issue a second PATCH.
    return readQuality(api);
  }
}
