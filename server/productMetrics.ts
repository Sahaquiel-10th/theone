import type {Database, User, RechargeOrder} from './types.js';
import {availablePowerMicros} from './powerBilling.js';
import {DAY, reportingDay as day} from './productActivity.js';
import {productSkillMetrics} from './productSkillMetrics.js';

const time=(s?:string)=>s?Date.parse(s):NaN;
export const metricDay=(d:number)=>new Date(d*DAY).toISOString().slice(0,10);
export const metricsDefinitions={
  active:'按北京时间统计，完成普通问答、调度任务、独立功能、本机任务或已登录的公开问答计入活跃。重试合并，登录和失败单独统计。',
  retention:'留存看建号或首次扫码激活后的第 1 / 7 个自然日，分母只包括已完整经过观察日的账号。24 小时交付率看首次扫码激活后一天内是否完成过任务。',
  recharge:'微信到账按充值、会员和 Key 分列。仅含 ONE 支付系统可验证的记录，不包含呆猫完整销售，不能用于结算。复购按至少两笔到账充值统计。',
  risk:'低余额指近 30 天有效使用且会员与永久可用额度合计不足 1 电力。7 至 29 天未用为待唤回，30 天及以上未用为沉默。',
  population:'排除管理员与手工标记的测试账号。累计账号包含停用账号，使用数据按默认个人空间和有效成员关系核验。历史指标仅基于现存记录。',
  tracking:'工作台访问按同账号最近一次前台活动间隔约 30 分钟划分，刷新与多标签合并。Key 登录与设备扫码激活分列。打开记录自采集开始统计，历史未采集时显示空值。'
};
const amount=(orders:RechargeOrder[])=>orders.reduce((n,o)=>n+Math.round(o.amountCny*100),0)/100;
const ratio=(retained:number,eligible:number)=>({eligible,retained,rate:eligible?retained/eligible:null});

