import type {Express,RequestHandler} from 'express';
import type {Store} from './db.js';
import type {Database,User,PowerLedgerEntry} from './types.js';
import {activePeriod,membershipAccount} from './memberships.js';
import {availablePowerMicros,creditPower} from './powerBilling.js';
import {companyWorkspace} from './enterprisePolicy.js';
import {uid} from './security.js';

export class PowerControlError extends Error{constructor(message:string,readonly status=400){super(message);}}
/** The account list is a projection of the same wallet used for admission.
 * Only holds that affect this period or the permanent wallet reduce available. */
export function adminWallet(db:Database,user:User,at=Date.now()){
  const workspaceId=user.defaultWorkspaceId;
  if(companyWorkspace(db,workspaceId))return {kind:'company' as const};
  if(!db.workspaces?.some(w=>w.id===workspaceId&&w.status==='active')||
    !db.workspaceMembers?.some(m=>m.workspaceId===workspaceId&&m.userId===user.id&&m.status!=='disabled'))
    return {kind:'unavailable' as const};
  const account=db.powerAccounts.find(a=>a.workspaceId===workspaceId&&a.userId===user.id);
  if(!account)return {kind:'unavailable' as const};
  const period=activePeriod(account,at);
  const availableMicros=availablePowerMicros(db,workspaceId,user.id,at);
  const periods=account.membershipPeriods??[];
  const next=periods.filter(p=>Date.parse(p.startsAt)>at).sort((a,b)=>a.startsAt.localeCompare(b.startsAt))[0];
  return {
    kind:'personal' as const,availableMicros,balanceMicros:account.balanceMicros,
    heldMicros:Math.max(0,account.balanceMicros+(period?.remainingMicros??0)-availableMicros),
    current:period?{tier:period.tier,endsAt:period.endsAt,remainingMicros:period.remainingMicros,grantedMicros:period.grantedMicros}:null,
    next:next?{tier:next.tier,startsAt:next.startsAt}:null,
    expired:!period&&periods.some(p=>Date.parse(p.endsAt)<=at)
  };
}
function target(db:Database,actorId:string,userId:string){
  if(!db.users.some(u=>u.id===actorId&&u.enabled&&u.role==='admin'))throw new PowerControlError('需要管理员权限',403);
  const user=db.users.find(u=>u.id===userId);
  if(!user)throw new PowerControlError('用户不存在',404);
  return {user,account:membershipAccount(db,{workspaceId:user.defaultWorkspaceId,userId:user.id})};
}
export function powerControlPreview(db:Database,actorId:string,userId:string){
  const {user,account}=target(db,actorId,userId),period=activePeriod(account);
  return {userId:user.id,workspaceId:account.workspaceId,username:user.username,balanceMicros:account.balanceMicros,
    availableMicros:availablePowerMicros(db,account.workspaceId,user.id),current:period?{
    id:period.id,remainingMicros:period.remainingMicros,grantedMicros:period.grantedMicros,endsAt:period.endsAt,
    reservedMicros:(account.powerHolds??[]).flatMap(h=>h.periods).filter(p=>p.id===period.id).reduce((n,p)=>n+p.amountMicros,0),
  }:null};
}
/** Never send raw usage titles, actor metadata, provider payloads, or a shared
 * company's entries to a personal ledger. Filter before paginating. */
export function personalLedger(db:Database,actorId:string,userId:string,filter:string,requestedPage:number){
  const {user,account}=target(db,actorId,userId);
  const scope={workspaceId:account.workspaceId,userId:user.id};
  const types:PowerLedgerEntry['type'][]=['gift','usage','adjustment','recharge','refund'];
  if(filter!=='all'&&!types.some(type=>type===filter))throw new PowerControlError('流水类型无效');
  const pageSize=12;
  const entries=db.powerLedger.filter(row=>row.workspaceId===scope.workspaceId&&row.userId===scope.userId&&
    (filter==='all'||row.type===filter)).reverse().sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
  const total=entries.length;
  const page=Number.isSafeInteger(requestedPage)?Math.max(1,Math.min(requestedPage,Math.ceil(total/pageSize))):1;
  const items=entries.slice((page-1)*pageSize,page*pageSize).map(row=>({
    id:row.id,type:row.type,amountMicros:row.amountMicros,createdAt:row.createdAt,
    balanceAfterMicros:row.balanceAfterMicros,membershipMicros:row.membershipMicros,
    restored:!!row.membershipAdjustment,
    ...(row.type==='gift'?{batch:!!row.batchId,remark:row.createdByUserId?row.title.slice(0,80):undefined}:{})
  }));
  return {...scope,page,pageSize,total,items};
}
type Gift={kind:'gift';operationId:string;power:number;title:string;expectedWorkspaceId?:string};
type Reset={kind:'reset';operationId:string;periodId:string;expectedRemainingMicros:number;expectedGrantedMicros:number;expectedWorkspaceId?:string};
export type PowerReceipt={entryId:string;kind:'gift'|'reset';amountMicros:number;beforeMicros:number;afterMicros:number;availableBeforeMicros?:number;availableAfterMicros?:number};
/** Atomic, append-only corrections; never erase usage, holds, future periods,
 * expiration, paid principal or execution safety protections. */
