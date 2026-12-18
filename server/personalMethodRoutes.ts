import express,{type Express,type RequestHandler} from 'express';
import type {Store} from './db.js';
import {asyncRoute} from './middleware.js';
import {
  editPersonalMethod,personalMethodCandidates,personalMethodLibrary,
  PersonalMethodError,saveMethodPreference,savePersonalMethod,
} from './personalMethods.js';

export function installPersonalMethodRoutes(app:Express,keyAuth:readonly RequestHandler[],store:Store){
  const router=express.Router();
  router.use(...keyAuth);
  router.use((_req,res,next)=>{res.setHeader('Cache-Control','private, no-store');next();});
  const scope=(req:express.Request)=>({workspaceId:req.workspaceId!,userId:req.user!.id});
  router.get('/',asyncRoute(async(req,res)=>{
    res.json(personalMethodLibrary(await store.read(),scope(req)));
  }));
  router.get('/candidates',asyncRoute(async(req,res)=>{
    res.json(personalMethodCandidates(await store.read(),scope(req),req.query.taskId));
  }));
  router.post('/',asyncRoute(async(req,res)=>{
    res.json(await store.mutate(db=>savePersonalMethod(db,scope(req),req.body)));
  }));
  router.patch('/:id',asyncRoute(async(req,res)=>{
    res.json(await store.mutate(db=>editPersonalMethod(db,scope(req),req.params.id,req.body)));
  }));
  router.post('/preferences',asyncRoute(async(req,res)=>{
    res.json(await store.mutate(db=>saveMethodPreference(db,scope(req),req.body)));
  }));
  router.post('/:id/preference',asyncRoute(async(req,res)=>{
    res.json(await store.mutate(db=>saveMethodPreference(db,scope(req),req.body,String(req.params.id))));
  }));
  router.use((error:unknown,_req:express.Request,res:express.Response,next:express.NextFunction)=>{
    if(!(error instanceof PersonalMethodError))return next(error);
    res.status(error.status).json({error:error.message,requestId:res.locals.requestId});
  });
  app.use('/api/personal-methods',router);
}
