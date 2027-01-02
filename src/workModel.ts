import type {QualityRequest} from './modelQuality';

export type WorkModelStatus={
  models:{id:string;name:string}[];
  defaultModelId:string;
  selectedModelId:string|null;
  selection:'one'|'chosen'|'unavailable';
  revision:string;
};
export type WorkChoice=Pick<WorkModelStatus,'revision'> & {modelId:string|null};

export async function readWorkModel(api:QualityRequest,change?:WorkChoice){
  const value=await api<WorkModelStatus>('/api/me/work-model',{
    ...(change?{method:'PATCH',body:JSON.stringify(change)}:{}),
    cache:'no-store',signal:AbortSignal.timeout(12000),
  });
  if(!value||!Array.isArray(value.models)||value.models.some(m=>!m||typeof m.id!=='string'||!m.id||typeof m.name!=='string'||!m.name)
    ||typeof value.revision!=='string'||!value.revision||!['one','chosen','unavailable'].includes(value.selection)
    ||(value.models.length?!value.models.some(m=>m.id===value.defaultModelId):value.defaultModelId!=='')
    ||(value.selection==='chosen'?!value.models.some(m=>m.id===value.selectedModelId):value.selectedModelId!==null))
    throw Error('无法核对工作模型');
  return value;
}

export async function changeWorkModel(api:QualityRequest,change:WorkChoice){
  try{return await readWorkModel(api,change);}
  catch{
    // An interrupted PATCH can already have committed. Reconcile with a
    // single read instead of repeating the write or assuming success.
    return readWorkModel(api);
  }
}
