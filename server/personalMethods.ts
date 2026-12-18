import {randomUUID} from 'node:crypto';
import type {Database,User} from './types.js';
import {activeMember,type EnterpriseScope as Owner} from './enterprisePolicy.js';
import {deliveryEvidence} from './personalMethodEvidence.js';
import {requestedMethodKind} from './personalMethodBlueprint.js';
import {
  METHOD_KINDS,METHOD_STYLES,type MethodKind,type MethodStyle,type MethodPreference,
  type PersonalMethod,type MethodCandidate,type PersonalMethodLibrary,
} from './personalMethodTypes.js';

// Users are persisted as JSON records by both stores. Every entry is scoped
// independently; publicUser explicitly strips the entire private collection.
export type StoredMethodLibrary = {
  methods:(PersonalMethod&Owner)[];
  preferences:(MethodPreference&Owner)[];
};
const own=(s:Owner,item:Owner)=>s.userId===item.userId&&s.workspaceId===item.workspaceId;
export class PersonalMethodError extends Error{
  constructor(message:string,readonly status=400){super(message);}
}
function account(db:Database,s:Owner):User{
  const user=db.users.find(u=>u.id===s.userId&&u.enabled);
  if(!user||!s.workspaceId||!activeMember(db,s)||!db.workspaces.some(w=>w.id===s.workspaceId&&w.status==='active'))
    throw new PersonalMethodError('当前账号或工作空间不可用，请重新登录。',403);
  return user;
}
function object(raw:unknown,keys:string[]){
  if(!raw||typeof raw!=='object'||Array.isArray(raw)||Object.keys(raw).some(k=>!keys.includes(k)))
    throw new PersonalMethodError('请求内容有变化，请重新打开我的做法。');
  return raw as Record<string,unknown>;
}
function identifier(value:unknown){
  if(typeof value!=='string'||!/^[a-zA-Z0-9_.:-]{1,256}$/.test(value))
    throw new PersonalMethodError('无法确定这份成果，请从原任务打开。');
  return value;
}
function revision(current:number,expected:unknown){
  if(expected!==current||!Number.isSafeInteger(current)||current>=Number.MAX_SAFE_INTEGER)
    throw new PersonalMethodError('内容已更改，请刷新后核对最新版本。',409);
  return current+1;
}
function displayText(value:unknown,field:'name'|'instructions'){
  const max=field==='name'?48:1800,label=field==='name'?'名称':'做法';
  if(typeof value!=='string'||!value.trim()||value.trim().length>max||field==='name'&&/[\r\n]/.test(value))
    throw new PersonalMethodError(`请填写${max}字以内的${label}。`);
  const text=value.trim().replace(/\r\n?/g,'\n');
  // The editor is explicit user input. It never becomes a system prompt.
  // Block obvious secrets, machine addresses, executable markup and old grants.
  if(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]|https?:\/\/|file:\/\/|(?:^|[\s：:])\/[\w.-]+\/|[a-z]:[\\/]|\/(?:Users|home|var|tmp|Volumes)\/|\\\\[^\\]+\\|<\s*\/?[a-z!][^>]*>|javascript\s*:|```|(?:sk|ghp)[-_][a-z0-9_-]{12,}|(?:密码|口令|令牌|token|api[_-]?key|authorization)\s*[:=：]\s*\S+|Bearer\s+[A-Za-z0-9._-]+|[\w.-]+@[\w.-]+\.\w+|(?:^|\D)1[3-9]\d{9}(?:$|\D)|[¥￥$]\s*\d+|\d[\d.,，]*\s*(?:万元|元整|元|美元)|(?:直接|自动|无需确认|已授权|允许|默认同意)(?:对外|再次)?(?:发送|发布|转账|扣费|付款|删除|覆盖|上传)/i.test(text))
    throw new PersonalMethodError('请只留通用步骤。去掉具体金额、联系方式、链接、路径、凭证、脚本和操作授权后再保存。');
  return text;
}
function publicMethod(row:PersonalMethod):PersonalMethod{
  const {id,kind,name,instructions,version,revision,createdAt,updatedAt,deletedAt}=row;
  return {id,kind,name,instructions,version,revision,createdAt,updatedAt,...(deletedAt?{deletedAt}:{})};
}
function publicPreference(row:MethodPreference):MethodPreference{
  const {kind,styles,revision,updatedAt}=row;
  return {kind,styles:[...styles],revision,updatedAt};
}
function storage(user:User):StoredMethodLibrary{
  user.methodLibrary??={methods:[],preferences:[]};
  return user.methodLibrary;
}
function lookup(user:User,s:Owner,id:unknown){
  const key=identifier(id);
  const row=user.methodLibrary?.methods.find(m=>own(s,m)&&m.id===key);
  if(!row)throw new PersonalMethodError('找不到这条做法，请刷新后查看。',404);
  return row;
}
function sourceTask(db:Database,s:Owner,id:unknown){
  const taskId=identifier(id);
  const task=db.conversations.find(c=>c.id===taskId&&own(s,c)&&!c.coordinatorMain);
  if(!task)throw new PersonalMethodError('找不到这件任务，请刷新后查看。',404);
  return task;
}

export function personalMethodLibrary(db:Database,s:Owner):PersonalMethodLibrary{
  const library=account(db,s).methodLibrary;
  return {
    methods:(library?.methods??[]).filter(m=>own(s,m)).map(publicMethod).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt)),
    preferences:(library?.preferences??[]).filter(p=>own(s,p)).map(publicPreference)
  };
}
export function personalMethodCandidates(db:Database,s:Owner,taskId:unknown):{candidates:MethodCandidate[]}{
  const methods=account(db,s).methodLibrary?.methods??[];
  const byVersion=new Map(methods.filter(m=>own(s,m)).map(m=>[m.version,m]));
  const candidates=deliveryEvidence(db,s,sourceTask(db,s,taskId)).map(({instructions,...candidate})=>{
    const saved=byVersion.get(candidate.version);
    return saved?{...candidate,method:publicMethod(saved)}:candidate;
  });
  return {candidates};
}
export function savePersonalMethod(db:Database,s:Owner,raw:unknown){
  const user=account(db,s),body=object(raw,['taskId','messageId','version']);
  const task=sourceTask(db,s,body.taskId),messageId=identifier(body.messageId);
  const candidate=deliveryEvidence(db,s,task).find(item=>item.messageId===messageId&&item.version===body.version);
  if(!candidate)throw new PersonalMethodError('这版成果还没有核对好，或版本已经变化。请在原任务查看。',409);
  const {version,kind,name,instructions}=candidate;
  const {methods}=storage(user);
  const old=methods.find(m=>own(s,m)&&m.version===version);
  // A stale click must not resurrect a deleted version or overwrite an edit.
  if(old)return {method:publicMethod(old),created:false};
  const now=new Date().toISOString();
  const row={workspaceId:s.workspaceId,userId:s.userId,id:randomUUID(),version,kind,name,instructions,
    revision:1,createdAt:now,updatedAt:now};
  methods.push(row);
  return {method:publicMethod(row),created:true};
}
export function editPersonalMethod(db:Database,s:Owner,id:unknown,raw:unknown){
  const row=lookup(account(db,s),s,id);
  const body=object(raw,['revision','action','name','instructions']);
  const next=revision(row.revision,body.revision),now=new Date().toISOString();
  if(body.action!==undefined){
    if(body.name!==undefined||body.instructions!==undefined||!['delete','restore'].includes(String(body.action)))
      throw new PersonalMethodError('请单独确认删除或恢复。');
    if(body.action==='delete'&&!row.deletedAt)row.deletedAt=now;
    else if(body.action==='restore'&&row.deletedAt)delete row.deletedAt;
    else throw new PersonalMethodError('做法的状态已经改变，请刷新后再操作。',409);
  }else{
    if(row.deletedAt)throw new PersonalMethodError('这条做法已删除，恢复后才能编辑。',409);
    const name=displayText(body.name,'name'),instructions=displayText(body.instructions,'instructions');
    row.name=name;row.instructions=instructions;
  }
  row.updatedAt=now;row.revision=next;
  return {method:publicMethod(row)};
}

/** An explicit choice of presentation styles for just one work category.
 * It does not save a draft, trigger a task, or authorize any tool or expense. */
export function saveMethodPreference(db:Database,s:Owner,raw:unknown,methodId?:string){
  const user=account(db,s);
  const body=object(raw,[methodId===undefined?'kind':'revision','styles','preferenceRevision']);
  const source=methodId===undefined?undefined:lookup(user,s,methodId);
  if(source)revision(source.revision,body.revision);
  const kind=source?.kind??body.kind;
  if(typeof kind!=='string'||!Object.hasOwn(METHOD_KINDS,kind))throw new PersonalMethodError('请选择偏好适用的任务类型。');
  const styles=body.styles;
  if(!Array.isArray(styles)||styles.length>Object.keys(METHOD_STYLES).length||new Set(styles).size!==styles.length
      ||styles.some(k=>typeof k!=='string'||!Object.hasOwn(METHOD_STYLES,k)))
    throw new PersonalMethodError('请选择希望保留的呈现方式。');
  const {preferences}=storage(user);
  const index=preferences.findIndex(p=>own(s,p)&&p.kind===kind);
  const next=revision(index<0?0:preferences[index].revision,body.preferenceRevision);
  const row={workspaceId:s.workspaceId,userId:s.userId,kind:kind as MethodKind,styles:[...styles] as MethodStyle[],
    revision:next,updatedAt:new Date().toISOString()};
  // Keep an empty, versioned tombstone after revocation so an old page can
  // never silently re-enable the withdrawn preference.
  if(index<0)preferences.push(row);
  else preferences[index]=row;
  return {preference:publicPreference(row)};
}

export function methodPreferenceInstruction(db:Database,s:Owner,instruction:string,knownKind?:MethodKind):string{
  const kind=knownKind??requestedMethodKind(instruction);
  if(!kind||!Object.hasOwn(METHOD_KINDS,kind))return '';
  // A category mentioned only to rule it out must not select its saved style.
  // An explicit opt-out takes precedence even when an exact category is known.
  if(/(?:不要|不再|别|无需|不用|不按|不需要|不做|忽略|关闭|关掉|跳过|取消|停用).{0,24}(?:偏好|做法|之前|上次|以往|惯例|老规矩|提案|方案|经营分析|诊断|现场指南|报价|表格|演示稿|幻灯片|流程图|网页|报告)|(?:偏好|惯例|做法).{0,12}(?:先停|关掉|不用|不要|关闭|取消|停用)|仅限这一次|这次例外/.test(instruction))return '';
  const stored=account(db,s).methodLibrary?.preferences.find(p=>own(s,p)&&p.kind===kind);
  if(!stored?.styles.length)return '';
  const clauses=stored.styles.filter(key=>Object.hasOwn(METHOD_STYLES,key)).map(key=>METHOD_STYLES[key]);
  if(!clauses.length)return '';
  return `用户仅对「${METHOD_KINDS[kind]}」选择了以下呈现偏好。若本次另有要求，以本次为准。${clauses.join('。')}。仅依据已授权的本次材料，不增补未知事实。`;
}
