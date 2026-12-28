import {METHOD_KINDS,type MethodCandidate,type MethodKind,type MethodPreference,type MethodStyle,type PersonalMethod,type PersonalMethodLibrary} from '../server/personalMethodTypes';
import {ApiError,type api} from './oneApi';
import type {MessageAttachment} from './preview/dispatchPreviewState';

/** Only explicit, stand-alone requests are UI commands. A quote, a question
 * or a negated preference must still reach the normal conversational route. */
export type MethodIntent = {action:'pick';query:string;request:string}|{action:'remember'|'save'};
export function methodIntent(text:string):MethodIntent|undefined{
 const clean=text.trim().replace(/[。！!~～]+$/u,'').trim();
 if(/^(?:请|帮我)?(?:以后|今后|往后)(?:都|就|也)?(?:这样|这么做|照这样做|按这个来|按这套做法来|按这个做法来)(?:吧|做)?$/u.test(clean))return {action:'remember'};
 if(/^(?:请|帮我)?(?:保存|记下|存下)(?:这次|这套|这个|上次)(?:的)?做法$/u.test(clean))return {action:'save'};
 const match=text.trim().match(/^(?:请|帮我)?(?:用|使用|沿用|套用)(?:我(?:保存的|存下的|的)?|上次|上一次|之前|保存的|已存的)([^。！？?!，,：:\n]{0,56}?)的?做法(?:[，,：:\n]\s*(.+)|[。！!~～]*)?$/su);
 if(!match)return;
 const query=match[1].replace(/^[的「『“]+|[」』”]$/gu,'').trim();
 return {action:'pick',query,request:match[2]?.trim()??''};
}

const key=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[\s「」“”]/gu,'').replaceAll('园区合作提案','园区提案');
export function matchingMethods(items:PersonalMethod[],query:string,exactFirst=false){
 const q=key(query);
 const active=items.filter(item=>!item.deletedAt);
 if(!q)return active;
 const exact=active.filter(item=>key(item.name)===q);
 if(exactFirst&&exact.length)return exact;
 return active.filter(item=>[item.name,METHOD_KINDS[item.kind]].some(value=>key(value).includes(q)));
}

/** Never transfer record metadata, source accounts, material or prior targets.
 * The returned text is an editable draft, not a submission or a tool choice. */
export function methodDraft(method:Pick<PersonalMethod,'instructions'|'kind'>,request:string){
 return [
   `请参考下面的${METHOD_KINDS[method.kind]}做法。本次要求优先，资料不足时先告诉我还缺什么。`,
   method.instructions.trim(),
   '只使用本次提供或明确指定的资料，不沿用之前的文件、客户信息或操作授权。',
   '本次要求\n'+request.trim(),
 ].join('\n\n');
}

export type MethodTarget={
 draft:string;taskId?:string;projectChat?:boolean;onDraft:(text:string,expected:string)=>void|string;
};
export type MethodRequest =
 | {type:'save';candidate:MethodCandidate}
 | {type:'edit';item:PersonalMethod;name:string;instructions:string}
 | {type:'delete'|'restore';item:PersonalMethod}
 | {type:'preference';kind:MethodKind;revision:number;styles:MethodStyle[]};
export type MethodReceipt={method:PersonalMethod;created?:boolean}|{preference:MethodPreference};
const base='/api/personal-methods';
export function methodWrite(request:MethodRequest){
 if(request.type==='save'){
  const {taskId,messageId,version}=request.candidate;
  return {path:base,method:'POST',body:{taskId,messageId,version}};
 }
 if(request.type==='preference'){
  return {path:base+'/preferences',method:'POST',body:{kind:request.kind,preferenceRevision:request.revision,styles:request.styles}};
 }
 return {
  path:base+'/'+encodeURIComponent(request.item.id),method:'PATCH',
  body:request.type==='edit'?{revision:request.item.revision,name:request.name.trim(),instructions:request.instructions.trim()}:{revision:request.item.revision,action:request.type},
 };
}

