import { useEffect, useId, useRef, useState, useReducer, type FormEvent, type ReactNode, type RefObject } from "react";
import type { api as Api } from "./oneApi";
import { Pagination, SearchPicker, SettingsDialog } from "./SettingsControls";
import { MessageMarkdown } from "./MessageMarkdown";
import {PublicServicePanel} from './PublicServicePanels';
import {VisitorAccountPanel} from './VisitorAccountPanel';
import {AvatarBusinessFields,AvatarMethodFields,AvatarWelcomeFields} from './AvatarConfiguration';
import {AvatarGuestService,AvatarServiceManagement} from './AvatarBusinessPanels';
import {AvatarArtifacts} from './AvatarArtifacts';
import {AvatarPublicIdentity} from './AvatarPublicIdentity';
import {AvatarDebugPanel,type AvatarDebugSession} from './AvatarDebugPanel';
import {SESSION_EVENT} from './oneApi';
import {copyAvatarDraft} from './avatarDraftCopy';
import {avatarDraftFingerprint,clearAvatarDraft,readAvatarDraft,saveAvatarDraft,markAvatarDraftPending,readAvatarDraftPending,clearAvatarDraftPending,type AvatarDraftScope,type AvatarDraftTarget} from './avatarDraftPersistence';
import {avatarRunProgress,avatarServicePayload,emptyAvatarBusiness,emptyAvatarService,normalizedAvatarBusiness,normalizedAvatarService,type AvatarServiceConfig} from './AvatarService';
import {ShareLinkBubble,type ShareLinkReceipt} from './ShareLinkBubble';
import {publicationShareUrl,publishWithReceipt} from './shareLinkFission';
import {ArrowLeft,Settings2,Link2,BarChart3,Code2} from 'lucide-react';
import {FluidSplitWorkspace} from './fluid/FluidSplitWorkspace';
import {confirmedPublicationRow,createSharingOwnerRequestGate,initialSharingWorkspace,publicationSubmitIsUncertain,reconcilePublicationList,sharingWorkspaceTransition,upsertConfirmedPublication,type PublicationDraft,type PublicationList as List,type PublicationRow,type PublicationReceipt,type SharingOwnerRequest,type SharingWorkspaceAction} from './sharingWorkspaceState';
import "./public-sharing.css";
import "./avatar-configuration.css";
import "./avatar-workbench.css";
import "./avatar-debug.css";
import {ShareSlots,SessionLimitNotice,UsageLine,UsageSummary} from './PublicationSummary';
import type {ShareSlot,PublicationUsage} from './sharingWorkspaceState';
import {
    checkVisitorFile, readyVisitorIds, transferVisitorFile, visitorAccept, visitorFile, visitorTranscript,
    type VisitorFile, type VisitorPage, type VisitorRun
} from './visitorConversation';
import './visitor-conversation.css';