export function applyPowerControl(db:Database,actorId:string,userId:string,input:Gift|Reset){
  const {user,account}=target(db,actorId,userId);
  if(input.expectedWorkspaceId!==undefined&&input.expectedWorkspaceId!==account.workspaceId)
    throw new PowerControlError('所属空间已变化，请重新核对账号',409);
  if(!/^[A-Za-z0-9_-]{16,100}$/.test(input.operationId))throw new PowerControlError('操作编号无效，请刷新后重试');
  const operationKey=`${actorId}:${input.operationId}`,payload=JSON.stringify(input);
  const prior=db.auditLogs.find(a=>a.action==='admin.power.control'&&a.details?.operationKey===operationKey);
  if(prior){
    if(prior.targetId!==userId||prior.workspaceId!==account.workspaceId||prior.details?.payload!==payload)throw new PowerControlError('本次操作与原提交不一致，请先核对记录',409);
    return prior.details!.result as PowerReceipt;
  }
  const at=new Date().toISOString();
  const availableBeforeMicros=availablePowerMicros(db,account.workspaceId,user.id,Date.parse(at));
  let result:PowerReceipt;
  if(input.kind==='gift'){
    const amount=input.power*1e6;
    if(!Number.isSafeInteger(amount)||amount<=0||input.power>1e6)throw new PowerControlError('请输入有效电力，最多保留6位小数');
    if(typeof input.title!=='string'||!input.title.trim()||input.title.length>80)throw new PowerControlError('请填写80字以内的赠送备注');
    const entry=creditPower(db,{workspaceId:account.workspaceId,userId:user.id,amountMicros:amount,type:'gift',title:input.title.trim(),createdByUserId:actorId});
    result={entryId:entry.id,kind:'gift',amountMicros:amount,beforeMicros:entry.balanceBeforeMicros,afterMicros:entry.balanceAfterMicros};
  }else{
    const period=activePeriod(account,Date.parse(at));
    if(!period||period.id!==input.periodId||period.remainingMicros!==input.expectedRemainingMicros||period.grantedMicros!==input.expectedGrantedMicros)throw new PowerControlError('本期额度已变化，请刷新后重新确认',409);
    const before=period.remainingMicros,after=period.grantedMicros;
    if(!Number.isSafeInteger(before)||before<0||!Number.isSafeInteger(after)||after<before)throw new PowerControlError('本期额度记录需要核对，尚未修改',409);
    const held=(account.powerHolds??[]).flatMap(h=>h.periods).filter(p=>p.id===period.id).reduce((n,p)=>n+p.amountMicros,0);
    if(held>before)throw new PowerControlError('本期预留记录需要核对，尚未修改',409);
    const entryId=uid('pwl');period.remainingMicros=after;account.updatedAt=at;
    db.powerLedger.push({id:entryId,workspaceId:account.workspaceId,userId:user.id,type:'adjustment',amountMicros:after-before,membershipMicros:after-before,
      membershipAdjustment:{periodId:period.id,beforeMicros:before,afterMicros:after},balanceBeforeMicros:account.balanceMicros,balanceAfterMicros:account.balanceMicros,title:'重置本期套餐额度',createdByUserId:actorId,createdAt:at});
    result={entryId,kind:'reset',amountMicros:after-before,beforeMicros:before,afterMicros:after};
  }
  result.availableBeforeMicros=availableBeforeMicros;
  result.availableAfterMicros=availablePowerMicros(db,account.workspaceId,user.id,Date.parse(at));
  db.auditLogs.push({id:uid('aud'),actorUserId:actorId,workspaceId:account.workspaceId,action:'admin.power.control',targetType:'user',targetId:user.id,details:{operationKey,payload,result},createdAt:at});
  return result;
}
export function installAdminPowerControls(app:Express,admin:readonly RequestHandler[],store:Store){
  const fail=(res:import('express').Response,error:unknown)=>res.status(error instanceof PowerControlError?error.status:400).json({error:error instanceof PowerControlError?error.message:'当前账户不可操作，请核对账号与所属空间'});
  app.get('/api/admin/users/:id/power-controls',...admin,async(req,res)=>{
    try{res.set('Cache-Control','no-store').json(powerControlPreview(await store.read(),req.user!.id,String(req.params.id)));}catch(error){fail(res,error);}
  });
  app.get('/api/admin/users/:id/power-ledger',...admin,async(req,res)=>{
    try{res.set('Cache-Control','no-store').json(personalLedger(await store.read(),req.user!.id,String(req.params.id),String(req.query.type??'all'),Number(req.query.page??1)));}
    catch(error){fail(res,error);}
  });
  app.post('/api/admin/users/:id/power',...admin,async(req,res)=>{
    try{const result=await store.mutate(db=>applyPowerControl(db,req.user!.id,String(req.params.id),{kind:'gift',operationId:req.body.operationId,power:req.body.power,title:req.body.title,expectedWorkspaceId:req.body.expectedWorkspaceId}));res.json({result});}catch(error){fail(res,error);}
  });
  app.post('/api/admin/users/:id/reset-membership',...admin,async(req,res)=>{
    try{const result=await store.mutate(db=>applyPowerControl(db,req.user!.id,String(req.params.id),{kind:'reset',operationId:req.body.operationId,periodId:req.body.periodId,expectedRemainingMicros:req.body.expectedRemainingMicros,expectedGrantedMicros:req.body.expectedGrantedMicros,expectedWorkspaceId:req.body.expectedWorkspaceId}));res.json({result});}catch(error){fail(res,error);}
  });
}
