import test from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import {ApiError,type api} from './oneApi';
import {MethodsButton,PersonalMethods} from './PersonalMethods';
import {changeMethod,checkMethodChange,matchingMethods,methodCandidates,methodDraft,methodIntent,methodWrite,resultSuggestion,type MethodRequest} from './personalMethodActions';
import type {MethodCandidate,PersonalMethod} from '../server/personalMethodTypes';

const stamp='2026-12-18T08:00:00.000Z';
const candidate:MethodCandidate={taskId:'task-a',messageId:'response-1',version:'version-a',kind:'parkProposal',name:'园区合作提案'};
const method:PersonalMethod={id:'saved-id',revision:1,kind:'parkProposal',version:candidate.version,name:candidate.name,instructions:'先写项目目标和双方分工，再对比三种合作方式。核对分项金额。',createdAt:stamp,updatedAt:stamp};
const save:MethodRequest={type:'save',candidate};
const noCall=()=>assert.fail('the selector must not start a task');
function service(reply:(path:string,init:RequestInit)=>unknown){
 const calls:{path:string;method:string;body?:unknown}[]=[];
 const call=(async(path:string,init:RequestInit={})=>{
  calls.push({path,method:init.method??'GET',body:init.body?JSON.parse(String(init.body)):undefined});
  return reply(path,init);
 }) as typeof api;
 return {calls,call};
}

test('only a deliberate request opens the method or preference path',()=>{
 assert.deepEqual(methodIntent('用上次园区提案的做法'),{action:'pick',query:'园区提案',request:''});
 assert.deepEqual(methodIntent('使用我保存的「园区提案」做法，给乙方改成两档。'),{action:'pick',query:'园区提案',request:'给乙方改成两档。'});
 assert.deepEqual(methodIntent('请沿用上一次园区提案的做法\n不要沿用旧报价。'),{action:'pick',query:'园区提案',request:'不要沿用旧报价。'});
 assert.deepEqual(methodIntent('记下这个做法'),{action:'save'});
 assert.deepEqual(methodIntent('以后都这样！'),{action:'remember'});
 for(const text of ['以后都这样吗？','能不能介绍一下保存做法？','这次好了，以后不要都这样','文档中提到「以后都这样」','这个很好','发布到其他平台','先不要用上次园区提案的做法','请把“保存这套做法”变成网页按钮'])assert.equal(methodIntent(text),undefined);
});

test('hidden and absent catalogs do not expose method controls or issue requests on render',()=>{
 const button=createElement(MethodsButton);
 assert.equal(renderToStaticMarkup(button),'');
 const props={api:noCall as typeof api,draft:'草稿',tasks:[],onDraft:noCall,children:button};
 assert.equal(renderToStaticMarkup(createElement(PersonalMethods,{...props,enabled:false})),'');
 const html=renderToStaticMarkup(createElement(PersonalMethods,{...props,enabled:true}));
 assert.match(html,/我的做法/);assert.doesNotMatch(html,/保存做法|已存到|同类偏好|以后都这样/);
});

test('same-name results remain separately selectable, even across multiple revisions',()=>{
 const later={...method,id:'m2',version:'v2'};
 const deleted={...method,id:'removed',deletedAt:stamp};
 const list=[deleted,later,method];
 assert.deepEqual(matchingMethods(list,'园区提案',true).map(m=>m.id),['m2','saved-id']);
 assert.deepEqual(matchingMethods(list,'经营诊断'),[]);
 assert.deepEqual(matchingMethods([method,{...later,name:'详版'}],'园区提案',true),[method]);
 assert.deepEqual(matchingMethods([method,{...later,name:'详版'}],'详版'),[{...later,name:'详版'}]);
});

test('using a saved method transfers steps and current request as text only',()=>{
 const old={...method,name:'甲方专用，预算900万元',taskId:'old-task',attachments:['secret-file'],legacyGrant:'old-grant'};
 const result=methodDraft(old,'给乙方做两档，用我新传的报价。');
 assert.match(result,/先写项目目标.*三种合作方式/);
 assert.match(result,/本次要求优先/);
 assert.match(result,/本次要求\n给乙方做两档，用我新传的报价。$/);
 assert.doesNotMatch(result,/甲方|900万元|saved-id|old-task|secret-file|old-grant|version-a/);
});

