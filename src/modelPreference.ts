type ChatChoice={id:string;name:string;kind:'chat'|'image'};
type Request=<T>(path:string,options?:RequestInit)=>Promise<T>;
type Catalogue<M>={
  models:M[]; defaultModelId:string;
  /** Older deployments only returned the draft fallback. */
  selection?:'one'|'chosen'|'unavailable';
  oneChatModelId?:string; oneTaskModelId?:string;
};
export type ModelPreference<M extends ChatChoice=ChatChoice>=Catalogue<M>&{
  phase:'idle'|'saving'|'confirmed'|'unchanged'|'unknown'|'checking'|'unavailable';
  requestedId?:string;
};

function catalogue<M extends ChatChoice>(data:Catalogue<M>):Catalogue<M>{
  const valid=(id:string)=>typeof id==='string'&&data.models.some(m=>m.kind==='chat'&&m.id===id);
  if(!Array.isArray(data?.models)||data.models.some(m=>!m?.id||!m.name||!['chat','image'].includes(m.kind))||
    (data.models.some(m=>m.kind==='chat')?!valid(data.defaultModelId):data.defaultModelId!=='')||
    data.selection!==undefined&&(!['one','chosen','unavailable'].includes(data.selection)||
      data.selection==='chosen'&&!data.defaultModelId||
      [data.oneChatModelId,data.oneTaskModelId].some(id=>id!==''&&!valid(id!))))
    throw Error('暂时无法核对可用模型，请稍后重试。');
  return {models:data.models,defaultModelId:data.defaultModelId,selection:data.selection,
    oneChatModelId:data.oneChatModelId,oneTaskModelId:data.oneTaskModelId};
}

export function modelInUse(value:ModelPreference,kind:'chat'|'task'){
  const id=value.selection==='chosen'?value.defaultModelId:
    (kind==='chat'?value.oneChatModelId:value.oneTaskModelId)??value.defaultModelId;
  return value.models.find(model=>model.id===id&&model.kind==='chat');
}

/** The preference is account-wide. Create a controller per authenticated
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
    return catalogue(await api<Catalogue<M>>('/api/models',{signal:AbortSignal.timeout(12000),cache:'no-store'}));
  }
  function reconcile(data:Catalogue<M>,requestedId:string){
    // A reset can leave the effective model unchanged. Only confirm the
    // saved mode, never infer a reset from a matching display name or ID.
    const confirmed=requestedId===''?data.selection==='one':
      data.defaultModelId===requestedId&&(data.selection==='chosen'||data.selection===undefined);
    publish({...data,requestedId,phase:confirmed?'confirmed':'unchanged'});
  }
  async function refresh(){
    if(busy())return;
    const token=++revision;
    try{
      const data=await read();
      if(token!==revision)return;
      if(current.phase==='unknown'&&current.requestedId!==undefined)reconcile(data,current.requestedId);
      else if(current.phase!=='unavailable'&&current.defaultModelId===data.defaultModelId&&current.selection===data.selection)
        publish({...current,...data});
      else publish({...data,phase:'idle'});
    }catch(error){
      if(token!==revision)return;
      if(current.phase!=='unknown')publish({...current,phase:'unavailable'});
      throw error;
    }
  }
  async function update(modelId:string,checkOnly=false){
    if(busy())return;
    if(!checkOnly){
      if(modelId&&!current.models.some(m=>m.id===modelId&&m.kind==='chat'))return;
      if(current.phase!=='unknown'&&(modelId?current.selection!=='one'&&current.selection!=='unavailable'&&current.defaultModelId===modelId:
        current.selection==='one'))return;
    }
    ++revision;
    publish({...current,requestedId:modelId,phase:checkOnly?'checking':'saving'});
    if(!checkOnly){
      try{
        const response=await api<{modelId:string|null;catalogue?:Catalogue<M>}>('/api/me/model',{
          method:'PATCH',body:JSON.stringify({modelId:modelId||null}),signal:AbortSignal.timeout(12000),
        });
        if(response?.modelId===(modelId||null)){
          if(response.catalogue){reconcile(catalogue(response.catalogue),modelId);return;}
          if(modelId){publish({...current,phase:'confirmed',selection:'chosen',defaultModelId:modelId});return;}
        }
      }catch{/* A lost acknowledgement does not mean the server rejected the write. */}
    }
    try{reconcile(await read(),modelId);}
    catch{publish({...current,phase:'unknown'});}
  }
  return {
    subscribe(listener:()=>void){listeners.add(listener);return ()=>{listeners.delete(listener);};},
    getSnapshot:()=>current,
    refresh,
    select:(id:string)=>update(id),
    check:()=>current.phase==='unknown'&&current.requestedId!==undefined?
      update(current.requestedId,true):refresh().catch(()=>undefined),
  };
}

/** A bound image draft can use its own route. An ordinary conversation can
 * never implicitly switch to an image model if all chat models disappear. */
export function draftModel(preference:ModelPreference,override:string){
  return preference.models.find(model=>model.id===override)?.id||
    preference.models.find(m=>m.kind==='chat'&&m.id===preference.defaultModelId)?.id||
    preference.models.find(m=>m.kind==='chat')?.id||'';
}