const power=(n:number)=>(n/1e6).toLocaleString("zh-CN",{maximumFractionDigits:6});
const failure=(e:unknown)=>e instanceof Error?e.message:"暂时未能完成";
const labels:Record<string,string>={getnote:"得到大脑",notion:"Notion",yinxiang:"印象笔记",flowus:"息流",feishu:"飞书"};
const emptyDraft=(models:{id:string;kind:string}[]):PublicationDraft=>({name:"",description:"",prompt:"",modelId:models.find(model=>model.kind==='chat')?.id??'',sourceIds:[],attachments:true,budget:10,perRun:1,days:7,confirmed:false,visitorPercent:0,requireLogin:false,allowedUsernames:[],service:emptyAvatarService(),serviceBusiness:emptyAvatarBusiness()});
export function SharingCostHelp(){return <details className="sharing-cost-help"><summary aria-label="查看分身费用说明">?</summary><div>收费 0% 时从你的余额扣除；大于 0% 时访客登录并使用自己的电力。低于 100% 的差额由你补贴。API 和指定访客赠送仍由你承担。到期或关闭分享后停止。</div></details>;}
export type PublicationReadyNotice={url:string;name:string;updated:boolean};
export function SharingPanel(props:Parameters<typeof SharingPanelScoped>[0]){
 return <SharingPanelScoped key={JSON.stringify([props.draftScope?.workspaceId,props.draftScope?.userId])} {...props}/>;
}
function SharingPanelScoped({api,models,externalQuery,hideSearch=false,onPublicationReady,privateSave=true,draftScope}:{api:typeof Api;models:{id:string;name:string;kind:string}[];externalQuery?:string;hideSearch?:boolean;privateSave?:boolean;draftScope?:AvatarDraftScope;onPublicationReady?:(notice:PublicationReadyNotice)=>void}){
 const [data,setData]=useState<List>(),[page,setPage]=useState(1),[query,setQuery]=useState(''),[listError,setListError]=useState(''),[editorError,setEditorError]=useState(''),[loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false);
 const [workspace,dispatch]=useReducer(sharingWorkspaceTransition,initialSharingWorkspace);
 const [debugOpen,setDebugOpen]=useState(false),[newEditorGeneration,setNewEditorGeneration]=useState(0);
 const [trash,setTrash]=useState(false),[draftNotice,setDraftNotice]=useState(''),[draftConflict,setDraftConflict]=useState<number>();
 const [staleEditor,setStaleEditor]=useState(false);
 const editorFormId=useId(),baselineDraft=useRef('');
 const debugSessions=useRef(new Map<string,AvatarDebugSession>());
 useEffect(()=>{const clear=()=>debugSessions.current.clear();window.addEventListener(SESSION_EVENT,clear);return()=>{clear();window.removeEventListener(SESSION_EVENT,clear);};},[]);
 const [draft,setDraft]=useState<PublicationDraft>(()=>emptyDraft(models)),[editing,setEditing]=useState<{id:string;version:number;legacy:boolean;owner:PublicationRow}>();
 const [usagePage,setUsagePage]=useState(1),[usageRefresh,setUsageRefresh]=useState(0),[usageError,setUsageError]=useState(''),[rows,setRows]=useState<{summary?:PublicationUsage;total:number;items:{id:string;status:string;createdAt:string;spent:number;held:number;calls:{model:string;activity:string;spent:number;status:string}[]}[]}>( );
 const slotsPanel=useRef<HTMLDetailsElement>(null);
 const [slotNotice,setSlotNotice]=useState(''),[closeError,setCloseError]=useState('');
 const [successByOwner,setSuccessByOwner]=useState<Record<string,string>>({});
 const [shareReview,setShareReview]=useState<PublicationDraft&{version:number}>(),[shareReviewError,setShareReviewError]=useState(''),[shareConfirmed,setShareConfirmed]=useState(false),[shareBusy,setShareBusy]=useState(false);
 const shareReviewRequest=useRef(0);
 const publishingOwner=workspace.pane?.kind==='publish'?workspace.pane.owner:undefined;
 const privateEditor=editing?editing.owner.status!=='active':privateSave;
 const confirmedRows=useRef(new Map<string,PublicationRow>()),uncertainKeys=useRef(new Set<string>()),newDraft=useRef<PublicationDraft|null>(null),draftsByOwner=useRef(new Map<string,{version:number;draft:PublicationDraft}>());
 const receiptSequence=useRef(0),receiptSequences=useRef(new Map<string,number>()),listRequest=useRef(0),createButton=useRef<HTMLButtonElement>(null),editorHeading=useRef<HTMLHeadingElement>(null);
 const panel=useRef<HTMLElement>(null),paneOpener=useRef<HTMLElement|null>(null),editRequests=useRef(createSharingOwnerRequestGate()),pendingEdit=useRef<SharingOwnerRequest|null>(null);
 const workspaceRef=useRef(workspace);workspaceRef.current=workspace;
 const trashRef=useRef(trash);trashRef.current=trash;
 const pendingSaveTargets=useRef(new Map<string,AvatarDraftTarget>());
 function pendingSave(target:AvatarDraftTarget){const state=readAvatarDraftPending(draftScope,target);if(state.status!=='pending')return false;pendingSaveTargets.current.set(target.kind==='new'?'new':target.ownerId,target.kind==='new'?target:{...target,version:state.baseVersion});return true;}
 function clearPendingSave(key:string,target:AvatarDraftTarget){clearAvatarDraftPending(draftScope,pendingSaveTargets.current.get(key)??target);pendingSaveTargets.current.delete(key);uncertainKeys.current.delete(key);}
 const currentUsage=workspace.pane?.kind==='usage'?workspace.pane.owner:undefined;
 function navigate(action:SharingWorkspaceAction,source?:HTMLElement){
  editRequests.current.invalidate();
  setDebugOpen(false);setCloseError('');
  const current=workspaceRef.current.pane;
  const sameReview=action.type==='open-pane'&&action.pane.kind==='publish'&&current?.kind==='publish'&&action.pane.owner.id===current.owner.id;
  if(!sameReview){shareReviewRequest.current++;setShareReview(undefined);setShareConfirmed(false);setShareReviewError('');}
  if(action.type==='open-pane'&&action.pane.kind==='usage'&&(current?.kind!=='usage'||action.pane.owner.id!==current.owner.id)){setRows(undefined);setUsageError('');}
  if(pendingEdit.current){pendingEdit.current=null;setBusy(false);}
  if(source)paneOpener.current=source;
  dispatch(action);
 }
 function closePane(){
  const secondary=panel.current?.querySelector<HTMLElement>('.sharing-workspace-split > .fluid-split-secondary');
  if(secondary?.contains(document.activeElement)&&paneOpener.current?.isConnected){
   const target=paneOpener.current;
   target.focus({preventScroll:true});
   // The primary side becomes visible only after the mobile pane closes.
   if(!target.getClientRects().length)requestAnimationFrame(()=>{
    if(!workspaceRef.current.pane&&target.isConnected)target.focus({preventScroll:true});
   });
  }
  navigate({type:'close-pane'});
 }
 // The shared primitive focuses on first reveal. A replacement detail needs
 // one handoff only when its source still has focus; never interrupt typing.
 useEffect(()=>{
  if(!workspace.pane)return;
  const source=paneOpener.current;
  const frame=requestAnimationFrame(()=>{
   const secondary=panel.current?.querySelector<HTMLElement>('.sharing-workspace-split > .fluid-split-secondary');
   if(secondary&&!secondary.hidden&&!secondary.inert&&document.activeElement===source)secondary.querySelector<HTMLElement>('h3[tabindex]')?.focus({preventScroll:true});
  });
  return()=>cancelAnimationFrame(frame);
 },[workspace.pane]);
 useEffect(()=>()=>{editRequests.current.invalidate();pendingEdit.current=null;},[api]);
 useEffect(()=>{if(externalQuery!==undefined){setQuery(externalQuery);setPage(1);}},[externalQuery]);
 useEffect(()=>{
  if(workspace.pane?.kind!=='create'&&workspace.pane?.kind!=='edit')return;
  const changed=avatarDraftFingerprint(draft)!==baselineDraft.current;
  const target:AvatarDraftTarget=editing?{kind:'existing',ownerId:editing.id,version:editing.version}:{kind:'new'};
  if(changed){
   if(editing)draftsByOwner.current.set(editing.id,{version:editing.version,draft});else newDraft.current=draft;
   if(draftConflict===undefined)setDraftNotice(saveAvatarDraft(draftScope,target,draft)?'仅暂存于本页':'尚未保存');
  }else if(draftConflict===undefined){
   if(editing)draftsByOwner.current.delete(editing.id);else newDraft.current=null;
   clearAvatarDraft(draftScope,target);setDraftNotice('');
  }
 },[draft,workspace.pane,editing,draftScope?.userId,draftScope?.workspaceId,draftConflict]);
 async function load(nextPage=page,nextQuery=query){const request=++listRequest.current;setLoading(true);try{const server=await api<List>(`/api/sharing/manage?page=${nextPage}&q=${encodeURIComponent(nextQuery)}${trash?'&trash=1':''}`);if(request!==listRequest.current)return;const merged=trash?{list:server,pending:confirmedRows.current}:reconcilePublicationList(server,confirmedRows.current,nextPage===1&&!nextQuery);confirmedRows.current=merged.pending;setData(merged.list);setListError('');}catch(error){if(request===listRequest.current)throw error;}finally{if(request===listRequest.current)setLoading(false);}}
 useEffect(()=>{setData(undefined);void load().catch(e=>setListError(failure(e)));return()=>{listRequest.current++;};},[api,page,query,trash]);
 useEffect(()=>{if(!currentUsage)return;let live=true;setRows(undefined);setUsageError('');void api<NonNullable<typeof rows>>(`/api/sharing/manage/${currentUsage.id}/usage?page=${usagePage}`).then(value=>{if(live)setRows(value);}).catch(e=>{if(live)setUsageError(failure(e));});return()=>{live=false;};},[api,currentUsage?.id,usagePage,usageRefresh]);
 useEffect(()=>{if(!publishingOwner)return;const request=++shareReviewRequest.current;setShareReview(undefined);setShareReviewError('');setShareConfirmed(false);void api<PublicationDraft&{version:number}>(`/api/sharing/manage/${publishingOwner.id}/config`).then(config=>{if(request===shareReviewRequest.current)setShareReview(config);}).catch(error=>{if(request===shareReviewRequest.current)setShareReviewError(failure(error));});return()=>{shareReviewRequest.current++;};},[api,publishingOwner?.id]);
 function beginCreate(){if(workspace.pane?.kind==='create'){editorHeading.current?.focus();return;}const initial=emptyDraft(models),saved=readAvatarDraft(draftScope,{kind:'new'});baselineDraft.current=avatarDraftFingerprint(initial);setDraftConflict(undefined);setDraftNotice(saved.status==='restored'?'已找回未保存的配置':'');setEditing(undefined);setDraft(newDraft.current??(saved.status==='restored'?saved.draft:initial));setUncertain(uncertainKeys.current.has('new')||pendingSave({kind:'new'}));setStaleEditor(false);setEditorError('');navigate({type:'open-pane',pane:{kind:'create'}},createButton.current??undefined);}
 async function edit(owner:PublicationRow,source?:HTMLElement,force=false){
  if(!force&&workspace.pane?.kind==='edit'&&editing?.id===owner.id){editorHeading.current?.focus();return;}
  editRequests.current.invalidate();const request=editRequests.current.begin(owner.id);pendingEdit.current=request;
  if(source)paneOpener.current=source;
  setBusy(true);setListError('');
  try{
   const config=await api<PublicationDraft&{version:number;legacyPrompt:boolean}>(`/api/sharing/manage/${owner.id}/config`);
   if(!editRequests.current.isCurrent(request))return;
   const cached=draftsByOwner.current.get(owner.id),initial={...config,visitorPercent:config.visitorPercent??0,requireLogin:config.requireLogin??false,allowedUsernames:config.allowedUsernames??[],confirmed:false,service:normalizedAvatarService(config.service),serviceBusiness:normalizedAvatarBusiness(config.serviceBusiness)};
   const saved=readAvatarDraft(draftScope,{kind:'existing',ownerId:owner.id,version:config.version});
   baselineDraft.current=avatarDraftFingerprint(initial);setDraftConflict(saved.status==='conflict'?saved.baseVersion:undefined);setDraftNotice(saved.status==='conflict'?'配置已在别处更新，旧草稿保留但未覆盖新版。':saved.status==='restored'?'已找回未保存的配置':'');
   setDraft(cached?.version===config.version?{...cached.draft,confirmed:false}:saved.status==='restored'?saved.draft:initial);
   setDebugOpen(false);setEditing({id:owner.id,version:config.version,legacy:config.legacyPrompt,owner});setUncertain(uncertainKeys.current.has(owner.id)||pendingSave({kind:'existing',ownerId:owner.id,version:config.version}));setStaleEditor(false);setEditorError('');dispatch({type:'open-pane',pane:{kind:'edit',owner}});
  }catch(e){if(editRequests.current.isCurrent(request))setListError(failure(e));}
  finally{if(pendingEdit.current===request){pendingEdit.current=null;setBusy(false);}}
 }
 async function copyClosed(owner:PublicationRow,source?:HTMLElement){
  if(busy)return;
  if(newDraft.current||readAvatarDraft(draftScope,{kind:'new'}).status==='restored'||pendingSave({kind:'new'})){
   setListError('创建中的分身还有未保存的内容。先继续创建并保存，再复制这个分身。');
   createButton.current?.focus();
   return;
  }
  const request=editRequests.current.begin(owner.id);pendingEdit.current=request;
  if(source)paneOpener.current=source;
  setBusy(true);setListError('');
  try{
   const config=await api<PublicationDraft>(`/api/sharing/manage/${owner.id}/config`);
   if(!editRequests.current.isCurrent(request))return;
   if(newDraft.current||readAvatarDraft(draftScope,{kind:'new'}).status==='restored'){
    setListError('已有未保存的新分身，先保存后再复制。');return;
   }
   const copy=copyAvatarDraft(config);
   baselineDraft.current=avatarDraftFingerprint(emptyDraft(models));setDraftConflict(undefined);newDraft.current=copy;setNewEditorGeneration(value=>value+1);setDraft(copy);setEditing(undefined);setDebugOpen(false);setUncertain(uncertainKeys.current.has('new'));setEditorError('');dispatch({type:'open-pane',pane:{kind:'create'}});
  }catch(error){if(editRequests.current.isCurrent(request))setListError(failure(error));}
  finally{if(pendingEdit.current===request){pendingEdit.current=null;setBusy(false);}}
 }
 async function create(event:FormEvent){
  event.preventDefault();if(busy||uncertain||draftConflict!==undefined)return;
  const target:AvatarDraftTarget=editing?{kind:'existing',ownerId:editing.id,version:editing.version}:{kind:'new'};
  if(pendingSave(target)){setUncertain(true);return;}
  markAvatarDraftPending(draftScope,target);pendingSaveTargets.current.set(editing?.id??'new',target);
  setBusy(true);setEditorError('');
  const updated=!!editing,name=draft.name,key=editing?.id??'new',request=editRequests.current.begin(key);
  try{
   const result=await publishWithReceipt({
    publish:()=>api<PublicationReceipt>(editing?`/api/sharing/manage/${editing.id}/update`:'/api/sharing/manage',{method:'POST',body:JSON.stringify({...draft,confirmed:privateEditor||draft.confirmed,service:avatarServicePayload(normalizedAvatarService(draft.service)),...(privateEditor?{intent:'draft'}:{}),version:editing?.version})}),
    onConfirmed:response=>{
     const row=confirmedPublicationRow(response,draft,data?.sources??[],editing?.owner);
     // A new draft gains a durable owner ID on save. Carry its original trial
     // submission along so saving during an answer never loses receipt recovery.
     const trial=debugSessions.current.get(editing?.id??`new:${newEditorGeneration}`);
     if(trial)debugSessions.current.set(row.id,trial);
     confirmedRows.current.set(row.id,row);if(!trashRef.current)setData(current=>upsertConfirmedPublication(current??{ready:true,items:[],total:0,sources:[]},row));
     setSuccessByOwner(current=>({...current,[row.id]:row.status==='closed'?'配置已保存，分享仍关闭。':row.status==='draft'?'分身已保存，目前未分享。':updated?'配置已更新，原分享链接保留。':'创建完成。分享链接可从这个分身打开。'}));
     clearAvatarDraft(draftScope,editing?{kind:'existing',ownerId:editing.id,version:editing.version}:{kind:'new'});
     clearPendingSave(key,target);
     uncertainKeys.current.delete(key);if(updated)draftsByOwner.current.delete(key);else {newDraft.current=null;setNewEditorGeneration(value=>value+1);}
     if(editRequests.current.isCurrent(request)){setUncertain(false);setPage(1);setQuery('');dispatch({type:'saved'});}
     if(row.slug&&row.status==='active')onPublicationReady?.({url:publicationShareUrl(location.origin,row.slug),name,updated});
    },refresh:()=>editRequests.current.isCurrent(request)?load(1,''):Promise.resolve()
   });
   if(result.refreshError)setListError('配置已保存，分身已留在列表里；详细状态暂时未同步，可稍后刷新。');
  }catch(e){
   const unknown=publicationSubmitIsUncertain(e);if(unknown)uncertainKeys.current.add(key);else clearPendingSave(key,target);
   if(editRequests.current.isCurrent(request)){setUncertain(unknown);setStaleEditor(!!e&&typeof e==='object'&&'code' in e&&e.code==='PUBLICATION_VERSION_CHANGED');setEditorError(failure(e));}
  }finally{setBusy(false);}
 }
 async function checkUncertainResult(){
  const request=editRequests.current.begin(editing?.id??'new');
  try{await load();if(editRequests.current.isCurrent(request))closePane();}
  catch(e){if(editRequests.current.isCurrent(request))setEditorError(`仍未能核对列表：${failure(e)}`);}
 }
 function recoverConflictingDraft(){
  if(!editing||draftConflict===undefined)return;
  const saved=readAvatarDraft(draftScope,{kind:'existing',ownerId:editing.id,version:draftConflict});
  if(saved.status!=='restored'){setEditorError('旧草稿暂时无法读取，请先保留当前页面。');return;}
  // Recovery is a new private draft, never an overwrite of the newer server version.
  const copy=copyAvatarDraft(saved.draft);baselineDraft.current=avatarDraftFingerprint(emptyDraft(models));newDraft.current=copy;setNewEditorGeneration(value=>value+1);setDraft(copy);setEditing(undefined);setDraftConflict(undefined);setEditorError('');navigate({type:'open-pane',pane:{kind:'create'}});
 }
 function manageSlots(){
  closePane();
  const section=slotsPanel.current;
  if(section){
   section.open=true;
   requestAnimationFrame(()=>{
    section.querySelector('summary')?.focus();
    section.scrollIntoView({block:'start'});
   });
  }
  void load().catch(e=>setListError(failure(e)));
 }
 async function close(owner:ShareSlot){
  if(busy)return;
  setBusy(true);setListError('');setSlotNotice('');setCloseError('');
  try{
   const receipt=await api<PublicationReceipt>(`/api/sharing/manage/${owner.id}/close`,{method:'POST',body:JSON.stringify({version:owner.version,confirmed:true})});
   if(receipt.id!==owner.id||receipt.status!=='closed')throw new Error('尚未确认关闭结果，请刷新分身列表核对。');
   confirmedRows.current.delete(owner.id);
   setSuccessByOwner(current=>({...current,[owner.id]:'分享已关闭，配置和历史保留。'}));
   setData(current=>current?{...current,
    shareSlots:current.shareSlots?{...current.shareSlots,items:current.shareSlots.items.filter(row=>row.id!==owner.id)}:undefined,
    items:current.items.map(row=>row.id===owner.id?{...row,status:'closed',version:receipt.version??row.version+1}:row)
   }:current);
   if(slotsPanel.current?.open){
    slotsPanel.current.open=false;
    setSlotNotice(`「${owner.name}」已关闭，腾出了 1 个名额。`);
    requestAnimationFrame(()=>slotsPanel.current?.querySelector('summary')?.focus());
   }
   if(workspaceRef.current.pane?.kind==='close'&&workspaceRef.current.pane.owner.id===owner.id)closePane();
   try{await load();}catch{setListError('已确认关闭分享。暂时无法更新列表，请稍后刷新。');}
  }catch(e){
   if(workspaceRef.current.pane?.kind==='close'&&workspaceRef.current.pane.owner.id===owner.id)setCloseError(failure(e));
   else setListError(failure(e));
  }finally{setBusy(false);}
 }
 async function moveToTrash(owner:PublicationRow,restore=false){setBusy(true);setListError('');try{await api(`/api/sharing/manage/${owner.id}/${restore?'restore':'delete'}`,{method:'POST',body:JSON.stringify({version:owner.version,confirmed:true})});confirmedRows.current.delete(owner.id);draftsByOwner.current.delete(owner.id);setSuccessByOwner(current=>({...current,[owner.id]:restore?'分身已恢复，尚未开放分享。':'分身已移至回收站。'}));if(!restore)clearAvatarDraft(draftScope,{kind:'existing',ownerId:owner.id,version:owner.version});closePane();await load();}catch(e){setListError(failure(e));}finally{setBusy(false);}}
 function showShare(owner:PublicationRow,source?:HTMLElement){if(owner.status==='draft'||owner.status==='closed'){navigate({type:'open-pane',pane:{kind:'publish',owner}},source);return;}receiptSequences.current.set(owner.id,++receiptSequence.current);navigate({type:'open-link',ownerId:owner.id},source);}
 async function activateShare(){
  if(!publishingOwner||!shareReview||!shareConfirmed||shareBusy)return;
  const request=editRequests.current.begin(publishingOwner.id);
  setShareBusy(true);setShareReviewError('');
  try{
   const receipt=await api<PublicationReceipt>(`/api/sharing/manage/${publishingOwner.id}/publish`,{method:'POST',body:JSON.stringify({version:shareReview.version,confirmed:true})});
   if(receipt.id!==publishingOwner.id||!receipt.slug||receipt.status!=='active')throw new Error('开放结果需要核对，请刷新分身列表。');
   const row:PublicationRow={...publishingOwner,status:'active',slug:receipt.slug,version:receipt.version??shareReview.version+1,expiresAt:receipt.expiresAt??new Date(Date.now()+shareReview.days*86400000).toISOString(),syncPending:true};
   confirmedRows.current.set(row.id,row);if(!trashRef.current)setData(current=>upsertConfirmedPublication(current??{ready:true,items:[],total:0,sources:[]},row));
   setSlotNotice('');
   setSuccessByOwner(current=>({...current,[row.id]:'分享已开放，链接已保留在这个分身里。'}));
   receiptSequences.current.set(row.id,++receiptSequence.current);
   if(editRequests.current.isCurrent(request))dispatch({type:'open-link',ownerId:row.id});
   onPublicationReady?.({url:publicationShareUrl(location.origin,receipt.slug),name:row.name,updated:false});
   if(editRequests.current.isCurrent(request))try{await load();}catch{setListError('分享已开放，链接已保留；详细状态稍后可刷新。');}
  }catch(error){if(editRequests.current.isCurrent(request))setShareReviewError(failure(error));}
  finally{setShareBusy(false);}
 }

 // Teacher workbench: the direct action is Edit; sharing is a separate,
 // explicit decision. Closed records stay editable, deleted records recoverable.
 const ownerList=<section className="sharing-owner-list" aria-label="我的分身列表" aria-busy={loading}>
  <header className="sharing-owner-list-header"><div><h3>{trash?'分身回收站':'我的分身'}</h3>{trash?<p>恢复后不会自动开放分享，原配置和历史保留。</p>:null}</div>
   {!trash?<button type="button" className="primary" ref={createButton} disabled={!data?.ready||busy} onClick={beginCreate}>＋ {newDraft.current?'继续创建':'创建分身'}</button>:null}
  </header>
  <div className="avatar-list-navigation"><button type="button" disabled={busy} aria-pressed={!trash} onClick={()=>{closePane();setPage(1);setTrash(false);}}>我的分身</button><button type="button" disabled={busy} aria-pressed={trash} onClick={()=>{closePane();setPage(1);setTrash(true);}}>回收站{data?.trashTotal?' · '+data.trashTotal:''}</button></div>
  {!trash&&data?.shareSlots?<ShareSlots value={data.shareSlots} panel={slotsPanel} busy={busy||shareBusy} onClose={(owner,source)=>navigate({type:'open-pane',pane:{kind:'close',owner}},source)}/>:null}
  {!trash&&slotNotice?<p className="avatar-slot-receipt" role="status">{slotNotice}</p>:null}
  {data?.ready===false?<p role="status">分享功能准备中，请管理员完成数据库升级。</p>:null}
  {!hideSearch?<input aria-label="搜索分享分身" placeholder={trash?'搜索回收站':'搜索分身'} value={query} onChange={event=>{setQuery(event.target.value);setPage(1);}}/>:null}
  {listError?<div className="sharing-list-error" role="alert"><p>{listError}</p><button type="button" disabled={busy} onClick={()=>void load().catch(e=>setListError(failure(e)))}>刷新分身列表</button></div>:null}
  {!data&&loading?<p role="status">正在读取分身…</p>:null}
  <div className="sharing-list sharing-owner-cards">{data?.items.map(owner=>{
   const full=!!owner.sessionLimit&&owner.sessions!==undefined&&owner.sessions>=owner.sessionLimit;
   const expired=owner.status==='active'&&Date.parse(owner.expiresAt)<=Date.now(),linkOpen=workspace.linkOwnerId===owner.id;
   const receipt:ShareLinkReceipt|undefined=owner.slug?{url:publicationShareUrl(location.origin,owner.slug),name:owner.name,updated:false,fresh:false,sequence:receiptSequences.current.get(owner.id)??0}:undefined;
   const row=<div className="sharing-owner-main">
    <header><div><h4 title={owner.name}>{owner.name}</h4><small>v{owner.version??1}</small></div><span className={`sharing-owner-status ${owner.status==='closed'||expired?'is-inactive':''}`}>{owner.deletedAt?'已移至回收站':owner.status==='draft'?'未分享':owner.status==='closed'?'分享已关闭':expired?'已到期，仍占名额':'分享已开放'}</span></header>
    <p className="avatar-list-author">{owner.authorName||data.authorName||'账号作者'} · {owner.service?.mode==='knowledge'?'知识服务':'售前咨询'}</p>
    <p className="sharing-owner-description">{owner.description||'还没有填写介绍。'}</p>
    <UsageLine owner={owner}/>
    <SessionLimitNotice owner={owner} busy={busy} onCopy={source=>void copyClosed(owner,source)}/>
    {successByOwner[owner.id]?<p className="sharing-owner-success" role="status">{successByOwner[owner.id]}</p>:null}
    <footer>{owner.deletedAt?<button type="button" disabled={busy} onClick={()=>void moveToTrash(owner,true)}>恢复分身</button>:<>
     <button type="button" aria-label={`编辑分身：${owner.name}`} disabled={busy} onClick={event=>void edit(owner,event.currentTarget)}><Settings2 size={14} aria-hidden="true"/>编辑</button>
     {expired?<button type="button" disabled={busy} onClick={event=>navigate({type:'open-pane',pane:{kind:'close',owner}},event.currentTarget)}>关闭分享</button>:full&&owner.status==='closed'?null:<button type="button" aria-expanded={linkOpen} disabled={busy} onClick={event=>linkOpen?navigate({type:'close-link'}):showShare(owner,event.currentTarget)}><Link2 size={14}/>{owner.status==='draft'?'开放分享':owner.status==='closed'?'重新开放':linkOpen?'收起链接':'分享链接'}</button>}
     <details className="sharing-owner-more"><summary>更多</summary><div>
      <button type="button" onClick={event=>{setUsagePage(1);navigate({type:'open-pane',pane:{kind:'usage',owner}},event.currentTarget);}}><BarChart3 size={14}/>用量详情</button>
      {owner.status!=='draft'?<button type="button" onClick={event=>navigate({type:'open-pane',pane:{kind:'services',owner}},event.currentTarget)}><Code2 size={14}/>服务资格、API 与收益</button>:null}
      {owner.status==='closed'&&!full?<button type="button" disabled={busy} onClick={event=>void copyClosed(owner,event.currentTarget)}>复制为新分身</button>:null}
      {owner.status==='active'&&!expired?<button type="button" disabled={busy} onClick={event=>navigate({type:'open-pane',pane:{kind:'close',owner}},event.currentTarget)}>关闭分享</button>:null}
      <button type="button" disabled={busy} onClick={event=>navigate({type:'open-pane',pane:{kind:'delete',owner}},event.currentTarget)}>删除分身</button>
     </div></details>
    </>}</footer>
   </div>;
   return <article className="sharing-owner" key={owner.id} data-publication-id={owner.id}><FluidSplitWorkspace compact height={246} ratio={.46} open={linkOpen&&!owner.deletedAt} primary={row} secondary={linkOpen&&receipt?<ShareLinkBubble key={receipt.sequence} surfaceOwned receipt={receipt} availability={owner.status==='closed'||expired?'inactive':'active'} onDismiss={()=>navigate({type:'close-link'})}/>:null} primaryLabel={`${owner.name}的分身`} secondaryLabel={`${owner.name}的分享链接`} className="sharing-owner-split"/></article>;
  })}</div>
  {data?.ready&&!data.items.length&&!loading?<p className="sharing-empty">{query?'没有匹配的分身':trash?'回收站是空的。':'还没有分身。创建后，它会留在这里。'}</p>:null}
  {data&&data.total>10?<Pagination page={page} total={data.total} onChange={setPage}/>:null}
 </section>;
 const pane=workspace.pane;
 const service=normalizedAvatarService(draft.service),business=normalizedAvatarBusiness(draft.serviceBusiness),debugKey=editing?.id??`new:${newEditorGeneration}`;
 const changeBusiness=(serviceBusiness:typeof business)=>setDraft({...draft,serviceBusiness,visitorPercent:serviceBusiness.access==='entitlement'?0:draft.visitorPercent,requireLogin:serviceBusiness.access==='entitlement'?true:draft.requireLogin});
 const configForm=<form id={editorFormId} className="sharing-form avatar-config-form avatar-editor-form" onSubmit={create} aria-busy={busy}><fieldset disabled={busy} className="sharing-editor-fields">
  {editing?<><p className="hint">{privateEditor?'仅保存这个分身的配置，目前不会对外开放。':'更新后原链接不变，历史消耗不清零。访客需重新开始，新版不会带入旧会话资料。有效期从本次发布起算；有问题正在回答时暂不能更新。'}</p>{editing.legacy?<p role="alert">这是旧版发布记录，请重新填写回答要求；旧系统提示词不会重复叠加。</p>:null}</>:null}
  <AvatarEditorSection index="01" title="身份与用途" hint="先让访客知道这是谁的分身，能帮他做什么。">
   <label>分身名称<input required maxLength={60} value={draft.name} onChange={e=>setDraft({...draft,name:e.target.value})} placeholder="例如：林老师的学习顾问"/></label>
   <label>一句话介绍<input maxLength={300} value={draft.description} onChange={e=>setDraft({...draft,description:e.target.value})} placeholder="告诉访客适合问什么、能得到什么帮助"/></label>
   <AvatarWelcomeFields section="purpose" value={service} onChange={service=>setDraft({...draft,service})} authorName={data?.authorName} disabled={busy}/>
  </AvatarEditorSection>
  <div className="avatar-editor-section">
   <AvatarMethodFields value={service} onChange={service=>setDraft({...draft,service})} features={data?.availableFeatures??[]} disabled={busy}/>
   <fieldset><legend>连接你的知识库 <span>选填</span></legend>
    {data?.sources.map(s=><label className="sharing-check" key={s.id}><input type="checkbox" checked={draft.sourceIds.includes(s.id)} onChange={e=>setDraft({...draft,sourceIds:e.target.checked?[...draft.sourceIds,s.id]:draft.sourceIds.filter(id=>id!==s.id)})}/>{labels[s.provider]||s.provider} · {s.name}</label>)}
    {!data?.sources.length?<p className="hint">还没有可用连接。你仍可导入上方文档，或填写提示词。</p>:null}
    <small>{privateEditor?'保存后仍未分享。开放分享时会再次确认这些来源；未选择的来源不会读取。':'访客可提问并检索所选连接的全部已授权资料，不是单篇文档。未选择的来源不会读取。'}</small>
   </fieldset>
   {draft.sourceIds.filter(id=>!data?.sources.some(s=>s.id===id)).map(id=><p key={id}>一个原知识连接已不可用。<button type="button" onClick={()=>setDraft({...draft,sourceIds:draft.sourceIds.filter(s=>s!==id)})}>移除该来源</button></p>)}
   <label className="sharing-check"><input type="checkbox" checked={draft.attachments} onChange={e=>setDraft({...draft,attachments:e.target.checked})}/>允许访客上传附件用于问答</label>
  </div>
  <AvatarEditorSection index="03" title="模型与补充设置" hint="提示词和补充要求一起生效，不会显示给访客。">
   <details><summary>补充回答要求（选填）</summary><label>补充回答要求<textarea rows={5} maxLength={12000} value={draft.prompt} onChange={e=>setDraft({...draft,prompt:e.target.value})} placeholder={service.mode==='consultation'?'如何了解需求、解释服务边界，什么时候建议联系你本人？':'按什么方法分析、怎样引用资料、成果需要包含什么？'}/></label></details>
   <div className="sharing-model-field"><span>问答模型</span><SearchPicker label="问答模型" value={draft.modelId} options={models.filter(m=>m.kind==="chat").map(m=>({value:m.id,label:m.name}))} onChange={modelId=>setDraft({...draft,modelId})}/></div>
  </AvatarEditorSection>
  <AvatarEditorSection index="04" title="访客开场" hint="开场白与快捷问题会实时显示在旁边的访客预览里。">
   <AvatarWelcomeFields section="welcome" value={service} onChange={service=>setDraft({...draft,service})} authorName={data?.authorName} disabled={busy}/>
   <button type="button" onClick={()=>setDebugOpen(true)}>在旁边预览并试聊</button>
  </AvatarEditorSection>
  <AvatarEditorSection index="05" title="收费与访问" hint="先设置谁可以使用，再决定是否收费；不会自动代收款或续费。">
   <AvatarBusinessFields section="pricing" mode={service.mode} value={business} onChange={changeBusiness} disabled={busy}/>
   <details><summary>访客的电力与登录设置 · {draft.visitorPercent?`${draft.visitorPercent}%`:'我请客'}</summary>
    <label>访客按 ONE 基础费用的多少百分比消费<input type="number" min="0" max="1000" step="1" value={draft.visitorPercent} onChange={e=>setDraft({...draft,visitorPercent:Number(e.target.value)})}/></label>
    <p className="hint">0 表示你请客；100 表示访客承担基础费用；120 表示加价 20%。加价收益只在实际消费后形成，暂不提现。</p>
    {!data?.visitorPaymentsEnabled?<p>管理员尚未启用访客付费，目前只能设置 0%。</p>:null}
    <label className="sharing-check"><input type="checkbox" checked={draft.requireLogin||business.access==='entitlement'} disabled={business.access==='entitlement'} onChange={e=>setDraft({...draft,requireLogin:e.target.checked})}/>要求访客登录账号</label>
    <label>仅这些已注册账号可以访问（每行一个，留空不限定）<textarea rows={3} value={draft.allowedUsernames.join('\n')} onChange={e=>setDraft({...draft,allowedUsernames:e.target.value.split('\n')})}/></label>
   </details>
   <section className="sharing-budget"><header><span>分享有效期</span><SharingCostHelp/></header>
    <div className="sharing-grid"><label>有效天数<input type="number" min="1" max="90" required value={draft.days} onChange={e=>setDraft({...draft,days:Number(e.target.value)})}/></label></div>
   </section>
  </AvatarEditorSection>
  <AvatarEditorSection index="06" title="客户信息" hint={service.mode==='consultation'?'让有意向的访客自愿留下需求，方便你本人跟进。':'需要人工辅导或后续服务时，再收集必要的信息。'}>
   <AvatarBusinessFields section="contact" mode={service.mode} value={business} onChange={changeBusiness} disabled={busy}/>
  </AvatarEditorSection>
  {editing?<PublicationHistory api={api} id={editing.id}/>:null}
  <button className="primary" disabled={busy||uncertain||draftConflict!==undefined||!draft.modelId}>{busy?'正在保存…':'保存配置'}</button>
 </fieldset></form>;
 const editorState=uncertain?'保存结果待核对':draftNotice||(!editing?'尚未保存':editing.owner.status==='closed'?'已保存 · 分享关闭':privateEditor?'已保存 · 未分享':Date.parse(editing.owner.expiresAt)<=Date.now()?'已保存 · 分享到期':'已保存 · 分享开放中');
 const editorHint=uncertain||draftConflict!==undefined?'':privateEditor?'仅你可见，保存不会开放分享。':editing&&Date.parse(editing.owner.expiresAt)<=Date.now()?'保存会重新启用原链接。':'保存后对访客生效，原链接保留。';
 const editor=<SharingSubview title={editing?`编辑分身 · ${editing.owner.name}`:'创建分身'} busy={busy} headingRef={editorHeading} onClose={()=>{if(!busy)closePane();}}>
  <div className="avatar-editor-workbench" key={debugKey}>
   <div className="avatar-editor-toolbar"><p className="avatar-draft-status" role="status" title="本页暂存可在刷新或误关配置后恢复；关闭浏览器标签页后不保证保留。"><strong>{editorState}</strong>{editorHint}</p><div className="avatar-editor-toolbar-actions">
    {!privateEditor?<label className="sharing-check"><input form={editorFormId} required type="checkbox" checked={draft.confirmed} disabled={busy} onChange={e=>setDraft({...draft,confirmed:e.target.checked})}/>确认知识与访问范围，对访客生效</label>:null}
    <button type="submit" form={editorFormId} className="primary avatar-editor-save" disabled={busy||uncertain||draftConflict!==undefined||!draft.modelId}>{busy?'正在保存…':'保存配置'}</button>
    <button type="button" aria-expanded={debugOpen} onClick={()=>setDebugOpen(value=>!value)}>{debugOpen?'收起试聊':'访客预览与试聊'}</button>
   </div></div>
   {uncertain?<section className="sharing-uncertain" aria-label="核对发布结果"><p>上次保存的结果尚未确认。先查看分身列表，避免重复创建或更新；刷新不会自动重试。</p><div><button type="button" onClick={()=>void checkUncertainResult()}>核对分身列表</button><button type="button" onClick={()=>{clearPendingSave(editing?.id??'new',editing?{kind:'existing',ownerId:editing.id,version:editing.version}:{kind:'new'});setUncertain(false);setEditorError('');}}>我已核对，恢复编辑</button></div></section>:null}
   {editorError?<div className="avatar-draft-conflict" role="alert"><p>{editorError}</p>{staleEditor&&editing?<button type="button" disabled={busy} onClick={()=>void edit(editing.owner,undefined,true)}>加载最新配置（保留草稿）</button>:null}</div>:null}
   {draftConflict!==undefined?<div className="avatar-draft-conflict" role="alert"><p>已加载服务器新版。旧草稿没有覆盖它，你可以另存为新分身。</p><button type="button" onClick={recoverConflictingDraft}>将旧草稿另存为新分身</button><button type="button" onClick={()=>{if(editing)clearAvatarDraft(draftScope,{kind:'existing',ownerId:editing.id,version:draftConflict});setDraftConflict(undefined);setDraftNotice('');}}>放弃旧草稿，编辑新版</button></div>:null}
   <FluidSplitWorkspace className="avatar-editor-split" ratio={.66} open={debugOpen} primary={configForm} secondary={<AvatarDebugPanel api={api} draft={draft} authorName={data?.authorName} modelName={models.find(model=>model.id===draft.modelId)?.name} initialSession={debugSessions.current.get(debugKey)} onSessionChange={session=>debugSessions.current.set(debugKey,session)} onClose={()=>setDebugOpen(false)}/>} primaryLabel="分身配置" secondaryLabel="访客预览与调试"/>
  </div>
 </SharingSubview>;
 const allSlotsTaken=data?.shareSlots&&data.shareSlots.items.length>=data.shareSlots.limit;
 const review=<SharingSubview title={`${publishingOwner?.status==='closed'?'重新开放':'开放分享'} · ${publishingOwner?.name??'分身'}`} busy={shareBusy} onClose={()=>{if(!shareBusy)closePane();}}>{shareReview?<section className="sharing-publish-review">{allSlotsTaken?<div className="avatar-limit-notice"><strong>分享名额已用完</strong><p>请关闭一个到期或不用的分享，再回来开放。这个分身的配置已保存。</p><button type="button" onClick={manageSlots}>查看分享名额</button></div>:null}<p>{publishingOwner?.status==='closed'?'重新开放会生成新链接，旧链接和旧会话继续失效；原用量与服务资格保留。':'确认开放后，持有链接的访客才能按以下范围提问。'}</p><dl><div><dt>知识范围</dt><dd>{shareReview.sourceIds.length?shareReview.sourceIds.map(id=>data?.sources.find(source=>source.id===id)?.name??'来源已失效，请先编辑配置').join('、'):'不使用个人知识来源'}</dd></div><div><dt>访客附件</dt><dd>{shareReview.attachments?'允许上传，用于访客自己的问答':'不接受附件'}</dd></div><div><dt>费用承担</dt><dd>{shareReview.visitorPercent?`访客按基础费用的 ${shareReview.visitorPercent}% 支付，相关补贴规则保留。`:'实际问答费用由你承担；未发生问答不会扣费。'}</dd></div><div><dt>有效期</dt><dd>开放后 {shareReview.days} 天</dd></div><div><dt>访问范围</dt><dd>{shareReview.allowedUsernames?.length?`仅指定账号：${shareReview.allowedUsernames.join('、')}`:shareReview.requireLogin?'访客需要登录':'持有链接的访客'}</dd></div></dl>{!allSlotsTaken?<><label className="sharing-check"><input type="checkbox" checked={shareConfirmed} disabled={shareBusy} onChange={event=>setShareConfirmed(event.target.checked)}/>确认开放所列知识与访问范围。</label><button type="button" className="primary" disabled={!shareConfirmed||shareBusy||shareReview.sourceIds.some(id=>!data?.sources.some(source=>source.id===id))} onClick={()=>void activateShare()}>{shareBusy?'正在核对开放结果…':publishingOwner?.status==='closed'?'重新开放并生成新链接':'开放分享并生成链接'}</button></>:null}</section>:!shareReviewError?<p role="status">正在核对分身的配置与分享范围…</p>:null}{shareReviewError?<div role="alert"><p>{shareReviewError}</p>{data?.shareSlots?<button type="button" onClick={manageSlots}>查看分享名额</button>:null}</div>:null}</SharingSubview>;
 const secondary=pane?.kind==='delete'?<SharingSubview title={`删除分身 · ${pane.owner.name}`} busy={busy} onClose={closePane}><p>分身将移入回收站并停止分享，配置、用量和历史保留。以后可以恢复，但恢复不会自动开放分享。</p><footer className="avatar-dialog-actions"><button type="button" disabled={busy} onClick={closePane}>保留分身</button><button type="button" disabled={busy} onClick={()=>void moveToTrash(pane.owner)}>移至回收站</button></footer></SharingSubview>:pane?.kind==='close'?<SharingSubview title={`关闭分享 · ${pane.owner.name}`} busy={busy} onClose={closePane}><p>“{pane.owner.name}”的链接将停止服务，相关 API 授权也会撤销。关闭后释放 1 个名额，原配置、历史和已有服务资格保留。</p>{closeError?<div role="alert"><p>{closeError}</p><button type="button" onClick={manageSlots}>重新核对分享名额</button></div>:null}<footer className="avatar-dialog-actions"><button type="button" disabled={busy} onClick={closePane}>暂不关闭</button><button type="button" disabled={busy} onClick={()=>void close(pane.owner)}>关闭分享</button></footer></SharingSubview>:pane?.kind==='publish'?review:pane?.kind==='services'?<SharingSubview title={`${pane.owner.name} · 接入与收益`} onClose={closePane}><AvatarServiceManagement key={pane.owner.id} api={api} id={pane.owner.id}/><details><summary>API、访客赠送与收益</summary><PublicServicePanel api={api} publication={pane.owner}/></details></SharingSubview>:pane?.kind==='usage'?<SharingSubview title={`${pane.owner.name} · 用量`} onClose={closePane}>{rows?.summary?<UsageSummary summary={rows.summary}/>:null}<p>仅显示任务状态和费用，不展示访客原文或附件。</p>{rows?<button type="button" onClick={()=>setUsageRefresh(value=>value+1)}>刷新用量</button>:null}{usageError?<div role="alert"><p>{usageError}</p><button type="button" onClick={()=>setUsageRefresh(value=>value+1)}>重新读取用量</button></div>:null}{rows?.items.map(row=><details key={row.id}><summary>{new Date(row.createdAt).toLocaleString()} · {({completed:'完成',running:'进行中',failed:'未完成',interrupted:'已中断'} as Record<string,string>)[row.status]} · 基础用量 {power(row.spent)} 电力</summary><p>任务编号 {row.id}</p><p>预留 {power(row.held)} 电力</p>{row.calls?.map((call,index)=><p key={index}>{call.activity} · {call.model} · {power(call.spent)} 电力</p>)}</details>)}{rows?<Pagination page={usagePage} total={rows.total} onChange={setUsagePage}/>:!usageError?<p role="status">正在读取用量…</p>:null}</SharingSubview>:pane?editor:null;
 return <section ref={panel} className={`sharing-panel market-section sharing-hierarchy ${debugOpen&&(pane?.kind==='create'||pane?.kind==='edit')?'avatar-debug-open':''}`}><FluidSplitWorkspace open={pane!==null} detailKey={pane?`${pane.kind}:${'owner' in pane?pane.owner.id:'new'}`:undefined} ratio={.28} primary={ownerList} secondary={secondary} primaryLabel="我的分身列表" secondaryLabel={pane?.kind==='create'?'创建分身':pane?.kind==='edit'?`${pane.owner.name}的配置`:pane?.kind==='usage'?'分身用量':pane?.kind==='publish'?'开放分身分享':'分身接入与收益'} onSettled={open=>{if(!open&&!workspaceRef.current.pane)dispatch({type:'main-merged'});}} className="sharing-workspace-split"/></section>;
}
function AvatarEditorSection({index,title,hint,children}:{index:string;title:string;hint:string;children:ReactNode}){
 return <section className="avatar-editor-section" aria-label={title}><header className="avatar-editor-section-heading"><span className="avatar-section-index">{index}</span><div><h4>{title}</h4><p>{hint}</p></div></header><div className="avatar-editor-section-body">{children}</div></section>;
}
function SharingSubview({title,onClose,children,busy=false,headingRef}:{title:string;onClose:()=>void;children:ReactNode;busy?:boolean;headingRef?:RefObject<HTMLHeadingElement|null>}) {
 const ownHeading=useRef<HTMLHeadingElement>(null),heading=headingRef??ownHeading;
 return <section className="sharing-subview" aria-label={title}><header><div><button type="button" className="sharing-subview-back" disabled={busy} onClick={onClose}><ArrowLeft size={15}/>收回工作面板</button><h3 tabIndex={-1} ref={heading}>{title}</h3></div></header><div className="sharing-subview-body">{children}</div></section>;
}
function PublicationHistory({ api, id }: {
    api: typeof Api;
    id: string;
}) {
    const [page, setPage] = useState(1), [open, setOpen] = useState(false), [error, setError] = useState(''), [data, setData] = useState<{
        total: number;
        history: {
            version: number;
            name: string;
            prompt: string;
            legacyPrompt: boolean;
            updatedAt: string;
            budget: number;
            perRun: number;
        }[];
    }>();
    useEffect(() => { if (!open)
        return; let active = true; void api<typeof data>(`/api/sharing/manage/${id}/config?page=${page}`).then(v => { if (active)
        setData(v); }).catch(e => { if (active)
        setError(failure(e)); }); return () => { active = false; }; }, [api, id, page, open]);
    return <details onToggle={e => setOpen(e.currentTarget.open)}><summary>历史配置（保留最近 20 版）</summary>{data?.history.map(v => <details key={v.version}><summary>v{v.version} · {v.name} · {new Date(v.updatedAt).toLocaleString()}</summary><p style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{v.legacyPrompt ? '旧版未独立保存用户回答要求' : v.prompt || '未填写额外回答要求'}</p></details>)}{data && !data.total ? <p>暂无历史版本</p> : null}<button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)}>上一页</button><span> {page} </span><button type="button" disabled={!data || page * 5 >= data.total} onClick={() => setPage(page + 1)}>下一页</button>{error ? <p role="alert">{error}</p> : null}</details>;
}