export async function methodCandidates(call:typeof api,taskId:string){
 const {candidates}=await call<{candidates:MethodCandidate[]}>(base+'/candidates?taskId='+encodeURIComponent(taskId),{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!Array.isArray(candidates)||candidates.some(c=>!c||c.taskId!==taskId||!c.messageId||!c.version||c.method&&c.method.version!==c.version))
  throw new Error('还没核对到这一版成果，请重新查看原任务。');
 return candidates;
}
export async function readLibrary(call:typeof api){
 const library=await call<PersonalMethodLibrary>(base,{cache:'no-store',signal:AbortSignal.timeout(12000)});
 if(!Array.isArray(library?.methods)||!Array.isArray(library.preferences))throw new Error('暂时没读到我的做法，请重新查看。');
 return library;
}
function matches(request:MethodRequest,response:MethodReceipt){
 if(request.type==='preference'){
  if(!('preference' in response))return false;
  const p=response.preference;
  return p.kind===request.kind&&p.revision===request.revision+1&&p.styles.length===request.styles.length&&request.styles.every(v=>p.styles.includes(v));
 }
 if(!('method' in response))return false;
 const m=response.method;
 if(request.type==='save')return m.version===request.candidate.version;
 if(m.id!==request.item.id||m.version!==request.item.version||m.revision!==request.item.revision+1)return false;
 if(request.type==='edit')return !m.deletedAt&&request.name.trim()===m.name&&request.instructions.trim().replace(/\r\n?/g,'\n')===m.instructions;
 return request.type==='delete'?!!m.deletedAt:!m.deletedAt;
}

export async function checkMethodChange(call:typeof api,request:MethodRequest):Promise<MethodReceipt|undefined>{
 if(request.type==='save'){
  const {taskId,messageId,version}=request.candidate;
  const method=(await methodCandidates(call,taskId)).find(c=>c.messageId===messageId&&c.version===version)?.method;
  return method&&matches(request,{method})?{method}:undefined;
 }
 const {methods,preferences}=await readLibrary(call);
 if(request.type==='preference'){
  const preference=preferences.find(p=>p.kind===request.kind);
  return preference&&matches(request,{preference})?{preference}:undefined;
 }
 const method=methods.find(m=>m.id===request.item.id);
 return method&&matches(request,{method})?{method}:undefined;
}

/** A lost write response may mean the server saved successfully. Read back
 * by the original version or exact revision. Never post a second time. */
export async function changeMethod(call:typeof api,request:MethodRequest,checking:()=>void) {
 const {path,body,method}=methodWrite(request);
 try{
  const result=await call<MethodReceipt>(path,{method,body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
  if(result&&matches(request,result))return result;
 }catch(e){
  if(e instanceof ApiError&&e.status&&e.status>=400&&e.status<500&&e.status!==408)throw e;
 }
 checking();
 try{return await checkMethodChange(call,request);}catch{return undefined;}
}

/** Suggest a single follow-up only when this very delivery includes the
 * relevant ready material. No inference from conversation text or names. */
export function resultSuggestion(candidate:MethodCandidate,files:MessageAttachment[]=[]){
 if(candidate.part)return;
 const ready=files.filter(file=>file.status==='ready'&&!file.parseError&&!file.welcomeGuide);
 if(['spreadsheet','quotation','diagnosis'].includes(candidate.kind)&&ready.some(file=>file.officeArtifact&&file.kind==='spreadsheet')){
  return {label:'核对合计与明细',text:'请核对刚交付的表格，标出合计与明细不一致的行，列明依据。无法读到原表时先告诉我，不修改文件。'};
 }
 if(['slides','proposal','parkProposal'].includes(candidate.kind)&&ready.some(file=>file.officeArtifact==='slides'||file.officeArtifact==='file'&&file.kind==='presentation')){
  return {label:'准备三分钟讲稿',text:'请根据刚交付的演示稿准备一份三分钟口头说明，突出听众需要决定的事。没读到原稿时先告诉我，不修改文件。'};
 }
 if(['proposal','parkProposal'].includes(candidate.kind)&&ready.some(file=>file.visualDocument&&file.mimeType==='text/html')){
  return {label:'准备三个追问',text:'请根据刚交付的网页提案，列出对方最可能追问的三个问题，逐条标明哪些已有依据、哪些还需要我确认。没读到原稿时先告诉我，不修改文件。'};
 }
}
