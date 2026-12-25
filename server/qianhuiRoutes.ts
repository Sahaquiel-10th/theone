import express,{type Express,type Request,type RequestHandler} from 'express';
import type {Store} from './db.js';
import {asyncRoute} from './middleware.js';
import {assertQianhuiAccess,type QianhuiSourceService} from './qianhuiSource.js';
import {QianhuiWorks,publicQianhuiError} from './qianhuiWorks.js';
import {QianhuiError,requestKey,textField} from './qianhuiContent.js';
import type { NoteSearch } from './qianhuiNotes.js';

const actorOf=(req:Request)=>({id:req.user!.id,workspaceId:req.workspaceId!,sessionRole:req.user!.role});
export function installQianhuiRoutes(app:Express,auth:readonly RequestHandler[],store:Store,
  source:Pick<QianhuiSourceService,'status'|'bind'|'search'|'verifySnapshot'>,verifyKey:(req:Request)=>Promise<void>,enabled:()=>boolean,notes?:NoteSearch) {
  const works=new QianhuiWorks(store,source,undefined,notes);
  const router=express.Router();
  router.use(...auth,(req,res,next)=>{
    res.setHeader('Cache-Control','no-store');
    void store.read().then(db=>{assertQianhuiAccess(db,actorOf(req));next();}).catch(next);
  });
  const requireSource=()=>{if (!enabled()) throw new QianhuiError('管理员尚未启用 ima 知识连接',409,'QIANHUI_SOURCE_DISABLED');};
  router.get('/source',asyncRoute(async(req,res)=>{
    if (!enabled()) return res.json({ready:false,libraryName:null,canConfigure:false,libraries:[],message:'管理员尚未启用 ima 知识连接'});
    return res.json(await source.status(actorOf(req)));
  }));
  router.put('/source',asyncRoute(async(req,res)=>{
    requireSource(); await verifyKey(req);
    res.json(await source.bind(actorOf(req),textField(req.body?.libraryId,500,'素材库')));
  }));
  router.post('/source/test',asyncRoute(async(req,res)=>{
    requireSource(); await verifyKey(req);
    const actor=actorOf(req);
    const retrieved=await source.search(actor,textField(req.body?.query,500,'测试问题'));
    const status=await source.status(actor);
    source.verifySnapshot(await store.read(),actor,retrieved.binding);
    res.json({libraryName:status.libraryName,items:retrieved.items.slice(0,5).map(s=>({title:s.title,content:s.content.slice(0,600)}))});
  }));
  router.get('/works',asyncRoute(async(req,res)=>res.json({works:await works.list(actorOf(req))})));
  router.get('/requests/:key',asyncRoute(async(req,res)=>res.json(await works.request(actorOf(req),requestKey(req.params.key)))));
  router.patch('/works/:id',asyncRoute(async(req,res)=>res.json({work:await works.edit(actorOf(req),String(req.params.id),req.body)})));
  router.delete('/works/:id',asyncRoute(async(req,res)=>{await works.remove(actorOf(req),String(req.params.id));res.json({ok:true});}));
  router.post('/generate',asyncRoute(async(req,res)=>{
    if (!req.oneKeyDeviceId) throw new QianhuiError('请连接 ONE Key',428,'ONE_KEY_REQUIRED');
    const work=await works.generate(actorOf(req),req.oneKeyDeviceId,req.body,()=>verifyKey(req),requireSource);
    res.json({work});
  }));
  router.use((error:unknown,_req:Request,res:express.Response,_next:express.NextFunction)=>{
    const safe=publicQianhuiError(error);
    res.status(safe.status).json({error:safe.message,code:safe.code});
  });
  app.use('/api/qianhui',router);
}