export function PublicSharingPage({slug}:{slug:string}) {
    return <VisitorConversation key={slug} slug={slug}/>;
}

function VisitorConversation({slug}:{slug:string}) {
    const [meta, setMeta] = useState<{
        name: string;
        authorName?: string;
        description: string;
        service?: Pick<AvatarServiceConfig, 'mode' | 'welcome' | 'starterQuestions'>;
        attachments: boolean;
        version: number;
        visitorPercent: number;
        requireLogin: boolean;
        paymentEnabled: boolean;
    }>();
    const storageKey = 'one-guest:' + slug;
    const [token, setToken] = useState(() => {
        try { return sessionStorage.getItem(storageKey) || ''; } catch { return ''; }
    });
    const [items, setItems] = useState<VisitorRun[]>([]);
    const [page, setPage] = useState(1), [total,setTotal] = useState(0);
    const [limit,setLimit] = useState(100), [reachedLimit,setReachedLimit] = useState(false);
    const [verified,setVerified] = useState(false), [refreshKey,refreshBenefits] = useReducer(n=>n+1,0);
    const [text,setText] = useState(''), [error,setError] = useState('');
    const [busy,setBusy] = useState(false), [uploading,setUploading] = useState(false);
    const [files,setFiles] = useState<VisitorFile[]>([]), [fileHint,setFileHint] = useState('');
    const [saving,setSaving] = useState(false), [saved,setSaved] = useState(false);
    const [retry, setRetry] = useState<{
        operationId: string;
        content: string;
        attachmentIds: string[];
        confirmedPriceVersion?: number;
        confirmedPayment?: boolean;
    }>();
    const [restart,setRestart] = useState(false), [needsRestart,setNeedsRestart] = useState(false);
    const [carryText,setCarryText] = useState(false);
    const live = useRef(true), tokenRef = useRef(token), generation = useRef(0);
    const [visit,setVisit] = useState(0);
    const [refreshed,setRefreshed] = useState(false), [capacityFull,setCapacityFull] = useState(false);
    const accountNotice = useRef<HTMLDivElement>(null);
    const current = () => live.current && visit === generation.current;
    const base = '/api/sharing/' + encodeURIComponent(slug);
    const running = items.some(r => r.status === 'running');
    const full = (reachedLimit || total>=limit) && !retry && !needsRestart;
    const locked = busy || uploading || saving || !!retry;
    const readyIds = readyVisitorIds(files);

    function endVisit() {
        // Invalidate every outstanding call, including a /sessions POST with no token yet.
        setVisit(++generation.current);
        setRefreshed(false); setCapacityFull(false);
        setVerified(false); setBusy(false); setUploading(false); setSaving(false); setSaved(false);
        setTotal(0); setPage(1); setFileHint(''); setError(''); setReachedLimit(false);
        setNeedsRestart(false); setRestart(false); setCarryText(false);
        try { sessionStorage.removeItem(storageKey); } catch { /* tab storage is optional */ }
    }
    async function request<T>(path:string, options:RequestInit={}, auth=token):Promise<T> {
        if (!current() || (auth && auth!==tokenRef.current)) throw new Error('会话已切换');
        const headers = new Headers(options.headers);
        if (auth) headers.set('Authorization','Bearer '+auth);
        if (!headers.has('Content-Type')) headers.set('Content-Type','application/json');
        const r = await fetch(base+path, {
            cache:'no-store', signal:AbortSignal.timeout(path.includes('/chunks?') ? 120000 : 30000),
            ...options, headers, credentials:'same-origin'
        });
        const d = await r.json();
        if (!current()) throw new Error('会话已切换');
        if(auth&&auth!==tokenRef.current)throw new Error('会话已切换，旧请求不会带入当前会话。');
        if (!r.ok) {
            if (auth && d.code==='VISITOR_LOGIN_REQUIRED') {
                endVisit();
                tokenRef.current=''; setToken(''); setItems([]); setText(''); setFiles([]); setRetry(undefined);
                setError('登录身份已变化。请先核对访客账号，再开始聊天。');
            } else if (auth && (d.code==='PUBLICATION_UPDATED'||r.status===401)) {
                setItems([]); setFiles([]); setRetry(undefined); setNeedsRestart(true);
                setError(d.error || '会话已失效，请开启新会话。');
            }
            throw Object.assign(new Error(d.error || '暂时无法访问'),{status:r.status,code:d.code});
        }
        return d;
    }
    function showPage(d:VisitorPage) {
        setItems(d.items);
        setTotal(d.total);
        setLimit(d.questionLimit ?? 100);
        setVerified(true);
    }
    async function load() {
        const d = await request<VisitorPage>('/session?page='+page);
        if(current()) showPage(d);
    }
    useEffect(() => {
        live.current = true;
        let cancelled = false;
        void request<typeof meta>('',{},'').then(d=>{ if(!cancelled && current()) setMeta(d); })
            .catch(e=>{ if(!cancelled && current()) setError(failure(e)); });
        return () => { cancelled = true; live.current = false; };
    },[slug,visit]);
    useEffect(() => {
        if (!token || busy || needsRestart) return;
        let cancelled = false;
        let timer:ReturnType<typeof setTimeout>;
        async function poll() {
            try {
                const d = await request<VisitorPage>('/session?page='+page);
                if (cancelled || !current()) return;
                showPage(d);
                if (d.items.some(r=>r.status==='running')) timer = setTimeout(poll,2500);
            } catch(e) { if (!cancelled && current()) setError(failure(e)); }
        }
        void poll();
        return () => { cancelled=true; clearTimeout(timer); };
    },[token,page,busy,needsRestart]);

    async function start() {
        if (locked || running || capacityFull) return false;
        setBusy(true); setError('');
        try {
            const fresh = await request<typeof meta>('',{},'');
            const d = await request<{token:string}>('/sessions',{method:'POST'},'');
            if(!current()) return false;
            if(!d.token) throw Error('还没拿到新会话，请稍后再试。');
            setMeta(fresh); setRefreshed(false);
            tokenRef.current = d.token;
            setToken(d.token);
            try { sessionStorage.setItem(storageKey,d.token); } catch { /* tab storage is optional */ }
            setItems([]); setPage(1); setTotal(0); setReachedLimit(false); setVerified(true);
            if(!carryText) setText('');
            setFiles([]); setFileHint(''); setSaved(false); setCarryText(false);
            setRetry(undefined); setNeedsRestart(false); setRestart(false);
            return true;
        } catch(e) {
            if(current()) {
                if(e && typeof e==='object' && 'code' in e && e.code==='PUBLICATION_SESSIONS_FULL') setCapacityFull(true);
                else setError(failure(e));
                setRestart(false); setCarryText(false);
            }
            return false;
        } finally { if(current()) setBusy(false); }
    }
    async function chooseStarter(question:string) {
        if (!token && !(await start())) return;
        if (!current()) return;
        setText(question);
        requestAnimationFrame(()=>{ if(current()) document.getElementById('avatar-question')?.focus(); });
    }
    async function send(e:FormEvent) {
        e.preventDefault();
        if (!verified || !meta || busy || uploading || saving || full || needsRestart || running || !readyIds || (!text.trim()&&!retry)) return;
        setBusy(true); setError(''); setRefreshed(false);
        const payload = retry || {
            operationId:crypto.randomUUID(),content:text.trim(),attachmentIds:readyIds,
            confirmedPriceVersion:meta.version,confirmedPayment:true
        };
        setRetry(payload);
        try {
            const {run} = await request<{run:VisitorRun}>('/questions',{method:'POST',body:JSON.stringify(payload)});
            if (!current()) return;
            if (run?.operationId!==payload.operationId) throw Error('没有收到这次提交的确认。');
            setRetry(undefined); setText(''); setFiles([]); setFileHint(''); setPage(1);
            // Render the receipt even if the following history read is interrupted.
            setItems(rows=>[run,...(page===1?rows:[]).filter(x=>x.id!==run.id)].slice(0,10));
        } catch(e) {
            if(!current()) return;
            if (e && typeof e==='object' && 'status' in e && [400,401,402,403,404,410,413,422,429].includes(Number(e.status))) setRetry(undefined);
            if (e && typeof e==='object' && 'code' in e && e.code==='VISITOR_SESSION_FULL') setReachedLimit(true);
            else setError(failure(e));
        } finally { if(current()) setBusy(false); }
    }

    function updateFile(row:VisitorFile) {
        if(current()) setFiles(list=>list.map(item=>item.key===row.key ? row : item));
    }
    async function upload(rows:VisitorFile[], replace?:string) {
        if (!rows.length || !verified || locked || running || full || needsRestart) return;
        if (!replace && rows.length+files.length>5) {
            setFileHint('这次没有添加文件。每条消息最多 5 个附件，请减少数量后再选。');
            return;
        }
        setUploading(true); setFileHint('');
        setFiles(list=>replace ? list.map(item=>item.key===replace ? rows[0] : item) : [...list,...rows]);
        try {
            for (const row of rows) {
                if (!current()) return;
                if (row.action==='replace') continue;
                updateFile({...row,state:row.action==='check'?'processing':'uploading'});
                updateFile(await transferVisitorFile(row,request));
            }
        } finally { if(current()) setUploading(false); }
    }
    useEffect(() => {
        const pending = files.filter(f=>f.state==='processing');
        if (!pending.length || uploading || needsRestart) return;
        let cancelled = false;
        const timer = setTimeout(()=>void Promise.all(pending.map(f=>checkVisitorFile(f,request))).then(results=>{
            if (!cancelled && current()) setFiles(list=>list.map(f=>results.find(r=>r.key===f.key) || f));
        }),2000);
        return () => { cancelled = true; clearTimeout(timer); };
    },[files,uploading,token,needsRestart]);

    useEffect(()=>{
        if (!refreshed) return;
        const frame = requestAnimationFrame(()=>accountNotice.current?.scrollIntoView({block:'nearest'}));
        return ()=>cancelAnimationFrame(frame);
    },[refreshKey,refreshed]);
    function returnToMessage() {
        setRefreshed(false);
        requestAnimationFrame(()=>{
            if(!current()) return;
            const target = document.getElementById('avatar-question');
            target?.focus({preventScroll:true});
            target?.scrollIntoView({block:'center'});
        });
    }

    async function saveConversation() {
        if (locked || running || !full) return;
        setSaving(true); setError(''); setSaved(false);
        try {
            const content = await visitorTranscript(request,meta?.name || '分身',text,files);
            if (!current()) return;
            const url = URL.createObjectURL(new Blob(['\ufeff',content],{type:'text/plain;charset=utf-8'}));
            const link = document.createElement('a');
            link.href=url;
            link.download='ONE-对话记录-'+new Date().toISOString().slice(0,10)+'.txt';
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(()=>URL.revokeObjectURL(url),30000);
            setSaved(true);
        } catch(e) { if(current()) setError(failure(e)); }
        finally { if(current()) setSaving(false); }
    }

    return <main className="public-sharing-page"><AvatarPublicIdentity name={meta?.name || '正在打开…'} description={meta?.description || ''} authorName={meta?.authorName} mode={meta?.service?.mode}/>
    <p className="sharing-privacy">你正在与 AI 分身交流。问题与附件不会自动发给作者；只有你确认发送的联系表单会交给作者。{meta?.visitorPercent ? `实际使用按 ONE 基础费用的 ${meta.visitorPercent}% 从你的电力扣除；指定赠送额度优先由作者承担。` : '实际使用费用由作者承担。'}</p>
    <VisitorAccountPanel required={!!meta?.requireLogin} onRefreshed={()=>{
        if(current()) { refreshBenefits(); setRefreshed(true); }
    }} onChanged={() => {
        endVisit();
        setToken(''); tokenRef.current = ''; setItems([]); setText(''); setFiles([]); setRetry(undefined);
    }}/>
    {refreshed && <div ref={accountNotice} className="visitor-refreshed">
        <span role="status">账号额度已刷新。{token && verified && !full && !needsRestart && (text.trim() || files.length) ? '未发送的内容还在。' : ''}</span>
        {token && verified && !full && !needsRestart && !retry && <button type="button" onClick={returnToMessage}>
          {text.trim()||files.length?'回到草稿':'回到对话'}
        </button>}
    </div>}
    {meta ? <AvatarGuestService key={`${slug}:${token}:${meta.version}`} request={request} token={token} version={meta.version} authorName={meta.authorName} refreshKey={visit+'|'+refreshKey+'|'+items.filter(r=>r.status!=='running').map(r=>`${r.id}:${r.chargedMicros??0}`).join('|')} onRedeemed={() => void load().catch(e => { if(current()) setError(failure(e)); })}/> : null}
    {!items.length && meta && !needsRestart && !capacityFull && (!token || verified) ? <section className="avatar-welcome"><p>{meta.service?.welcome || '你好，可以先说说你现在想解决的一件事。'}</p>{meta.service?.starterQuestions?.length ? <div className="avatar-starter-questions" aria-label="从这些问题开始">{meta.service.starterQuestions.map((q, i) => <button type="button" key={i} disabled={locked || running || !!text} onClick={() => void chooseStarter(q)}>{q}<span aria-hidden="true">↗</span></button>)}</div> : null}</section> : null}
    {capacityFull && !full ? <p className="visitor-capacity" role="status">这个分身已用完会话名额。请联系发布者获取新的分身链接。{token && !needsRestart?'当前记录仍可查看。':''}</p> : null}
    {!token ? !capacityFull && <button className="primary" disabled={!meta || busy} onClick={() => void start()}>{busy ? '正在连接…' : '开始聊聊'}</button> : <>
      {full && items.length>1 ? <a className="visitor-full-link" href="#visitor-full">本段会话已达到 {limit} 条提问上限，查看保存方式 ↓</a> : null}
      <div className="public-answers" aria-live="polite">{items.slice().reverse().map(r => <article key={r.id}><p className="public-question">{r.content}</p>{r.status === 'running' ? <p className="avatar-run-progress" role="status"><span aria-hidden="true"/>{avatarRunProgress(r.stage)}</p> : null}<div className="markdown-body"><MessageMarkdown allowImages={false}>{r.response || r.error || (r.status === 'running' ? '' : '这次还没做完，可以补充要求后继续。')}</MessageMarkdown></div>{r.artifacts?.length ? <AvatarArtifacts artifacts={r.artifacts} runId={r.id} base={base} token={token}/> : null}{r.status !== 'running' ? <small>{r.chargedMicros ? `本次消耗 ${power(r.chargedMicros)} 电力` : '本次没有从你的钱包扣除已结算费用'}</small> : null}{r.warning ? <p role="status">{r.warning}</p> : null}{r.finishReason === "length" ? <p>回答还没展开完，可以发送“继续”接着聊。</p> : null}</article>)}</div>
      {total > 10 && !running ? <Pagination page={page} total={total} onChange={setPage}/> : null}
      {full ? <section className="visitor-full" id="visitor-full" aria-labelledby="visitor-full-title">
        <h2 id="visitor-full-title" role="status">本段会话已达到 {limit} 条提问上限</h2>
        <p>{capacityFull?'分身会话名额已用完。请联系发布者获取新的分身链接。':'可以继续查看记录。想再提问，请先保存需要的内容，再开启新会话。'}</p>
        <p>文字记录包含所有问答{text.trim()?'和未发送的草稿':''}。成果文件请在对应回答下单独保存。</p>
        {text.trim() || files.length ? <div className="visitor-draft">
            <strong>这条消息还没发送</strong>
            {text.trim() ? <p>{text}</p> : null}
            {files.length ? <p>新会话里请重新添加 {files.map(f=>f.file.name).join('、')}。</p> : null}
        </div> : null}
        <div className="visitor-session-actions">
            <button type="button" className="primary" disabled={locked || running} onClick={()=>void saveConversation()}>{saving?'正在整理记录…':'保存文字记录'}</button>
            {!capacityFull && <button type="button" disabled={locked || running} onClick={()=>setRestart(true)}>开启新会话</button>}
        </div>
        {running ? <p role="status">最后一问还在处理中。回答结束后就可以保存记录和开启新会话。</p> : null}
        {saved ? <p role="status">已发起下载，请在浏览器下载列表中确认已保存。</p> : null}
      </section> : !needsRestart && <form className="public-composer" onSubmit={send}>
        <label className="avatar-composer-label" htmlFor="avatar-question">
          {running ? '可以先想想下一问，当前问题还在处理' : '说说你想解决的事'}
          {verified && limit-total<=5 && limit>total ? <span className="visitor-remaining">本段会话还可提问 {limit-total} 次</span> : null}
        </label>
        <textarea id="avatar-question" aria-label="问题" rows={3} maxLength={6000} value={text} onChange={e=>setText(e.target.value)} disabled={!!retry || !verified} placeholder={verified?'从你的实际情况说起…':error?'请在下方重新核对会话':'正在核对会话…'}/>
        {files.length>0 && <div className="visitor-file-list" aria-label="本次附件">
          {files.map(row=>{
            const {key,file,state,reason,action} = row;
            const disabled = locked || running;
            return <div className="sharing-file visitor-file" key={key} data-state={state}>
              <div>
                <strong>{file.name}</strong>
                <span>{state==='ready'?'已就绪':state==='failed'?reason:state==='waiting'?'等待上传…':state==='uploading'?'正在上传…':'正在读取…'}</span>
              </div>
              {state==='failed' && (action==='replace' ?
                <label className="visitor-choose" aria-disabled={disabled}>
                  重新选择<input type="file" aria-label={'重新选择 '+file.name} accept={visitorAccept} disabled={disabled} onChange={e=>{
                      const replacement = e.currentTarget.files?.[0];
                      if(replacement) void upload([visitorFile(replacement)],key);
                      e.currentTarget.value='';
                  }}/>
                </label> :
                <button type="button" disabled={disabled} aria-label={(action==='check'?'重新检查 ':'重试 ')+file.name} onClick={()=>void upload([row],key)}>
                  {action==='check'?'重新检查':'重试'}
                </button>
              )}
              <button type="button" disabled={locked} aria-label={'移除 '+file.name} onClick={()=>{
                setFiles(list=>list.filter(item=>item.key!==key)); setFileHint('');
              }}>移除</button>
            </div>;
          })}
          <p className="visitor-file-summary" role="status">
            {files.filter(f=>f.state==='ready').length} / {files.length} 个附件已就绪
            {files.some(f=>f.state==='failed') ? '。请先处理或移除未完成的附件，再发送。' : ''}
          </p>
        </div>}
        {fileHint ? <p className="visitor-file-summary" role="alert">{fileHint}</p> : null}
        <footer>
          {meta?.attachments ? <label className="sharing-upload visitor-choose" aria-disabled={locked || running || !verified || files.length>=5}>
            添加附件<input type="file" multiple accept={visitorAccept} disabled={locked || running || !verified || files.length>=5} onChange={e=>{
              void upload(Array.from(e.currentTarget.files || [],visitorFile));
              e.currentTarget.value='';
            }}/>
          </label> : null}
          <button className="primary" disabled={busy || uploading || running || !meta || !verified || !readyIds || (!text.trim() && !retry)}>
            {busy?'正在提交…':retry?'找回这次提交':'发送'}
          </button>
        </footer>
        {retry && !busy ? <p className="hint" role="status">提交结果尚未确认，先找回这次请求，不会再做一份。</p> : null}
        {meta?.attachments ? <small>最多 5 个附件，单文件 200 MB，图片 20 MB。仅本会话可用。</small> : null}
      </form>}</>}
    {error ? <div className="avatar-public-error" role="alert">
        <p>{error}</p>
        {token ? <div>
            {!needsRestart ? <button type="button" disabled={busy || uploading || saving} onClick={()=>void load().then(()=>{ if(current()) setError(''); }).catch(e=>{ if(current()) setError(failure(e)); })}>查看最新进展</button> : null}
            {!full && !capacityFull && <button type="button" disabled={locked || running} onClick={()=>setRestart(true)}>开启新会话</button>}
        </div> : null}
    </div> : null}
    {restart ? <SettingsDialog title="开启一段新会话？" className="visitor-restart" onClose={()=>{ if (!busy) { setRestart(false); setCarryText(false); } }}>
        <p>开启后，当前记录将从本页移开。请先保存需要的对话和成果文件。</p>
        {files.length>0 ? <p>已选的 {files.length} 个附件不会带入新会话，请重新添加。</p> : null}
        {text.trim() && !needsRestart ? <label>
          <input type="checkbox" checked={carryText} disabled={busy} onChange={e=>setCarryText(e.target.checked)}/>
          把未发送的文字带到新会话，先不发出
        </label> : null}
        <footer className="avatar-dialog-actions">
          <button type="button" data-dialog-focus disabled={busy} onClick={()=>{setRestart(false);setCarryText(false);}}>留在这里</button>
          <button type="button" className="primary" disabled={busy} onClick={()=>void start()}>{busy?'正在开启…':'开启新会话'}</button>
        </footer>
    </SettingsDialog> : null}
  </main>;
}
