import type {ConversationRunTurn} from '../server/conversationTurns';
import {mergeConversationRuns,watchConversationRuns} from './conversationRuns';
import {assertCoordinatorInput} from './coordinatorInput';
import { useCallback, useEffect, useMemo, useRef } from "react";
import type { api as Api } from "./oneApi";
import { ApiError } from "./oneApi";
import { approveFeaturePrices } from './FeatureBudgetSettings';
import { coordinatorMessage } from './coordinatorMessage';
import {coordinatorDialogue} from './coordinatorDialogue';
import {coordinatorRecoveryCopy,parseCoordinatorFailure} from './coordinatorRecovery';
import {chatSubmission,forgetChatSubmission} from './chatSubmission';
import {receiptMayBeMissing} from './responseProgressState';
import {applyReviewedReceipts} from './taskTransferLifecycle';
import {mergeCoordinatorMessages, mergeCoordinatorLinks, mergeCoordinatorReceipt, seedCoordinatorReceipt, coordinatorHistoryCursor, coordinatorReceiptFailure, isCoordinatorReceipt, type CoordinatorReceipt} from './coordinatorHistory';
import {invalidCoordinatorReceipt,recoverCoordinatorSubmission,unacceptedCoordinatorFailure} from './coordinatorSubmissionRecovery';
import {coordinatorDirectSubmissionAccepted} from './coordinatorDirectRecovery';
import {coordinatorReadIssue,coordinatorReadFeedback,type CoordinatorReadIssues,type CoordinatorReadSource} from './coordinatorReadFeedback';
import {coordinatorDrafts,coordinatorSubmissionPayload,saveCoordinatorDraft,forgetCoordinatorDraft,markCoordinatorDraft} from './coordinatorDrafts';
import {coordinatorPendingKey,coordinatorRequest, createCoordinatorRefreshQueue, forgetStoredCoordinatorOperation} from './coordinatorTransport';
import {useCoordinatorScopedState} from './coordinatorScopedState';
import {coordinatorDetailReadIsCurrent,coordinatorDetailRefreshPlan,coordinatorDetailVersion,type CoordinatorDetailVersion} from './coordinatorDetailRefresh';
import {viewCoordinatorTask} from './coordinatorTaskView';
import type { Conversation } from "../server/types";
import type {
  Action,
  PreviewState,
  Task,
} from "./preview/dispatchPreviewState";