test('a save transmits only the selected identity, with no arbitrary name, content or credential',()=>{
 const selected={...candidate,method,part:true,extra:'never submit'};
 assert.deepEqual(methodWrite({type:'save',candidate:selected}),{path:'/api/personal-methods',method:'POST',body:{taskId:'task-a',messageId:'response-1',version:'version-a'}});
 assert.deepEqual(methodWrite({type:'delete',item:method}).body,{action:'delete',revision:1});
 assert.deepEqual(methodWrite({type:'restore',item:{...method,revision:2}}).body,{action:'restore',revision:2});
 assert.deepEqual(methodWrite({type:'preference',kind:'proposal',revision:2,styles:[]}),{path:'/api/personal-methods/preferences',method:'POST',body:{kind:'proposal',preferenceRevision:2,styles:[]}});
});

test('lost save response reads that task and version once without resending',async()=>{
 let checks=0;
 const {calls,call}=service((_path,init)=>{
  if(init.method==='POST')throw new TypeError('disconnected');
  return {candidates:[{...candidate,method}]};
 });
 assert.deepEqual(await changeMethod(call,save,()=>checks++),{method});
 assert.equal(checks,1);
 assert.deepEqual(calls.map(c=>[c.method,c.path]),[['POST','/api/personal-methods'],['GET','/api/personal-methods/candidates?taskId=task-a']]);
});

test('wrong task, another version, and another answer cannot resolve uncertain writes',async()=>{
 for(const bad of [{...candidate,taskId:'other'}, {...candidate,method:{...method,version:'other'}}]){
  const {call}=service(()=>({candidates:[bad]}));
  await assert.rejects(methodCandidates(call,candidate.taskId),/这一版成果/);
 }
 const {call,calls}=service(()=>({candidates:[{...candidate,messageId:'new-reply',method}]}));
 assert.equal(await checkMethodChange(call,save),undefined);
 assert.equal(calls[0].method,'GET');
});

test('stale edit or restore conflicts stay explicit and never trigger automatic writes',async()=>{
 const {call,calls}=service(()=>{throw new ApiError('请重新核对',undefined,409);});
 await assert.rejects(changeMethod(call,{type:'restore',item:{...method,deletedAt:stamp}},noCall),/重新核对/);
 assert.deepEqual(calls.map(c=>c.method),['PATCH']);
 const edit:MethodRequest={type:'edit',item:method,name:'园区',instructions:'检查明细'};
 for(const change of [{revision:1},{revision:3},{name:'另一版'},{instructions:'不匹配'},{deletedAt:stamp}]){
  const {call}=service(()=>({methods:[{...method,revision:2,name:'园区',instructions:'检查明细',...change}],preferences:[]}));
  assert.equal(await checkMethodChange(call,edit),undefined);
 }
});

test('revocation reads back only the intended category and revision',async()=>{
 const preference={kind:'parkProposal' as const,revision:6,styles:[],updatedAt:stamp};
 const {call,calls}=service((_path,init)=>{
  if(init.method==='POST')throw new ApiError('pending',undefined,503);
  return {methods:[],preferences:[{...preference,kind:'proposal'},preference]};
 });
 const result=await changeMethod(call,{type:'preference',kind:'parkProposal',revision:5,styles:[]},()=>{});
 assert.deepEqual(result,{preference});
 assert.deepEqual(calls.map(c=>c.method),['POST','GET']);
});

test('only verified complete material can support one optional next-step draft',()=>{
 const file={id:'f',originalName:'财务明细.xlsx',kind:'spreadsheet' as const,status:'ready' as const,officeArtifact:'file' as const};
 const offer={...candidate,kind:'quotation' as const};
 assert.match(resultSuggestion(offer,[file,file])!.text,/不修改文件/);
 assert.equal(resultSuggestion({...offer,part:true},[file]),undefined);
 assert.equal(resultSuggestion(offer,[{...file,parseError:'failed'}]),undefined);
 assert.equal(resultSuggestion(offer,[{...file,status:'parsing'}]),undefined);
 assert.equal(resultSuggestion(offer,[{...file,officeArtifact:undefined}]),undefined);
 assert.equal(resultSuggestion(candidate,[file]),undefined);
 assert.match(resultSuggestion(candidate,[{id:'p',originalName:'方案',mimeType:'text/html',visualDocument:true,status:'ready'}])!.label,/追问/);
});
