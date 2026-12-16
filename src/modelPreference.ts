type ChatChoice={id:string;name:string;kind:'chat'|'image'};
type Request=<T>(path:string,options?:RequestInit)=>Promise<T>;
type Catalogue<M>={models:M[];defaultModelId:string};
export type ModelPreference<M extends ChatChoice=ChatChoice>=Catalogue<M>&{
  phase:'idle'|'saving'|'confirmed'|'unchanged'|'unknown'|'checking';
  requestedId?:string;
};

/** The preference is user-owned. Create one controller per authenticated
 * workspace view and use its identity-bound API for both reads and writes. */
export function createModelPreference<M extends ChatChoice>(api:Request){
  let current:ModelPreference<M>={models:[],defaultModelId:'',phase:'idle'};
  let revision=0;
  const listeners=new Set<()=>void>();
  function publish(value:ModelPreference<M>){
    current=value;
    for(const listener of listeners)listener();
  }
  function busy(){return current.phase==='saving'||current.phase==='checking';}
  async function read(){
    const data=await api<Catalogue<M>>('/api/models',{signal:AbortSignal.timeout(12000),cache:'no-store'});
    if(!Array.isArray(data?.models)||typeof data.defaultModelId!=='string'||
       (data.models.length?!data.models.some(m=>m.id===data.defaultModelId):!!data.defaultModelId))
      throw Error('暂时无法核对可用模型，请稍后重试。');
    return {models:data.models,defaultModelId:data.defaultModelId};
  }
  function reconcile(data:Catalogue<M>,requestedId:string){
    publish({...data,requestedId,phase:data.defaultModelId===requestedId?'confirmed':'unchanged'});
  }
  async function refresh(){
    if(busy())return;
    const token=++revision;
    try{
      const data=await read();
      if(token!==revision)return;
      if(current.phase==='unknown'&&current.requestedId)reconcile(data,current.requestedId);
      else if(current.defaultModelId===data.defaultModelId)publish({...current,...data});
      else publish({...data,phase:'idle'});
    }catch(error){if(token===revision)throw error;}
  }
  async function update(modelId:string,checkOnly=false){
    if(busy()||!modelId)return;
    if(!checkOnly&&!current.models.some(m=>m.id===modelId&&m.kind==='chat'))return;
    if(!checkOnly&&current.defaultModelId===modelId&&current.phase!=='unknown')return;
    ++revision; // Ignore an older /models response returning after the change.
    publish({...current,requestedId:modelId,phase:checkOnly?'checking':'saving'});
    if(!checkOnly){
      try{
        const response=await api<{modelId:string}>('/api/me/model',{
          method:'PATCH',body:JSON.stringify({modelId}),signal:AbortSignal.timeout(12000),
        });
        if(response?.modelId===modelId){
          publish({...current,phase:'confirmed',defaultModelId:modelId});
          return;
        }
      }catch{/* A lost acknowledgement does not mean the server rejected the write. */}
    }
    // Reconcile against the same account without issuing a second PATCH.
    try{reconcile(await read(),modelId);}
    catch{publish({...current,phase:'unknown'});}
  }
  return {
    subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
    getSnapshot:()=>current,
    refresh,
    select:(id:string)=>update(id),
    check:()=>update(current.requestedId??'',true),
  };
}

/** Agent and restored drafts can carry a specific model. A plain chat
 * always follows the latest acknowledged preference, even in an open tab. */
export function draftModel(preference:ModelPreference,override:string){
  return preference.models.find(model=>model.id===override)?.id||preference.defaultModelId||preference.models[0]?.id||'';
}