type Meta = {
  recovery?:import('./taskRecovery').TaskRecovery;
  id: string;
  title: string;
  updatedAt: string;
  executorId?: string;
  queued: number;
  running: boolean;
  paused?: boolean;
  state?: string;
  localPrepared?: boolean;
  phase?: string;
  reconciling?:boolean;
  workflow?:import('./taskWorkflowView').TaskWorkflowView;
};
type Notice = {
  id: string;
  sourceId?: string;
  updatedAt?: string;
  taskId: string;
  title?: string;
  state: string;
  resultMessageId?: string;
  reported?: boolean;
  read?: boolean;
  outcome?: string;
  notionReceipt?:import('./taskRecovery').NotionReceiptView;
};
import {applyShelvedReminders,reminderFeedback,shelveCapturedReminders,type ReminderReceipt,type ReminderTarget,type TaskFollowUp,type FollowUpChoice} from './taskFollowUp';
type Snapshot = {
  turns?:ConversationRunTurn[];
  topicId?:string;
  followUps?:TaskFollowUp[];
  clientScope?: string;
  history?: {hasMore:boolean;before?:string;total:number};
  enabled: boolean;
  conversation: Conversation | null;
  tasks: Meta[];
  total: number;
  notices: Notice[];
  pendingOperationId?: string;
  links?: { messageId: string; taskId: string }[];
  transfers?: Meta[];
  recentReportedReceiptIds?: string[];
};
type Job = {
  canStop?:boolean;
  retryProgress?:ConversationRunTurn['retryProgress'];
  resultOutcome?:ConversationRunTurn['resultOutcome'];
  toolNames?:string[];
  resultMessageId?:string;
  canExportWord?:boolean;
  skillNames?:string[];
  updatedAt?:string;
  failure?:import('./coordinatorRecovery').CoordinatorFailure;
  failureCode?:string;
  budget?:number;
  kind?:string;
  retryPower?:number;
  notionReceipt?:import('./taskRecovery').NotionReceiptView;
  id: string;
  operationId: string;
  submissionOperationId?: string;
  state: string;
  inputMessageId: string;
  instruction?: string;
  error?: string;
  userReport?:string;
  dependencyBlocked?:boolean;
  verificationPending?:boolean;
  dependenciesReady?:boolean;
  waitingFor?:{taskId:string;title:string}[];
  progress?:{completed:string[];pending:string[]};
  workflow?:import('./taskWorkflowView').TaskWorkflowView;
  availableResults?:import('./TaskAvailableResults').TaskAvailableResult[];
};
type Detail = { conversation: Conversation; jobs: Job[]; recovery?: import('./taskRecovery').TaskRecovery };
export type CoordinatorSubmission = {
  assistantOnly?:boolean;
  topicId?:string;
  outputDestination?: 'chat' | 'notion' | 'local';
  featureApprovals?: import('../server/featurePricing').FeatureApproval[];
  localExecution?: boolean;
  operationId: string;
  text: string;
  modelId?: string;
  boundTaskId?: string;
  featureIds?: string[];
  attachmentIds?: string[];
  confirmedExternal?: boolean;
  webSearch?: boolean;
};
export function useCoordinator(
  api: typeof Api,
  userId: string,
  enabled: boolean,
  workspaceId = '',
) {
  const scope=useMemo(()=>({userId,api,workspaceId}),[userId,api,workspaceId]);
  const boundedApi=useMemo(()=>(<T,>(path:string,options?:RequestInit)=>coordinatorRequest<T>(api,path,options)),[api]);
  const pendingKey=useCallback((user:string)=>coordinatorPendingKey(user,workspaceId),[workspaceId]);
  const submissionScope=`coordinator:${userId}${workspaceId?':'+encodeURIComponent(workspaceId):''}`;
  const [storedSnapshot, setSnapshot] = useCoordinatorScopedState<Snapshot | null>(scope,null),
    [ready,setReady] = useCoordinatorScopedState(scope,false),
    [loadingHistory,setLoadingHistory] = useCoordinatorScopedState(scope,false),
    [historyError,setHistoryError] = useCoordinatorScopedState(scope,''),
    [outgoing, setOutgoing] = useCoordinatorScopedState<{id:string;text:string;createdAt?:string;priorIds:string[];failed?:boolean;notStarted?:boolean} | null>(scope,null),
    [progress, setProgress] = useCoordinatorScopedState<{phase:string;startedAt:string} | null>(scope,null),
    [details, setDetails] = useCoordinatorScopedState<Record<string, Detail>>(scope,{}),
    [localPending, setPending] = useCoordinatorScopedState<string | null>(scope,null),
    [error, setError] = useCoordinatorScopedState(scope,""),
    [readIssues,setReadIssues] = useCoordinatorScopedState<CoordinatorReadIssues>(scope,{}),
    [failureReply,setFailureReply]=useCoordinatorScopedState<{scope:string;operationId:string;text:string;createdAt?:string}|null>(scope,null),
    [settlement, setSettlement] = useCoordinatorScopedState<{operationId:string;status:string;taskId?:string;taskIds?:string[]} | null>(scope,null),
    [page, setPage] = useCoordinatorScopedState(scope,1);
  const reminderRequest=useMemo(()=>({locked:false}),[scope]);
  const [shelving,setShelving]=useCoordinatorScopedState(scope,false);
  const [reminderReceipt,setReminderReceipt]=useCoordinatorScopedState<ReminderReceipt|null>(scope,null);
  useEffect(()=>{
    if(!reminderReceipt||reminderReceipt.problem)return;
    const timer=window.setTimeout(()=>setReminderReceipt(null),8000);
    return ()=>window.clearTimeout(timer);
  },[reminderReceipt,setReminderReceipt]);
  const snapshot=storedSnapshot?.clientScope===userId?storedSnapshot:null;
  // Drop the old target synchronously when another tab changes topic. A late
  // async restore cannot bind an old task to the newly rendered composer.
  const topicScope=useMemo(()=>({scope,topicId:snapshot?.topicId??''}),[scope,snapshot?.topicId??'']);
  const [selected,setSelected]=useCoordinatorScopedState<string|null>(topicScope,null);
  const [bound,setBound]=useCoordinatorScopedState<string|null>(topicScope,null);
  const scopeRef=useRef(scope);scopeRef.current=scope;
  const live = useRef(true),
    sending = useRef<string|null>(null),
    pendingRef = useRef<string|null>(null),
    snapshotRef = useRef(snapshot),
    detailsRef = useRef(details),
    selectedRef = useRef(selected),
    pageRef = useRef(1),
    submissionError = useRef(""),
    resumeKey = useRef("");
  const topicRequest=useMemo(()=>({current:false}),[scope]);
  const [changingTopic,setChangingTopic]=useCoordinatorScopedState(scope,false);
  const settledReceipts=useMemo(()=>new Map<string,CoordinatorReceipt>(),[scope]);
  const receivedReceipts=useMemo(()=>new Map<string,CoordinatorReceipt>(),[scope]);
  const missingReceipts=useMemo(()=>new Set<string>(),[scope]);
  const directReceipts=useMemo(()=>({current:new Map<string,string>()}),[scope]);
  const receiptReads=useMemo(()=>new Map<string,Promise<void>>(),[scope]);
  const detailReads=useMemo(()=>new Map<string,Promise<Detail>>(),[scope]);
  const detailVersions=useMemo(()=>new Map<string,CoordinatorDetailVersion>(),[scope]);
  const detailReadRevisions=useMemo(()=>new Map<string,number>(),[scope]);
  const viewedTask=useMemo(()=>({current:undefined as string|null|undefined}),[scope]);
  const refreshRevision=useRef(0);
  const isCurrent=useCallback(()=>live.current&&scopeRef.current===scope,[scope]);
  const recordReadResult=useCallback((source:CoordinatorReadSource,error?:unknown)=>{
    if(!isCurrent())return;
    setReadIssues(old=>{
      if(error!==undefined)return {...old,[source]:coordinatorReadIssue(source,error)};
      if(!old[source])return old;
      const next={...old};delete next[source];return next;
    });
  },[isCurrent,setReadIssues]);
  const setCurrentPending=useCallback((value:string|null)=>{if(!isCurrent())return;pendingRef.current=value;setPending(value);},[isCurrent,setPending]);
  const resumeAt = useRef(0);
  const retrying=useMemo(()=>({current:new Set<string>()}),[scope]);
  const [retryingTasks,setRetryingTasks]=useCoordinatorScopedState<string[]>(scope,[]);
  const [removedTask,setRemovedTask] = useCoordinatorScopedState<string|null>(scope,null);
  snapshotRef.current = snapshot;
  detailsRef.current = details;
  selectedRef.current = selected;
  const load = useCallback(
    async (id: string,force=false,observed?:CoordinatorDetailVersion) => {
      if(!isCurrent())throw new ApiError('登录账号已切换，旧页面的操作已取消',undefined,409,'SESSION_CHANGED');
      const existing=detailReads.get(id);
      if(existing&&!force)return existing;
      const version=observed??coordinatorDetailVersion(id,[...(snapshotRef.current?.tasks??[]),...(snapshotRef.current?.transfers??[])],snapshotRef.current?.notices??[]);
      const revision=(detailReadRevisions.get(id)??0)+1;detailReadRevisions.set(id,revision);
      const request=(async()=>{
        try {
          let detail: Detail;
          try {
            detail = await coordinatorRequest<Detail>(api,`/api/coordinator/tasks/${encodeURIComponent(id)}`);
          } catch (e) {
            if (!(e instanceof ApiError) || e.status !== 400 || !isCurrent()) throw e;
            detail = {...(await coordinatorRequest<{conversation:Conversation}>(api,`/api/conversations/${encodeURIComponent(id)}`)),jobs: []};
          }
          if(!isCurrent())throw new ApiError('登录账号已切换，旧页面的操作已取消',undefined,409,'SESSION_CHANGED');
          if(coordinatorDetailReadIsCurrent(detailReadRevisions,id,revision)){
            recordReadResult(`detail:${id}`);
            detailVersions.set(id,version);
            setDetails((old) => coordinatorDetailReadIsCurrent(detailReadRevisions,id,revision)?({ ...old, [id]: detail }):old);
          }
          return detail;
        } catch(error) {
          if(coordinatorDetailReadIsCurrent(detailReadRevisions,id,revision))recordReadResult(`detail:${id}`,error);
          throw error;
        }
      })();
      detailReads.set(id,request);
      try{return await request;}finally{if(detailReads.get(id)===request)detailReads.delete(id);}
    },
    [api,detailReads,detailVersions,detailReadRevisions,isCurrent,setDetails,recordReadResult],
  );
  const viewTask=useCallback((id:string|null)=>viewCoordinatorTask(id,{isCurrent,load,select:taskId=>{viewedTask.current=taskId;}}).catch(()=>undefined),[isCurrent,load,viewedTask]);
  const acceptReceipt=useCallback((operation:string,status:CoordinatorReceipt)=>{
    if(!isCurrent())return;
    if(!isCoordinatorReceipt(status))throw invalidCoordinatorReceipt();
    if(status.conversation&&(status.conversation.userId!==userId||workspaceId&&status.conversation.workspaceId!==workspaceId))throw invalidCoordinatorReceipt();
    recordReadResult(`receipt:${operation}`);
    if(receivedReceipts.get(operation)?.status==='completed'&&status.status!=='completed')return;
    missingReceipts.delete(operation);
    if(status.status==='pending'){
      if(settledReceipts.has(operation)||pendingRef.current&&pendingRef.current!==operation)return;
      receivedReceipts.set(operation,status);
      setCurrentPending(operation);
      setProgress(old=>status.progress||{phase:'正在等待处理结果',startedAt:old?.startedAt||snapshotRef.current?.conversation?.messages.at(-1)?.createdAt||new Date().toISOString()});
      setFailureReply(old=>old?.scope===userId&&old.operationId===operation?null:old);
      return;
    }
    receivedReceipts.set(operation,status);
    settledReceipts.set(operation,{...status,...(status.conversation?{conversation:{...status.conversation,messages:status.conversation.messages.slice(-40)}}:{})});
    if(settledReceipts.size>100)settledReceipts.delete(settledReceipts.keys().next().value!);
    if(sending.current===operation)sending.current=null;
    if(pendingRef.current===operation){setCurrentPending(null);setProgress(null);}
    setSettlement({operationId:operation,status:status.status,taskId:status.taskId,taskIds:status.taskIds});
    forgetStoredCoordinatorOperation(localStorage,pendingKey(userId),operation);
    forgetChatSubmission(submissionScope,operation);
    const businessFailure=parseCoordinatorFailure(status.failure);
    const needsReview=businessFailure?.outcome==='partial'||businessFailure?.outcome==='unknown';
    if(status.status==='completed'&&!businessFailure)forgetCoordinatorDraft(userId,workspaceId,operation);
    else markCoordinatorDraft(userId,workspaceId,operation,needsReview?'review':'failed');
    setSnapshot(old=>{
      if(old?.clientScope===userId)return mergeCoordinatorReceipt(old,operation,status);
      // A recovered server receipt is enough to show its saved answer while the
      // first snapshot is offline. An explicitly empty server conversation is not.
      if(old===null&&status.status==='completed'&&status.conversation){
        return seedCoordinatorReceipt(userId,operation,status);
      }
      return old;
    });
    if(status.status!=='completed'){
      setOutgoing(old=>old?.id===operation?{...old,failed:!needsReview}:old);
      setFailureReply({scope:userId,operationId:operation,text:coordinatorRecoveryCopy(coordinatorReceiptFailure(status),status.status==='interrupted'&&(!businessFailure||businessFailure.code==='stopped')),createdAt:new Date().toISOString()});
      submissionError.current='';setError('');
    }else{
      if(businessFailure)setOutgoing(old=>old?.id===operation?{...old,failed:!needsReview}:old);
      setFailureReply(old=>old?.scope===userId&&old.operationId===operation?null:old);
    }
  },[isCurrent,setCurrentPending,settledReceipts,receivedReceipts,missingReceipts,userId,workspaceId,pendingKey,submissionScope,setSnapshot,setSettlement,setProgress,setOutgoing,setFailureReply,setError,recordReadResult]);
  const readReceipt=useCallback((operation:string,serverOperation?:string)=>{
    if(settledReceipts.has(operation))return Promise.resolve();
    const existing=receiptReads.get(operation);
    if(existing)return existing;
    const request=(async()=>{
      try{
        const status=await coordinatorRequest<CoordinatorReceipt>(api,`/api/coordinator/messages/${encodeURIComponent(operation)}`);
        acceptReceipt(operation,status);
      }catch(e){
        if(!isCurrent())return;
        if(e instanceof ApiError&&e.status===404){
          if(settledReceipts.has(operation))return;
          if(!receiptMayBeMissing(sending.current===operation,serverOperation,operation)||pendingRef.current&&pendingRef.current!==operation)return;
          forgetStoredCoordinatorOperation(localStorage,pendingKey(userId),operation);
          missingReceipts.add(operation);receivedReceipts.delete(operation);
          markCoordinatorDraft(userId,workspaceId,operation,'missing');
          if(pendingRef.current===operation){setCurrentPending(null);setProgress(null);}
          setOutgoing(old=>old?.id===operation?{...old,failed:true}:old);
          setFailureReply({scope:userId,operationId:operation,text:coordinatorRecoveryCopy({code:'receipt_not_found',stage:'receipt',outcome:'not_started'}),createdAt:new Date().toISOString()});
          submissionError.current='';setError('');
          recordReadResult(`receipt:${operation}`);
          return;
        }
        recordReadResult(`receipt:${operation}`,e);
        throw e;
      }
    })();
    receiptReads.set(operation,request);
    void request.finally(()=>{if(receiptReads.get(operation)===request)receiptReads.delete(operation);}).catch(()=>{});
    return request;
  },[acceptReceipt,api,isCurrent,receiptReads,missingReceipts,receivedReceipts,settledReceipts,setCurrentPending,userId,workspaceId,pendingKey,setProgress,setOutgoing,setFailureReply,setError,recordReadResult]);
  const performRefresh = useCallback(
    async (nextPage = 1) => {
      if (!enabled || !isCurrent()) return;
      const revision=++refreshRevision.current;
      let persisted:string|null=null;
      try{persisted=localStorage.getItem(pendingKey(userId));}catch{}
      const operation=pendingRef.current||persisted||snapshotRef.current?.pendingOperationId;
      // Receipt recovery must not wait behind task details, history pages or even a stalled snapshot.
      const receipt=operation&&!settledReceipts.has(operation)?readReceipt(operation,snapshotRef.current?.pendingOperationId):Promise.resolve();
      const snapshotRead=(async()=>{
        let next:Snapshot;
        try {
          const watch=snapshotRef.current?.turns?.length?watchConversationRuns(snapshotRef.current.turns):[];
          next=await coordinatorRequest<Snapshot>(api,'/api/coordinator?page=1'+(watch.length?'&watch='+encodeURIComponent(watch.join(',')):''));
          const refreshed=watch.map(id=>({id}));
          if(!next||typeof next.enabled!=='boolean'||!Array.isArray(next.tasks)||!Array.isArray(next.notices))throw new ApiError('任务进度返回的格式暂时无法核对。',undefined,undefined,'INVALID_RESPONSE',false);
          if (!isCurrent()) return;
          setReady(true);
          if(next.pendingOperationId&&settledReceipts.has(next.pendingOperationId))next.pendingOperationId=undefined;
          setSnapshot((old) => {
            let merged:Snapshot={
            ...next,
            clientScope:userId,
            ...(old?.clientScope===userId&&old.conversation?.id===next.conversation?.id&&next.conversation?{
              conversation:{...next.conversation,messages:mergeCoordinatorMessages(old.conversation!.messages,next.conversation.messages)},
              turns:mergeConversationRuns(old.turns,next.turns,[...next.conversation.messages,...refreshed]),
              links:mergeCoordinatorLinks(old.links??[],next.links??[]),
              history:coordinatorHistoryCursor(old.conversation!.messages,next.conversation.messages,old.history,next.history),
            }:{}),
            tasks:pageRef.current>1||nextPage>1?[...next.tasks,...(old?.clientScope===userId?old.tasks:[]).filter(t=>!next.tasks.some(n=>n.id===t.id))]:next.tasks,
            };
            for(const [id,result] of settledReceipts)merged=mergeCoordinatorReceipt(merged,id,result);
            return merged;
          });
          pageRef.current = Math.max(nextPage, pageRef.current);
          setPage(pageRef.current);
          const affected=coordinatorDetailRefreshPlan({selected:viewedTask.current===undefined?selectedRef.current:viewedTask.current,tasks:[...next.tasks,...(next.transfers??[])],notices:next.notices,details:detailsRef.current,loadedVersions:detailVersions});
          // A slow/offline detail must never freeze sending feedback or the whole polling loop.
          void Promise.all(
            affected.map(({id,version}) => load(id,false,version).catch(() => undefined)),
          );
          const additionalPages=Array.from({length:pageRef.current-1},(_,i)=>coordinatorRequest<Snapshot>(api,`/api/coordinator?page=${i+2}`).catch(()=>null));
          if(additionalPages.length)void Promise.all(additionalPages).then(pages=>{
            if(!isCurrent()||refreshRevision.current!==revision)return;
            const incoming=pages.flatMap(p=>p?.tasks??[]);
            setSnapshot(old=>old?.clientScope===userId?{...old,tasks:[...new Map([...(pages.some(p=>!p)?old.tasks:[]),...next.tasks,...incoming].map(t=>[t.id,t])).values()]}:old);
          });
          const queued = next.tasks
            .filter((t) => t.queued > 0 && !t.paused)
            .map((t) => `${t.id}:${t.queued}:${t.updatedAt}`)
            .join("|");
          if (next.enabled && queued && (queued !== resumeKey.current || Date.now()-resumeAt.current >= 15000)) {
            resumeKey.current = queued;
            resumeAt.current = Date.now();
            void coordinatorRequest(api,"/api/coordinator/resume", {
              method: "POST",
              body: "{}",
            }).catch(() => {
              if(isCurrent())resumeKey.current = "";
            });
          }
          recordReadResult('snapshot');
        } catch(error) {
          recordReadResult('snapshot',error);
          throw error;
        }
        if(next.pendingOperationId&&!settledReceipts.has(next.pendingOperationId))await readReceipt(next.pendingOperationId,next.pendingOperationId);
      })();
      await Promise.allSettled([snapshotRead,receipt]);
    },
    [api, enabled, isCurrent, load, readReceipt, settledReceipts, detailVersions, viewedTask, userId, pendingKey,setSnapshot,setReady,setPage,recordReadResult],
  );
  const refreshQueue=useMemo(()=>createCoordinatorRefreshQueue(performRefresh),[performRefresh]);
  const refresh=useCallback((nextPage=1)=>{
    // A prior snapshot may still be waiting when a new submission is accepted.
    // Probe its receipt now, rather than waiting for that older refresh's deadline.
    let persisted:string|null=null;
    try{persisted=localStorage.getItem(pendingKey(userId));}catch{}
    const operation=pendingRef.current||persisted||snapshotRef.current?.pendingOperationId;
    if(enabled&&isCurrent()&&operation&&!settledReceipts.has(operation))void readReceipt(operation,snapshotRef.current?.pendingOperationId).catch(()=>{});
    return refreshQueue.request(nextPage);
  },[enabled,isCurrent,readReceipt,refreshQueue,settledReceipts,userId,pendingKey]);
  useEffect(()=>{
    pendingRef.current=null;sending.current=null;snapshotRef.current=null;detailsRef.current={};selectedRef.current=null;
    pageRef.current=1;resumeKey.current='';submissionError.current='';
    setSnapshot(null);setReady(false);setDetails({});setSelected(null);setBound(null);setPending(null);setProgress(null);
    setOutgoing(null);setFailureReply(null);setSettlement(null);setError('');setReadIssues({});setHistoryError('');setLoadingHistory(false);setPage(1);
    let persisted:string|null=null;try{persisted=localStorage.getItem(pendingKey(userId));}catch{}
    const drafts=coordinatorDrafts(userId,workspaceId),draft=drafts.find(item=>item.operationId===persisted)??drafts.at(-1);
    if(draft){
      setOutgoing({id:draft.operationId,text:draft.text,createdAt:draft.createdAt,priorIds:[],failed:draft.state==='failed'||draft.state==='missing',notStarted:draft.rejection?.failure.outcome==='not_started'});
      if(draft.state==='pending'){
        setCurrentPending(draft.operationId);
        setProgress({phase:'正在核对上次提交',startedAt:draft.createdAt});
      }else if(draft.state==='missing')setFailureReply({scope:userId,operationId:draft.operationId,text:coordinatorRecoveryCopy({code:'receipt_not_found',stage:'receipt',outcome:'not_started'}),createdAt:new Date().toISOString()});
      else if(draft.rejection)setFailureReply({scope:userId,operationId:draft.operationId,text:`${coordinatorRecoveryCopy(draft.rejection.failure)}${draft.rejection.requestId?` · 编号 ${draft.rejection.requestId}`:''}`,createdAt:new Date().toISOString()});
    }
  },[scope]);
  useEffect(() => {
    live.current = true;
    if (!enabled) return;
    refreshQueue.activate();
    void refresh();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, 3000);
    const focus = () => void refresh();
    const visibility = () => {if(document.visibilityState==='visible')void refresh();};
    const storage = (event:StorageEvent) => {if(event.key===pendingKey(userId))void refresh();};
    window.addEventListener("focus", focus);
    window.addEventListener('online',focus);
    document.addEventListener('visibilitychange',visibility);
    window.addEventListener('storage',storage);
    return () => {
      live.current = false;
      refreshQueue.dispose();
      clearInterval(timer);
      window.removeEventListener("focus", focus);
      window.removeEventListener('online',focus);
      document.removeEventListener('visibilitychange',visibility);
      window.removeEventListener('storage',storage);
    };
  }, [enabled, refresh, refreshQueue, userId,pendingKey]);
  async function loadHistory() {
    const current=snapshotRef.current;
    if(loadingHistory||current?.clientScope!==userId||!current.history?.hasMore||!current.history.before||!current.conversation)return;
    setLoadingHistory(true);setHistoryError('');
    try {
      const page=await coordinatorRequest<{turns?:ConversationRunTurn[];conversationId:string;messages:Conversation['messages'];history:NonNullable<Snapshot['history']>;links:{messageId:string;taskId:string}[]}>(api,`/api/coordinator/history?before=${encodeURIComponent(current.history.before)}`);
      if(!isCurrent())return;
      setSnapshot(old=>old?.clientScope===userId&&old.conversation?.id===page.conversationId?{...old,conversation:{...old.conversation,messages:mergeCoordinatorMessages(page.messages,old.conversation.messages)},turns:mergeConversationRuns(page.turns,old.turns,old.conversation.messages),history:page.history,links:mergeCoordinatorLinks(page.links,old.links??[])}:old);
    }catch(e){if(isCurrent())setHistoryError(e instanceof Error?e.message:'更早的记录暂时没打开，可以再试一次');}
    finally{if(isCurrent())setLoadingHistory(false);}
  }
  async function submit(input: CoordinatorSubmission, onQueued?:()=>void) {
    assertCoordinatorInput(input.text);
    if(topicRequest.current)throw Error('正在换话题，请稍等一下再发送。');
    // Bind to the topic displayed when the user submitted. Do not silently
    // retarget a turn after an asynchronous confirmation or another tab's switch.
    input={...input,topicId:input.topicId??snapshot?.topicId};
    if (
      sending.current ||
      pendingRef.current ||
      snapshotRef.current?.pendingOperationId&&!settledReceipts.has(snapshotRef.current.pendingOperationId)
    )
      throw Error("上一条消息还在处理，请稍候");
    sending.current = input.operationId;
    setOutgoing({id:input.operationId,text:input.text,createdAt:new Date().toISOString(),priorIds:snapshotRef.current?.conversation?.messages.map(m=>m.id!)||[]});
    setProgress({phase:'正在发送你的要求',startedAt:new Date().toISOString()});
    setCurrentPending(input.operationId);
    submissionError.current = "";
    setFailureReply(null);
    setError("");
    saveCoordinatorDraft(userId,workspaceId,input);
    try {
      onQueued?.();
      const provisional=input.operationId,payload=coordinatorSubmissionPayload(input);
      input={...payload,operationId:await chatSubmission(submissionScope,payload)};
      if(!isCurrent())throw new ApiError('登录账号已切换，旧页面的操作已取消',undefined,409,'SESSION_CHANGED');
      saveCoordinatorDraft(userId,workspaceId,input);
      if(provisional!==input.operationId)forgetCoordinatorDraft(userId,workspaceId,provisional);
      sending.current=input.operationId;
      setCurrentPending(input.operationId);
      setOutgoing(old=>old?{...old,id:input.operationId}:old);
      try {localStorage.setItem(pendingKey(userId), input.operationId);}catch{}
      const result=await coordinatorRequest<CoordinatorReceipt>(api,"/api/coordinator/messages", {
        method: "POST",
        body: JSON.stringify(input),
      });
      if(!isCurrent())throw new ApiError('登录账号已切换，旧页面的操作已取消',undefined,409,'SESSION_CHANGED');
      acceptReceipt(input.operationId,result);
      submissionError.current='';setError('');
      await refresh();
      return input.operationId;
    } catch (e) {
      if(!isCurrent()||e instanceof ApiError&&e.code==='SESSION_CHANGED')throw e;
      if(e instanceof ApiError&&['TOPIC_CHANGED','TOPIC_BUSY'].includes(e.code??''))void refresh();
      const known=receivedReceipts.get(input.operationId),rejected=unacceptedCoordinatorFailure(e);
      if(rejected&&!known){
        acceptReceipt(input.operationId,{status:'failed',failure:rejected,error:e instanceof Error?e.message:coordinatorRecoveryCopy(rejected)});
        markCoordinatorDraft(userId,workspaceId,input.operationId,'failed',{failure:rejected,requestId:e instanceof ApiError?e.requestId:undefined});
        setOutgoing(old=>old?.id===input.operationId?{...old,notStarted:true}:old);
        setFailureReply({scope:userId,operationId:input.operationId,text:e instanceof Error?e.message:coordinatorRecoveryCopy(rejected),createdAt:new Date().toISOString()});
        return input.operationId;
      }
      await recoverCoordinatorSubmission({
        isCurrent,known:()=>receivedReceipts.get(input.operationId),refresh,
        read:()=>coordinatorRequest<CoordinatorReceipt>(api,`/api/coordinator/messages/${encodeURIComponent(input.operationId)}`),
        accept:receipt=>acceptReceipt(input.operationId,receipt),error:e,
        unknown:failure=>{
          if(missingReceipts.has(input.operationId))return;
          setProgress(old=>({...old,phase:'正在核对上次提交',startedAt:old?.startedAt??new Date().toISOString()}));
          setFailureReply({scope:userId,operationId:input.operationId,text:`${coordinatorRecoveryCopy(failure)}\n\n提交编号：${input.operationId}。如果持续无法核对，请把这个编号交给管理员检查，不必反复发送。`,createdAt:new Date().toISOString()});
        },
      });
      if(!isCurrent())throw e;
      submissionError.current='';setError('');
      return input.operationId;
    } finally {
      if(isCurrent()&&sending.current===input.operationId)sending.current = null;
    }
  }
  async function direct(
    id: string,
    text: string,
    attachmentIds: string[] = [],
    outputDestination?: 'chat' | 'notion' | 'local',
    featureIds:string[]=[],
    expectedProjectId?:string|null,
    expectedModelId?:string,
    projectDiscussion=false,
  ) {
    assertCoordinatorInput(text);
    submissionError.current='';setError("");
    const receiptKey = JSON.stringify([userId,workspaceId,id,text,attachmentIds,outputDestination,...(projectDiscussion?[true]:[]),...featureIds]);
    const featureApprovals=await approveFeaturePrices(boundedApi,featureIds,id);
    if(!isCurrent())throw new ApiError('登录账号已切换，旧页面的操作已取消',undefined,409,'SESSION_CHANGED');
    const storageKey = `one-task-operation:${userId}:${encodeURIComponent(workspaceId)}:${id}`;
    let operationId = directReceipts.current.get(receiptKey);
    if(!operationId) {
      try { const saved=JSON.parse(localStorage.getItem(storageKey)||"null");
        const bytes=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(receiptKey));
        const fingerprint=Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,"0")).join("");
        operationId=saved?.fingerprint===fingerprint?saved.operationId:crypto.randomUUID();
        localStorage.setItem(storageKey,JSON.stringify({fingerprint,operationId}));
      } catch { operationId=crypto.randomUUID(); }
      directReceipts.current.set(receiptKey,operationId!);
    }
    if(!isCurrent())throw new ApiError('登录账号已切换，旧页面的操作已取消',undefined,409,'SESSION_CHANGED');
    const forgetDirect=()=>{
      if(directReceipts.current.get(receiptKey)===operationId)directReceipts.current.delete(receiptKey);
      try{const saved=JSON.parse(localStorage.getItem(storageKey)||'null');if(saved?.operationId===operationId)localStorage.removeItem(storageKey);}catch{}
    };
    try{
      const result=await coordinatorRequest<{status?:string;failure?:unknown;message?:{content?:string;requestId?:string};operationId?:string}>(api,`/api/coordinator/tasks/${encodeURIComponent(id)}/messages`, {
        method: "POST",
        body: JSON.stringify({ operationId, text, attachmentIds, featureApprovals, outputDestination, expectedProjectId, expectedModelId, ...(projectDiscussion?{projectDiscussion:true}:{}), ...(featureIds.length?{featureIds,confirmedExternal:true}:{}) }),
      });
      if(!isCurrent())return;
      const failure=parseCoordinatorFailure(result?.failure);
      if(failure||result?.status==='failed'){
        const safeFailure=failure??{code:'invalid_receipt' as const,stage:'receipt' as const,outcome:'unknown' as const};
        const message=typeof result.message?.content==='string'&&failure?result.message.content:coordinatorRecoveryCopy(safeFailure);
        const id=result.message?.requestId;
        const requestId=failure&&typeof id==='string'&&/^(?:coord|work)_[a-f0-9]{20}$/.test(id)?id:undefined;
        throw new ApiError(requestId&&!message.includes(requestId)?`${message} · 编号 ${requestId}`:message,requestId,409,'COORDINATOR_DIRECT_FAILED',false,safeFailure);
      }
    }catch(e){
      if(!isCurrent())throw e;
      if(e instanceof ApiError&&e.failure&&(e.code==='COORDINATOR_DIRECT_FAILED'||e.failure.stage!=='receipt'||unacceptedCoordinatorFailure(e))){
        // A saved failed handoff is not a successful continuation of the old
        // task. Keep its concrete reply and the caller's draft; partial/unknown
        // outcomes retain the same ID so a click cannot buy a second execution.
        // Routing can already have been billed when the worker failed to start.
        // Replay the same receipt on an identical send, even after a refresh.
        const failedHandoff=e.accepted!==false&&e.failure.stage==='tool'&&e.failure.code==='internal_error';
        if(e.failure.outcome==='not_started'&&!failedHandoff)forgetDirect();
        submissionError.current=e.message;setError(e.message);
        void load(id,true).catch(()=>{});void refresh();
        throw e;
      }
      let accepted=false;
      try{const detail=await load(id,true);accepted=coordinatorDirectSubmissionAccepted(detail,{userId,workspaceId,taskId:id,operationId:operationId!});}catch{/* Keep the original request identifier when its outcome is unknown. */}
      if(!isCurrent())throw e;
      if(!accepted){
        const message='这次续写是否收到还没确认，原话和原提交都保留着；先看这条消息下的进度，不用重发。';
        submissionError.current=message;setError(message);void refresh();
        throw new ApiError(message,undefined,undefined,'COORDINATOR_DIRECT_UNCONFIRMED',false);
      }
    }
    // A slow details panel must not keep an accepted follow-up stuck forever.
    void load(id,true).catch(()=>{});
    await refresh();
    if(!isCurrent())return;
    forgetDirect();
  }
  async function acknowledge(taskId?: string, receiptIds?: string[]) {
    const ids = (snapshotRef.current?.notices ?? [])
      .filter((n) => !n.read && (!taskId || n.taskId === taskId) && (!receiptIds || receiptIds.includes(n.id)))
      .map((n) => n.id);
    if (!ids.length) return;
    await api("/api/coordinator/notices/read", {
      method: "POST",
      body: JSON.stringify({ ids }),
    });
    if(!isCurrent())return;
    setSnapshot((old) =>
      old
        ? { ...old, notices:applyReviewedReceipts(old.notices,ids),
            followUps:old.followUps?.map(item=>ids.includes(item.id)?{...item,read:true}:item) }
        : old,
    );
  }
  async function changeTopic(expectedTopicId:string,operationId:string,onAccepted?:(topicId:string)=>void){
    if(!isCurrent()||sending.current||pendingRef.current||topicRequest.current)
      throw Error('先等当前回复结束，再换话题。');
    topicRequest.current=true;
    setChangingTopic(true);
    try{
      const result=await boundedApi<{topicId:string;messageId:string}>('/api/coordinator/topic',{
        method:'POST',body:JSON.stringify({operationId,expectedTopicId}),
      });
      if(!isCurrent())return false;
      if(!result?.topicId||!result.messageId)throw Error('还没确认话题是否切换，请再核对一次。');
      onAccepted?.(result.topicId);
      await refresh().catch(()=>{});
      if(!isCurrent())return false;
      // An acknowledged boundary survives a transient failure of the next poll.
      // Keep any newer topic already received from another tab.
      setSnapshot(old=>old&&(old.topicId??'')===expectedTopicId?{...old,topicId:result.topicId}:old);
      setBound(null);setSelected(null);setOutgoing(null);setFailureReply(null);
      return true;
    }catch(e){
      if(isCurrent())void refresh().catch(()=>{});
      if(e instanceof ApiError&&e.status&&e.status<500)throw e;
      throw Error('还没确认是否切换。再点一次可核对原请求，聊天记录会保留。');
    }finally{
      topicRequest.current=false;
      if(isCurrent())setChangingTopic(false);
    }
  }
  async function setFollowUp(item:Pick<TaskFollowUp,'taskId'|'id'>,disposition:FollowUpChoice){
    try{
      const result=await boundedApi<{ok:boolean;receiptId:string;disposition:FollowUpChoice}>(
        '/api/coordinator/tasks/'+encodeURIComponent(item.taskId)+'/follow-up',
        {method:'POST',body:JSON.stringify({receiptId:item.id,disposition})});
      if(!isCurrent())return;
      if(!result?.ok||result.receiptId!==item.id||result.disposition!==disposition)throw Error('还没确认这次调整，请重新查看任务记录。');
      setSnapshot(old=>old?{...old,
        followUps:old.followUps?.flatMap(row=>row.id!==item.id||row.taskId!==item.taskId?[row]
          :disposition==='closed'?[]:[{...row,disposition,read:true}]),
        notices:applyReviewedReceipts(old.notices,[item.id]),
      }:old);
    }finally{if(isCurrent())void refresh().catch(()=>{});}
  }
  async function shelveReminders(targets:ReminderTarget[]){
    if(!targets.length||!isCurrent()||reminderRequest.locked)return;
    reminderRequest.locked=true;
    setShelving(true);setReminderReceipt(null);
    try{
      const result=await shelveCapturedReminders(targets,items=>{
        if(!isCurrent())throw Error('工作空间已切换');
        return boundedApi('/api/coordinator/follow-ups/shelve',{method:'POST',body:JSON.stringify({items})});
      });
      if(!isCurrent())return;
      if(result.shelved.length){
        const ids=result.shelved.map(item=>item.receiptId);
        setSnapshot(old=>old?{...old,
          followUps:old.followUps&&applyShelvedReminders(old.followUps,result.shelved),
          notices:applyReviewedReceipts(old.notices,ids),
        }:old);
      }
      setReminderReceipt(reminderFeedback(result));
    }finally{
      reminderRequest.locked=false;
      if(isCurrent()){setShelving(false);void refresh().catch(()=>{});}
    }
  }
  async function readAll() {
    const result=await boundedApi<{ids:string[];count:number}>("/api/coordinator/notices/read-all",{method:"POST",body:"{}"});
    if(!isCurrent())return;
    if(!Array.isArray(result?.ids)||result.count!==result.ids.length)throw Error('还没确认已读状态，请刷新后核对。');
    if(snapshotRef.current?.followUps?.some(item=>item.disposition==='active'&&result.ids.includes(item.id)))
      setReminderReceipt({message:'未读标记已清除。点「全部收起」可隐藏待处理提醒。'});
    setSnapshot(old=>old?{...old,notices:applyReviewedReceipts(old.notices,result.ids),
      followUps:old.followUps?.map(item=>result.ids.includes(item.id)?{...item,read:true}:item)}:old);
    await refresh();
  }
  async function resumeTask(id: string, latestOnly = false) {
    await api("/api/coordinator/resume", {
      method: "POST",
      body: JSON.stringify({ continueTaskId: id, confirmed: true, latestOnly }),
    });
    await load(id);
    await refresh();
  }
  async function retryTask(id:string,budget?:number,confirmedJobId?:string) {
    if(retrying.current.has(id))return;
    retrying.current.add(id);
    setRetryingTasks([...retrying.current]);
    try{
    const detail=await load(id),job=detail.jobs.at(-1);
    if(!job)throw new Error('此任务没有可重新处理的要求');
    if(confirmedJobId&&job.id!==confirmedJobId)throw new Error('任务已有新要求或进展，请重新看一眼再确认。');
    if(!detail.recovery||!['retry','resume','review_image'].includes(detail.recovery.kind))throw new Error(detail.recovery?.message||'请刷新后查看任务恢复方式');
    const featureApprovals=await approveFeaturePrices(boundedApi,[],id);
    await api(`/api/coordinator/tasks/${encodeURIComponent(id)}/retry`,{method:'POST',body:JSON.stringify({sourceJobId:job.id,confirmed:true,featureApprovals,budget})});
    await load(id);await refresh();
    }finally{retrying.current.delete(id);if(isCurrent())setRetryingTasks([...retrying.current]);}
  }
  function dispatch(action: Action) {
    if (action.type === "select") {
      setSelected(action.taskId);
      const id = action.taskId;
      if (id)
        void load(id)
          .then(() => acknowledge(id),()=>{})
          .catch((e) => {if(isCurrent())setError(e.message);});
    } else if (action.type === "bind") setBound(action.taskId);
  }
  const metas = [...new Map([...(snapshot?.tasks ?? []),...(snapshot?.transfers ?? [])].map(t=>[t.id,t])).values()];
  for(const notice of snapshot?.notices ?? []) {
    const c=details[notice.taskId]?.conversation;
    if(c&&!metas.some(t=>t.id===c.id)) metas.push({id:c.id,title:c.title,updatedAt:c.updatedAt,queued:0,running:false});
  }
  const tasks: Task[] = metas.map((meta) => {
    const detail = details[meta.id],
      notice = snapshot?.notices.find((n) => n.taskId === meta.id),
      jobs = detail?.jobs ?? [];
    return {
      id: meta.id,
      title: meta.title,
      messages: (detail?.conversation.messages ?? []).map((m) => ({
        ...coordinatorMessage(m),
        status:
          jobs.find((j) => j.inputMessageId === m.id)?.state === "queued"
            ? "queued"
            : "done",
      })),
      active: [],
      queue: jobs
        .filter((j) => j.state === "queued")
        .map((j) => j.inputMessageId),
      dueAt: null,
      round: jobs.length,
      status: meta.running
        ? "running"
        : meta.paused ? "failed"
        : notice?.state === "failed" || notice?.state === "interrupted"
          ? "failed"
          : jobs.some((j) => j.state === "completed")
            ? "completed"
            : "idle",
      result: "",
      unread: (snapshot?.notices ?? []).some(n=>n.taskId===meta.id&&!n.read),
    };
  });
  const readFeedback=coordinatorReadFeedback(readIssues);
  const state: PreviewState = {
    tasks,
    dialogue: coordinatorDialogue({userId,messages:snapshot?.conversation?.messages??[],links:snapshot?.links,drafts:coordinatorDrafts(userId,workspaceId),outgoing,failureReply}),
    pending:
      (localPending&&!settledReceipts.has(localPending)) || (snapshot?.pendingOperationId&&!settledReceipts.has(snapshot.pendingOperationId))
        ? {
            id: localPending || snapshot!.pendingOperationId!,
            text: "",
            target: null,
            dueAt: 0,
            notices: [],
          }
        : null,
    notices: [],
    selected,
    boundTask: bound,
    lastTarget: null,
    draft: "",
    schedulerMs: 0,
    workerMs: 0,
    manual: false,
  };
  return {
    enabled: enabled && snapshot?.enabled === true,
    ready,
    state,
    dispatch,
    submit,
    direct,
    load,
    viewTask,
    refresh,
    acknowledge,
    readAll,
    changingTopic,changeTopic,setFollowUp,shelveReminders,shelving,reminderReceipt,setReminderReceipt,
    report: async (ids: string[]) => { const result=await api<{deferred?:boolean}>("/api/coordinator/reports", { method: "POST", body: JSON.stringify({ ids }) }); await refresh(); return !result.deferred; },
    resumeTask,
    retryTask,
    retryingTasks,
    removedTask,
    removeTask: async (id:string) => {
      await api(`/api/coordinator/tasks/${encodeURIComponent(id)}`,{method:'DELETE'});
      if(!isCurrent())return;
      setRemovedTask(id); if(selectedRef.current===id)setSelected(null);if(bound===id)setBound(null);
      setDetails(old=>{const next={...old};delete next[id];return next;});await refresh();
    },
    restoreTask: async () => {if(!removedTask)return;await api(`/api/coordinator/tasks/${encodeURIComponent(removedTask)}/restore`,{method:'POST',body:'{}'});if(!isCurrent())return;setRemovedTask(null);await refresh();},
    error:error||historyError||readFeedback.error,
    snapshotFailure:readIssues.snapshot?.kind,
    connectionNotice:readFeedback.notice,
    settlement,
    clearError: () => {setError("");setHistoryError('');},
    progress,
    stop: async () => {const id=pendingRef.current||snapshotRef.current?.pendingOperationId;if(!id)return;let receipt=await coordinatorRequest<CoordinatorReceipt>(api,`/api/coordinator/messages/${encodeURIComponent(id)}/stop`,{method:'POST',body:'{}'});if(receipt?.status==='completed'&&!isCoordinatorReceipt(receipt))receipt=await coordinatorRequest<CoordinatorReceipt>(api,`/api/coordinator/messages/${encodeURIComponent(id)}`);acceptReceipt(id,receipt);await refresh();},
    stopJob: async (id:string,jobId:string,inputMessageId:string,origin?:{originMessageId:string;topicId:string})=>{
      if(!isCurrent())return;
      try{
        await coordinatorRequest(api,`/api/coordinator/tasks/${encodeURIComponent(id)}/jobs/${encodeURIComponent(jobId)}/stop`,
          {method:'POST',body:JSON.stringify({inputMessageId,...origin})});
      }finally{
        if(isCurrent()){
          if(!origin||detailsRef.current[id])void load(id,true).catch(()=>{});
          await refresh();
        }
      }
    },
    stopTask: async (id:string) => {await coordinatorRequest(api,`/api/coordinator/tasks/${encodeURIComponent(id)}/stop`,{method:'POST',body:'{}'});await refresh();},
    snapshot,
    details,
    page,
    loadMore: () => refresh(page + 1),
    loadHistory,
    loadingHistory,
    historyError,
    hasEarlierHistory:snapshot?.clientScope===userId&&snapshot.history?.hasMore===true,
  };
}
