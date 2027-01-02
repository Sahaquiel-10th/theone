import {createHash} from 'node:crypto';
import type {Express,RequestHandler} from 'express';
import type {Database,ModelConfig} from './types.js';
import type {Store} from './db.js';
import type {CodexGateway} from './codexGateway.js';
import {featureMember,type FeatureScope} from './featureRuns.js';
import {FeatureConfigError} from './officialFeatures.js';
import {asyncRoute} from './middleware.js';
import {uid} from './security.js';
import {modelDisplayName} from './modelDisplay.js';

export type WorkModel = {id:string;name:string;binding:string};
export type WorkDirectory = Pick<CodexGateway,'workModels'>;
const hash=(parts:unknown[])=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// A catalogue ID may be edited in place. Never forward local material to a
// new endpoint or a different model behind an old user choice.
export function workModelIdentity(m:ModelConfig):WorkModel {
  return {id:m.id,name:modelDisplayName(m),binding:hash([m.id,m.baseUrl,m.model,m.protocol,m.provider])};
}

export function savedWorkModel(db:Database,scope:FeatureScope){
  return db.users.find(u=>u.id===scope.userId&&u.enabled)?.workModelPreferences?.find(
    p=>p.workspaceId===scope.workspaceId&&p.userId===scope.userId);
}

export function workModelStatus(db:Database,scope:FeatureScope,gateway:WorkDirectory){
  featureMember(db,scope);
  const all=gateway.workModels(db),saved=savedWorkModel(db,scope);
  const selected=saved&&all.find(m=>m.id===saved.modelId&&m.binding===saved.binding);
  return {
    models:all.map(({id,name})=>({id,name})),defaultModelId:all[0]?.id??'',
    selectedModelId:selected?.id??null,
    selection:selected?'chosen':saved?'unavailable':'one',
    revision:hash([scope.workspaceId,scope.userId,saved,all]),
  };
}

export function saveWorkModel(db:Database,scope:FeatureScope,gateway:WorkDirectory,input:unknown,requestId:string){
  const current=workModelStatus(db,scope,gateway);
  const {modelId,revision}=(input??{}) as Record<string,unknown>;
  if(!input||typeof input!=='object'||Object.keys(input).some(key=>!['modelId','revision'].includes(key))
    ||modelId!==null&&typeof modelId!=='string')throw new FeatureConfigError('请选择工作模型。');
  const model=gateway.workModels(db).find(m=>m.id===modelId);
  if(current.revision!==revision||modelId!==null&&!model)throw new FeatureConfigError('工作模型已变化，请重新核对。',409);
  const user=db.users.find(u=>u.id===scope.userId)!;
  user.workModelPreferences=(user.workModelPreferences??[]).filter(p=>p.workspaceId!==scope.workspaceId||p.userId!==scope.userId);
  if(model)user.workModelPreferences.push({workspaceId:scope.workspaceId,userId:scope.userId,modelId:model.id,binding:model.binding});
  db.auditLogs.push({id:uid('aud'),workspaceId:scope.workspaceId,actorUserId:scope.userId,requestId,
    action:model?'user.work_model.selected':'user.work_model.reset',targetType:'model',targetId:model?.id,createdAt:new Date().toISOString()});
  return workModelStatus(db,scope,gateway);
}

export function installWorkModelRoutes(app:Express,gateway:WorkDirectory,store:Store,keyAuth:readonly RequestHandler[]){
  for(const method of ['get','patch'] as const)app[method]('/api/me/work-model',...keyAuth,asyncRoute(async(req,res)=>{
    res.set('Cache-Control','no-store');
    const scope={workspaceId:req.workspaceId!,userId:req.user!.id};
    try{
      res.json(method==='get'?workModelStatus(await store.read(),scope,gateway):
        await store.mutate(db=>saveWorkModel(db,scope,gateway,req.body,res.locals.requestId)));
    }catch(e){
      if(!(e instanceof FeatureConfigError))throw e;
      res.status(e.status).json({error:e.message});
    }
  }));
}
