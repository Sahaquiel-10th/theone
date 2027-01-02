import {WordSourceUnavailable} from './wordReply.js';
import {CoordinatorInputError,CoordinatorInputTooLongError,assertCoordinatorInput,COORDINATOR_MAX_INPUT_CHARS} from '../src/coordinatorInput.js';
import express, { type Express, type RequestHandler } from "express";
import type { Store } from "./db.js";
import type { KnowledgeService } from "./knowledge/knowledgeService.js";
import { asyncRoute } from "./middleware.js";
import { CoordinatorService, ProjectModelChanged } from "./coordinatorService.js";
import { CoordinatorTopicError } from "./coordinatorTopic.js";
import {
  CoordinatorError,
  executorDefaults,
  updateExecutor,
} from "./executorProfiles.js";
import {
  ChatOperationError,
  getChatOperationResult,
  type ChatOperation,
} from "./chatOperations.js";
import type { FeatureRunDependencies } from "./featureRuns.js";
import { FeatureConfigError } from './officialFeatures.js';
import {TaskResultInboxError} from './taskResultInbox.js';
import {ImageTaskConfigurationError} from './imageTaskConfiguration.js';
import type { NotionDocuments } from './notionDocuments.js';
import type {ScopedPublicSearch} from './webSearch.js';
import {classifyCoordinatorFailure} from './coordinatorFailures.js';
import {coordinatorRecoveryCopy,parseCoordinatorFailure,type CoordinatorFailure} from '../src/coordinatorRecovery.js';
import {installOnboardingPracticeRoutes} from './onboardingPractice.js';
import type {LocalDeviceReadiness} from '../src/localDeviceReadiness.js';
import {CoordinatorLocalError} from './coordinatorLocalPolicy.js';
import {recordCoordinatorRejection,recordCoordinatorInputRejection} from './coordinatorRejectedHistory.js';
import type {NotionLinkRecoveryRequest} from './notionLinkRecovery.js';
export function installCoordinatorRoutes(
  app: Express,
  keyAuth: readonly RequestHandler[],
  admin: readonly RequestHandler[],
  store: Store,
  verifyKey: (req: express.Request) => Promise<void>,
  knowledge: Pick<KnowledgeService, "recallWithDiagnostics">,
  deps: FeatureRunDependencies & {
    notionDocuments?: NotionDocuments;
    cancelLocal?: (req:express.Request,operationId:string)=>Promise<void>;
    webSearch?: ScopedPublicSearch;
    executeLocal?: (req: express.Request, res: express.Response, cid: string, mid: string, operationId: string) => Promise<{ id: string; status: string }>;
    inspectLocalReadiness?: (req:express.Request,options?:{fresh?:boolean})=>Promise<LocalDeviceReadiness>;
  } = {},
) {
  // Trusted deployment flag only. Keep the verified legacy path available for
  // paired acceptance and rollback; never read this choice from request bodies.
  const service = new CoordinatorService(store, knowledge, {...deps,contextMode:process.env.ONE_COORDINATOR_CONTEXT_MODE==='adaptive'?'adaptive':'legacy'}),
    router = express.Router(),
    settings = express.Router();
  const page = (n: unknown) =>
    Math.max(1, Math.min(100000, Math.floor(Number(n) || 1)));
  const scope = (r: express.Request) => ({
    workspaceId: r.workspaceId!,
    userId: r.user!.id,
  });
  router.use(...keyAuth);
  settings.use(...admin);
  for (const r of [router, settings])
    r.use((_req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      next();
    });
  router.get(
    "/",
    asyncRoute(async (req, res) =>
      res.json(await service.state(scope(req), page(req.query.page),()=>verifyKey(req),req.query.watch)),
    ),
  );
  router.get('/tasks/:id/messages/:messageId/word',asyncRoute(async(req,res)=>{
    const file=await service.downloadWord(scope(req),String(req.params.id),String(req.params.messageId),()=>verifyKey(req));
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Content-Disposition',"attachment; filename*=UTF-8''"+encodeURIComponent(file.name).replaceAll("'","%27"));
    res.type(file.mime).send(file.bytes);
  }));
  router.get(
    "/tasks/:id",
    asyncRoute(async (req, res) =>
      res.json(await service.task(scope(req), String(req.params.id))),
    ),
  );
  router.get('/history', asyncRoute(async (req, res) => res.json(await service.history(scope(req), req.query.before))));
  router.post('/topic', asyncRoute(async (req, res) =>
    res.json(await service.changeTopic(scope(req), req.body, () => verifyKey(req)))));
  router.get(
    "/messages/:operationId",
    asyncRoute(async (req, res) => {
      const s = scope(req),
        db = await store.read();
      const operation = db.chatOperations?.find(
        (o) =>
          o.operationId === req.params.operationId &&
          o.workspaceId === s.workspaceId &&
          o.userId === s.userId &&
          o.requestId.startsWith("coord_"),
      );
      if (!operation) throw new CoordinatorError("消息不存在", 404);
      const failure = parseCoordinatorFailure(operation.failure) ?? (operation.status === 'failed'
        ? classifyCoordinatorFailure(new CoordinatorError(db.contextTraces.find(t => t.workspaceId === s.workspaceId && t.userId === s.userId && t.requestId === operation.requestId)?.responsePreview.slice(0, 500) ?? '调度未完成'), {stage:'receipt',outcome:'unknown'})
        : operation.status === 'interrupted' ? {code:'stopped' as const,stage:'receipt' as const,outcome:'unknown' as const} : undefined);
      if (operation.status !== "completed")
        return res.json({
          status: operation.status,
          operationId: operation.operationId,
          requestId: operation.requestId,
          error: operation.status === "failed" && failure ? coordinatorRecoveryCopy(failure) : undefined,
          failure,
          taskId: operation.dispatchedTaskId,
          taskIds:operation.dispatchedTaskIds,
          progress: operation.status==='pending' ? service.currentProgress(s,operation.operationId) : undefined,
        });
      res.json({
        status: "completed",
        ...getChatOperationResult(db, {
          ...s,
          operationId: operation.operationId,
        }),
        taskId: operation.dispatchedTaskId,
        taskIds:operation.dispatchedTaskIds,
      });
    }),
  );
  router.post(
    "/messages",
    asyncRoute(async (req, res) => {
      if(typeof req.body?.text==='string'&&req.body.text.length>COORDINATOR_MAX_INPUT_CHARS)assertCoordinatorInput(req.body.text);
      const s = scope(req),
        verify = () => verifyKey(req);
      const result = await service.dispatch(s, req.body, verify, () =>
        res
          .status(202)
          .json({ status: "pending", operationId: req.body.operationId }),
        deps.executeLocal ? (cid, mid, operationId) => deps.executeLocal!(req, res, cid, mid, operationId) : undefined,
        req.get('X-ONE-Time-Zone'),
        deps.inspectLocalReadiness?options=>deps.inspectLocalReadiness!(req,options):undefined,
        req.oneKeyDeviceId?{deviceId:req.oneKeyDeviceId,installationId:req.oneKeyInstallationId}:undefined,
      );
      if (!res.headersSent) res.json({ status: "completed", ...result });
      void service.resume(s, verify).catch(() => {});
    }),
  );
  router.post('/messages/:operationId/stop', asyncRoute(async(req,res)=>{const id=String(req.params.operationId);await verifyKey(req);await deps.cancelLocal?.(req,`local_${id}`);const result=await service.cancel(scope(req),id,()=>verifyKey(req));res.json(result);}));
  router.post('/tasks/:id/jobs/:jobId/stop',asyncRoute(async(req,res)=>{
    res.json(await service.cancelJob(scope(req),String(req.params.id),String(req.params.jobId),req.body,()=>verifyKey(req)));
  }));
  router.post('/tasks/:id/stop', asyncRoute(async(req,res)=>{
    const id=String(req.params.id),s=scope(req);await service.cancelTask(s,id,()=>verifyKey(req));
    const db=await store.read();
    const jobs=db.chatOperations?.filter(o=>o.workspaceId===s.workspaceId&&o.userId===s.userId&&o.conversationId===id&&o.workRun)||[];
    const localOperations=new Set(jobs.map(job=>`local_${job.operationId}`));
    for(const task of (db.executionTasks??[]).filter(t=>t.workspaceId===s.workspaceId&&t.userId===s.userId&&t.conversationId===id)){
      if(task.dispatchOperationId)localOperations.add(task.dispatchOperationId);
      if(task.preparationOperationId)localOperations.add(task.preparationOperationId);
    }
    for(const job of jobs){
      const legacy=`local_${job.workRun?.parentOperationId}`;
      if(db.chatOperations?.some(o=>o.workspaceId===s.workspaceId&&o.userId===s.userId&&o.conversationId===id&&o.operationId===legacy))localOperations.add(legacy);
    }
    for(const operationId of localOperations)await deps.cancelLocal?.(req,operationId);
    res.json({ok:true});
  }));
  router.delete('/tasks/:id', asyncRoute(async(req,res)=>res.json(await service.removeTask(scope(req),String(req.params.id),()=>verifyKey(req)))));
  router.post('/tasks/:id/restore', asyncRoute(async(req,res)=>res.json(await service.restoreTask(scope(req),String(req.params.id),()=>verifyKey(req)))));
  router.post('/tasks/:id/retry',asyncRoute(async(req,res)=>{
    if(req.body?.confirmed!==true||typeof req.body?.sourceJobId!=='string')throw new CoordinatorError('重新处理需确认最新要求',400);
    const verify=()=>verifyKey(req),s=scope(req);
    res.status(202).json(await service.retryLatest(s,String(req.params.id),req.body.sourceJobId,req.body.featureApprovals,verify,req.body.budget,
      deps.executeLocal?(cid,mid,operationId)=>deps.executeLocal!(req,res,cid,mid,operationId):undefined,
      deps.inspectLocalReadiness?options=>deps.inspectLocalReadiness!(req,options):undefined,
      req.oneKeyDeviceId?{deviceId:req.oneKeyDeviceId,installationId:req.oneKeyInstallationId}:undefined));
    void service.resume(s,verify).catch(()=>{});
  }));
  router.post('/tasks/:id/notion/verify', asyncRoute(async(req,res)=>{
    if (!deps.notionDocuments) throw new CoordinatorError('Notion 保存尚未连接', 428);
    const body=req.body;
    let link:NotionLinkRecoveryRequest|undefined;
    if(body!==undefined&&body!==null){
      if(typeof body!=='object'||Array.isArray(body))throw new CoordinatorError('核对要求没传完整，请刷新原任务后再试。',400);
      if(Object.keys(body).length){
        if(Object.keys(body).sort().join()!=='expectedUpdatedAt,pageUrl,selectionId,sourceJobId'||['expectedUpdatedAt','pageUrl','selectionId','sourceJobId'].some(key=>typeof body[key]!=='string'||!body[key].trim()))throw new CoordinatorError('核对要求没传完整，请刷新原任务后再试。',400);
        link={sourceJobId:body.sourceJobId,expectedUpdatedAt:body.expectedUpdatedAt,pageUrl:body.pageUrl,selectionId:body.selectionId};
      }
    }
    res.json(await service.verifyNotionResult(scope(req), String(req.params.id), () => verifyKey(req),link));
  }));
  router.post(
    "/tasks/:id/messages",
    asyncRoute(async (req, res) => {
      if(typeof req.body?.text==='string'&&req.body.text.length>COORDINATOR_MAX_INPUT_CHARS)assertCoordinatorInput(req.body.text);
      const s = scope(req),
        verify = () => verifyKey(req);
      res
        .status(202)
        .json(await service.direct(s, String(req.params.id), req.body, verify,
          deps.executeLocal?(cid,mid,operationId)=>deps.executeLocal!(req,res,cid,mid,operationId):undefined,
          deps.inspectLocalReadiness?options=>deps.inspectLocalReadiness!(req,options):undefined,
          req.oneKeyDeviceId?{deviceId:req.oneKeyDeviceId,installationId:req.oneKeyInstallationId}:undefined));
      void service.resume(s, verify).catch(() => {});
    }),
  );
  router.post(
    "/resume",
    asyncRoute(async (req, res) => {
      const taskId = req.body?.continueTaskId;
      if (
        taskId !== undefined &&
        (typeof taskId !== "string" || req.body?.confirmed !== true)
      )
        throw new CoordinatorError("继续失败后的补充需明确确认", 400);
      if(req.body?.latestOnly!==undefined && (typeof req.body.latestOnly!=='boolean'||!taskId))throw new CoordinatorError('仅处理最新要求需指定任务',400);
      res.json(await service.resume(scope(req), () => verifyKey(req), taskId, req.body?.latestOnly===true));
    }),
  );
  router.post(
    "/notices/read",
    asyncRoute(async (req, res) => {
      await verifyKey(req);
      await service.acknowledge(scope(req), req.body?.ids);
      res.json({ ok: true });
    }),
  );
  router.post('/follow-ups/shelve',asyncRoute(async(req,res)=>
    res.json(await service.shelveFollowUps(scope(req),req.body,()=>verifyKey(req))),
  ));
  router.post('/tasks/:id/follow-up', asyncRoute(async(req,res)=>
    res.json(await service.followUp(scope(req),String(req.params.id),req.body,()=>verifyKey(req))),
  ));
  router.post('/notices/read-all', asyncRoute(async (req, res) =>
    res.json(await service.acknowledgeAll(scope(req), () => verifyKey(req))),
  ));
  router.post("/reports", asyncRoute(async (req, res) => res.json(await service.report(scope(req), req.body?.ids, () => verifyKey(req)))));
  settings.get(
    "/",
    asyncRoute(async (req, res) => {
      const records = (await store.read()).settings.executorProfiles ?? [],
        q = String(req.query.q ?? "")
          .slice(0, 100)
          .toLowerCase(),
        all = records.filter((p) =>
          `${p.draft.name} ${p.draft.description}`.toLowerCase().includes(q),
        ),
        p = page(req.query.page);
      res.json({
        items: all
          .slice((p - 1) * 10, p * 10)
          .map((x) => ({
            id: x.id,
            name: x.draft.name,
            description: x.draft.description,
            enabled: x.enabled,
            version: x.published?.version ?? 0,
            revision: x.revision,
          })),
        total: all.length,
        defaults: executorDefaults(),
      });
    }),
  );
  settings.get(
    "/:id",
    asyncRoute(async (req, res) => {
      const record = (await store.read()).settings.executorProfiles?.find(
        (p) => p.id === req.params.id,
      );
      if (!record) throw new CoordinatorError("执行器不存在", 404);
      const p = page(req.query.page);
      res.json({
        ...record,
        history: record.history
          .slice()
          .reverse()
          .slice((p - 1) * 5, p * 5),
        total: record.history.length,
        defaults: executorDefaults(),
      });
    }),
  );
  settings.post(
    "/",
    asyncRoute(async (req, res) => {
      const record = await store.mutate((db) =>
        updateExecutor(db, req.user!.id, undefined, req.body),
      );
      res.json({ id: record.id });
    }),
  );
  settings.post(
    "/:id",
    asyncRoute(async (req, res) => {
      const record = await store.mutate((db) =>
        updateExecutor(db, req.user!.id, String(req.params.id), req.body),
      );
      res.json({ id: record.id });
    }),
  );
  const errors = async (
    e: unknown,
    req: express.Request,
    res: express.Response,
    next: express.NextFunction,
  ) => {
    if (res.headersSent) {
      return;
    }
    // A stale tab never appends its draft as a rejected turn on a newer topic.
    if (e instanceof CoordinatorTopicError) {
      // The same submission might have been accepted on the previous topic
      // before the response was lost. Never suggest sending it a second time.
      const accepted = req.path !== '/messages' ? false : await store.read().then(db =>
        !!db.chatOperations?.some(o => o.workspaceId === req.workspaceId && o.userId === req.user!.id && o.operationId === req.body?.operationId)
      ).catch(() => undefined);
      // Draft history is reconstructed from the reviewed failure code alone.
      // A conflict on the switch itself is not a rejected composer message.
      const failure: CoordinatorFailure = {
        code: e.code === 'TOPIC_CHANGED' && req.path === '/messages' ? 'topic_changed'
          : e.code === 'TOPIC_BUSY' ? 'conversation_busy' : 'submission_invalid',
        stage: 'accepting', outcome: accepted === false ? 'not_started' : 'unknown',
      };
      res.status(e.status).json({
        code: e.code, error: failure.code === 'topic_changed' ? coordinatorRecoveryCopy(failure) : e.message,
        accepted, historySaved: false, failure,
      });
      return;
    }
    // A dispatch may already have recorded a more precise stage than this
    // HTTP boundary. Only the exact authenticated owner's operation is read.
    let receiptChecked=false,ownedOperation:ChatOperation|undefined;
    if(req.workspaceId&&req.user&&typeof req.body?.operationId==='string'){
      try{
        const database=await store.read();
        ownedOperation=database.chatOperations?.find(o=>o.workspaceId===req.workspaceId&&o.userId===req.user!.id&&o.operationId===req.body.operationId);
        receiptChecked=true;
      }catch{/* A failed receipt lookup is uncertainty, never evidence of no admission. */}
    }
    const persisted=parseCoordinatorFailure(ownedOperation?.failure);
    let failure=persisted??classifyCoordinatorFailure(e,{stage:req.method==='GET'?'receipt':'accepting',outcome:req.method==='GET'||!receiptChecked||ownedOperation?'unknown':'not_started'});
    const adminValidation=req.baseUrl==='/api/admin/executors'&&(e instanceof CoordinatorError||e instanceof ChatOperationError||e instanceof FeatureConfigError||e instanceof TaskResultInboxError||e instanceof ImageTaskConfigurationError);
    let accepted=req.method==='POST'&&(req.path==='/messages'||/^\/tasks\/[^/]+\/messages$/.test(req.path))&&receiptChecked&&!ownedOperation?false:undefined;
    let historySaved=false;
    if(accepted===false){
      if(e instanceof CoordinatorInputTooLongError){
        try{
          const directTask=/^\/tasks\/([^/]+)\/messages$/.exec(req.path)?.[1];
          const recorded=await recordCoordinatorInputRejection(store,scope(req),directTask?{...req.body,boundTaskId:decodeURIComponent(directTask)}:req.body,res.locals.requestId);
          if(recorded)console.warn(JSON.stringify({event:'coordinator_input_rejected',requestId:res.locals.requestId,workspaceId:req.workspaceId,userId:req.user!.id,operationId:req.body.operationId,code:'input_too_long',inputChars:e.inputChars,maxInputChars:e.maxInputChars}));
        }catch{/* A diagnostic write cannot replace the controlled refusal. */}
      }else if(req.path==='/messages'){
        try{historySaved=await recordCoordinatorRejection(store,scope(req),req.body,failure,res.locals.requestId);}
        catch{/* Failed history persistence never changes the original controlled refusal. */}
      }
      // A concurrent acceptance may win while the rejection is being recorded.
      // Never attest not-started based only on the earlier read.
      try{
        const fresh=await store.read();
        const acceptedOperation=fresh.chatOperations?.find(o=>o.workspaceId===req.workspaceId&&o.userId===req.user!.id&&o.operationId===req.body.operationId);
        if(acceptedOperation){ownedOperation=acceptedOperation;accepted=undefined;historySaved=false;failure=parseCoordinatorFailure(acceptedOperation.failure)??{...failure,outcome:'unknown'};}
      }catch{accepted=undefined;failure={...failure,outcome:'unknown'};}
    }
    const changed=e instanceof ProjectModelChanged&&accepted===false;
    // The HTTP request ID stays in the response header. For a recorded direct
    // failure give the owner the ID that can be looked up in model usage.
    const requestId=req.method==='POST'&&/^\/tasks\/[^/]+\/messages$/.test(req.path)
      &&persisted&&ownedOperation?.status==='failed'&&/^(?:coord|work)_[a-f0-9]{20}$/.test(ownedOperation.requestId)
      ?ownedOperation.requestId:res.locals.requestId;
    const body={error:adminValidation||changed||e instanceof WordSourceUnavailable?e.message:coordinatorRecoveryCopy(failure),failure,
      ...(changed?{code:'PROJECT_MODEL_CHANGED'}:{}),
      ...(accepted===false?{accepted:false,...(req.path==='/messages'?{historySaved}:{})}:{}),
      ...(e instanceof CoordinatorInputTooLongError?{code:e.code,inputChars:e.inputChars,maxInputChars:e.maxInputChars}:{}),requestId};
    if(e instanceof CoordinatorInputError||e instanceof CoordinatorInputTooLongError){res.status(e.status).json(body);return;}
    if(e instanceof ImageTaskConfigurationError){res.status(428).json(body);return;}
    if (e instanceof CoordinatorError || e instanceof CoordinatorLocalError || e instanceof ChatOperationError || e instanceof FeatureConfigError || e instanceof TaskResultInboxError) {
      res.status(e.status).json(body);
      return;
    }
    res
      .status(400)
      .json(body);
  };
  router.use(errors);
  settings.use(errors);
  app.use("/api/coordinator", router);
  app.use("/api/admin/executors", settings);
  installOnboardingPracticeRoutes(app,keyAuth,store,knowledge,service,verifyKey);
  return service;
}