export function productMetrics(db:Database,now=Date.now(),skillDays:7|30=30){
  const today=day(now),valid=(s?:string)=>Number.isFinite(time(s))&&time(s)<=now;
  const population=db.users.filter(u=>u.role!=='admin'&&!u.analyticsExcluded&&valid(u.createdAt));
  const users=new Map(population.map(u=>[u.id,u]));
  const company=new Set(db.workspaces?.filter(w=>w.kind==='company').map(w=>w.id));
  const members=new Set(db.workspaceMembers.filter(m=>m.status!=='disabled'&&!company.has(m.workspaceId)&&users.get(m.userId)?.defaultWorkspaceId===m.workspaceId).map(m=>m.userId));
  const included=(id:string,ws:string)=>members.has(id)&&users.get(id)?.defaultWorkspaceId===ws;
  const activity=new Map<string,Set<number>>(),eventKeys=new Set<string>();
  const activation=new Map<string,number>(),activatedDevices=new Set<string>(),activated30=new Set<string>(),logins=new Map<string,Set<string>>();
  const events=new Map<string,number[]>(),in24h=new Set<string>();
  for(const e of db.auditLogs){
    const who=e.actorUserId??'',ws=e.workspaceId??'',at=time(e.createdAt);
    if(!included(who,ws)||!valid(e.createdAt)||at<time(users.get(who)?.createdAt))continue;
    if(e.action==='one-key.activated'&&e.targetId){
      if(!db.oneKeyDevices?.some(d=>d.id===e.targetId&&d.workspaceId===ws&&d.userId===who))continue;
      activation.set(who,Math.min(activation.get(who)??Infinity,at));
      activatedDevices.add(e.targetId);
      if(day(at)>=today-29)activated30.add(e.targetId);
    }
    if(e.action==='auth.key.login'&&day(at)>=today-29){
      const ids=logins.get(who)??new Set<string>();ids.add(e.requestId??e.id);logins.set(who,ids);
    }
  }
  const add=(userId:string,workspaceId:string,at:string,key:string)=>{
    if(!included(userId,workspaceId)||!valid(at)||time(at)<time(users.get(userId)?.createdAt))return;
    const event=JSON.stringify([userId,key]);
    if(eventKeys.has(event))return;eventKeys.add(event);
    const days=activity.get(userId)??new Set<number>();days.add(day(time(at)));activity.set(userId,days);
    const first=activation.get(userId);
    if(first!==undefined&&time(at)>=first&&time(at)<first+DAY)in24h.add(userId);
  };
  for(const e of db.auditLogs)if(e.action==='chat.completed')add(e.actorUserId??'',e.workspaceId??'',e.createdAt,'chat:'+(e.requestId??e.id));
  for(const e of db.executionTasks)if(e.status==='completed'&&e.completedAt)add(e.userId,e.workspaceId,e.completedAt,'local:'+e.id);
  const all=productSkillMetrics(db,population,now,30,included,add);
  const skills=skillDays===30?all.skills:productSkillMetrics(db,population,now,7,included,()=>{}).skills;
  let anonymousQuestions30=0;
  for(const r of db.publicRuns??[]){
    if(r.status!=='completed'||!valid(r.completedAt))continue;
    const p=db.publications?.find(p=>p.id===r.publicationId&&p.workspaceId===r.workspaceId);
    const s=db.publicSessions?.find(s=>s.id===r.sessionId&&s.publicationId===r.publicationId&&s.workspaceId===r.workspaceId);
    if(!p||!s)continue;
    if(s.accountUserId&&s.accountWorkspaceId)add(s.accountUserId,s.accountWorkspaceId,r.completedAt!,'public:'+r.id);
    else if(day(time(r.completedAt))>=today-29)anonymousQuestions30++;
  }
  const verified=db.rechargeOrders.filter(o=>included(o.userId,o.workspaceId)&&o.status==='paid'&&valid(o.paidAt)&&o.payment?.state==='paid'&&!!o.payment.transactionId);
  const orders=verified.filter(o=>!o.product),paid30=verified.filter(o=>day(time(o.paidAt))>=today-29);
  const topups=paid30.filter(o=>!o.product),memberships=paid30.filter(o=>o.product?.kind==='membership');
  function origin(u:User){
    if(u.registrationOrigin==='visitor')return 'self_registered';
    const created=time(u.createdAt);
    if(u.registrationOrigin==='wechat'||(u.wechatBinding?.workspaceId===u.defaultWorkspaceId&&time(u.wechatBinding.linkedAt)===created&&activation.get(u.id)===created))return 'wechat';
    return 'provisioned';
  }
  let since=Infinity;
  const rows=population.map(u=>{
    const days=[...(activity.get(u.id)??[])].sort((a,b)=>a-b),lastDay=days.at(-1),age=lastDay===undefined?undefined:today-lastDay;
    const info=u.productActivity;
    if(info&&included(u.id,info.workspaceId)&&info.since<=now){
      since=Math.min(since,info.since);
      const visits=Array<number>(30).fill(0);
      for(const d of info.days)if(d.workspaceId===info.workspaceId&&d.day>=today-29&&d.day<=today)visits[today-d.day]+=d.visits;
      events.set(u.id,visits);
    }
    const balance=included(u.id,u.defaultWorkspaceId)?availablePowerMicros(db,u.defaultWorkspaceId,u.id,now):0;
    const paid=orders.filter(o=>o.userId===u.id),lowBalance=age!==undefined&&age<30&&balance<1e6;
    const state=age===undefined?'never':age<7?'active':age<30?'at_risk':'dormant';
    return {id:u.id,username:u.username,enabled:u.enabled,origin:origin(u),createdAt:u.createdAt,
      visits30:events.get(u.id)?.reduce((a,b)=>a+b,0)??null,logins30:logins.get(u.id)?.size??0,
      chargedMicros30:all.byUser.get(u.id)??0,activatedAt:activation.get(u.id),
      activeDays7:days.filter(d=>d>=today-6).length,lastActiveDay:lastDay===undefined?undefined:metricDay(lastDay),state,availableMicros:balance,lowBalance,rechargeCount:paid.length,rechargeCny:amount(paid)};
  });
  const daily=Array.from({length:30},(_,i)=>{
    const d=today-29+i,paid=topups.filter(o=>day(time(o.paidAt))===d),added=population.filter(u=>day(time(u.createdAt))===d);
    return {date:metricDay(d),activeUsers:[...activity.values()].filter(s=>s.has(d)).length,newAccounts:added.length,newSelfRegistered:added.filter(u=>origin(u)==='self_registered').length,
      visits:day(since)<=d?[...events.values()].reduce((n,v)=>n+v[today-d],0):null,
      wechat:added.filter(u=>origin(u)==='wechat').length,firstActivation:[...activation.values()].filter(at=>day(at)===d).length,
      rechargeCny:amount(paid),membershipCny:amount(memberships.filter(o=>day(time(o.paidAt))===d)),payingUsers:new Set(paid.map(o=>o.userId)).size};
  });
  const retained=(offset:number,device=false)=>{
    const start=(u:User)=>day(device?activation.get(u.id)??Infinity:time(u.createdAt));
    const eligible=population.filter(u=>start(u)+offset<today);
    return ratio(eligible.filter(u=>activity.get(u.id)?.has(start(u)+offset)).length,eligible.length);
  };
  const observed=[...activation].filter(([,at])=>at+DAY<=now);
  const activeIn=(n:number)=>[...activity.values()].filter(s=>[...s].some(d=>d>=today-n+1&&d<=today)).length;
  const mau=activeIn(30),dau=activeIn(1);
  return {asOf:new Date(now).toISOString(),timezone:'Asia/Shanghai',definitions:metricsDefinitions,excludedUserIds:db.users.filter(u=>u.role!=='admin'&&u.analyticsExcluded).map(u=>u.id),skills,
    summary:{
      accounts:rows.length,enabledAccounts:rows.filter(r=>r.enabled).length,selfRegistered:rows.filter(r=>r.origin==='self_registered').length,
      provisioned:rows.filter(r=>r.origin==='provisioned').length,wechat:rows.filter(r=>r.origin==='wechat').length,excludedAccounts:db.users.filter(u=>u.role==='admin'||u.analyticsExcluded).length,
      newAccounts7:population.filter(u=>day(time(u.createdAt))>=today-6).length,newAccounts30:population.filter(u=>day(time(u.createdAt))>=today-29).length,
      activated:activity.size,dau,wau:activeIn(7),mau,stickiness:mau?dau/mau:null,d1:retained(1),d7:retained(7),activationD1:retained(1,true),activationD7:retained(7,true),
      activatedDevices:activatedDevices.size,activatedDevices30:activated30.size,activatedUsers:activation.size,delivery24:ratio(observed.filter(([id])=>in24h.has(id)).length,observed.length),
      visitSince:Number.isFinite(since)?metricDay(day(since)):null,visits30:events.size?rows.reduce((n,r)=>n+(r.visits30??0),0):null,
      visitors30:events.size?rows.filter(r=>r.visits30).length:null,logins30:rows.reduce((n,r)=>n+r.logins30,0),
      lowBalance:rows.filter(r=>r.lowBalance).length,atRisk:rows.filter(r=>r.state==='at_risk').length,dormant:rows.filter(r=>r.state==='dormant').length,neverActivated:rows.filter(r=>r.state==='never').length,
      payingUsers30:new Set(topups.map(o=>o.userId)).size,payingUsersEver:new Set(orders.map(o=>o.userId)).size,repeatPayers:rows.filter(r=>r.rechargeCount>=2).length,
      rechargeCny30:amount(topups),membershipCny30:amount(memberships),membershipBuyers30:new Set(memberships.map(o=>o.userId)).size,
      keyCny30:amount(paid30.filter(o=>o.product?.kind==='key')),consumedMicros30:all.skills.power.total,
      costMicros30:all.skills.power.costMicros,unknownCost30:all.skills.power.unknownCost,anonymousQuestions30
    },daily,users:rows};
}
