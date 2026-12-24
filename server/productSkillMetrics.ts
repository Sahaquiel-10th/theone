import type {ChatOperation} from './chatOperations.js';
import {reportingDay as day} from './productActivity.js';
import {toolSucceeded} from './taskSteps.js';
import type {Database, ModelUsageRecord, User} from './types.js';

type Scope = {userId:string;workspaceId:string};
const scoped=(s:Scope,...ids:unknown[])=>JSON.stringify([s.workspaceId,s.userId,...ids]);
const requestKey=(s:Scope & {conversationId?:string;requestId?:string})=>scoped(s,s.conversationId,s.requestId);
type Source='manual'|'auto'|'unknown';
type Sample={userId:string;at:number;version:number;source:Source;delivered:boolean;finished:boolean};
function bucket(id:string,name:string,visible:number){
  return {id,name,visible,opens:0,selections:0,openers:new Set<string>(),runs:new Map<string,Sample>(),
    history:new Map<string,Set<number>>(),chargedMicros:0,costMicros:0,unknownCost:0};
}

export function productSkillMetrics(db:Database, people:User[], now:number, days:7|30,
  included:(id:string,workspaceId:string)=>boolean,
  register:(userId:string,workspaceId:string,at:string,key:string)=>void) {
  const today=day(now),start=today-days+1;
  const within=(date:number)=>date<=now&&day(date)>=start;
  const owned=(s:Scope)=>included(s.userId,s.workspaceId);
  const activeSpaces=new Set(db.workspaces?.filter(w=>w.kind!=='company'&&w.status==='active').map(w=>w.id));
  const audience=new Set(people.filter(u=>u.enabled&&activeSpaces.has(u.defaultWorkspaceId)&&included(u.id,u.defaultWorkspaceId)).map(u=>u.id));
  const catalog=new Map((db.settings?.officialFeatures??[]).filter(f=>!f.workspaceId&&f.history.length).map(f=>[f.id,f]));
  const skills=new Map([...catalog.values()].map(f=>{
    const version=f.history.find(h=>h.version===f.release?.version);
    // Only personal spaces and shared releases participate. No private enterprise titles or release lists.
    const visible=f.status==='approved'&&version&&f.release
      ? f.release.audience==='all'?audience.size:new Set(f.release.userIds.filter(id=>audience.has(id))).size
      : 0;
    return [f.id,bucket(f.id,(version??f.current??f.history.at(-1)!).values.name,visible)];
  }));
  for(const u of people) {
    const data=u.productActivity;
    if(!data||!included(u.id,data.workspaceId)||data.since>now)continue;
    for(const d of data.days){
      if(d.workspaceId!==data.workspaceId||d.day<start||d.day>today)continue;
      for(const e of d.skills){
        const b=skills.get(e.id);
        if(!b||e.workspaceId!==d.workspaceId)continue;
        b.opens+=e.opens;b.selections+=e.selections;
        if(e.opens)b.openers.add(u.id);
      }
    }
  }
  const operations=(db.chatOperations??[]).filter(owned);
  const byOperation=new Map(operations.map(o=>[scoped(o,o.operationId),o]));
  const root=(op:ChatOperation)=>{
    let current=op;
    const seen=new Set<string>();
    for(let n=0;n<64;n++){
      const prior=current.workRun?.retryOfOperationId??current.featureRun?.retryOf;
      if(!prior||seen.has(prior))break;
      seen.add(prior);
      const parent=byOperation.get(scoped(op,prior));
      if(!parent)break;
      current=parent;
    }
    return scoped(current,current.operationId);
  };
  const conversations=new Map((db.conversations??[]).filter(owned).map(c=>[scoped(c,c.id),c]));
  const files=new Set((db.attachments??[]).filter(a=>a.status==='ready'&&a.size>0&&owned(a)).map(a=>scoped(a,a.conversationId,a.id)));
  // Only project a boolean. Messages, names of attachments and private task steps never leave this function.
  const receipts=new Map<string,{createdAt:string;contentPresent:boolean}>();
  for(const c of conversations.values()){
    for(const m of c.messages??[])if(m.role==='assistant'){
      receipts.set(scoped(c,c.id,m.id),{createdAt:m.createdAt,contentPresent:!!m.content?.trim()||!!m.imageUrl
        ||!!m.attachments?.some(a=>files.has(scoped(c,c.id,a.id)))});
    }
  }
  function deliveryTime(o:ChatOperation){
    if(o.status!=='completed'||o.executionCancelled||o.failure)return;
    if(o.workRun&&(o.workRun.state!=='completed'||o.workRun.resultOutcome!=='completed'))return;
    const mid=o.workRun?.resultMessageId??o.assistantMessageId;
    if(!mid||!o.conversationId)return;
    const m=receipts.get(scoped(o,o.conversationId,mid));
    if(m?.contentPresent)return m.createdAt||o.updatedAt||o.createdAt;
  }
  const byRequest=new Map<string,ModelUsageRecord[]>(),answers=new Set<string>();
  for(const r of db.modelUsageRecords) {
    if(!owned(r)||!r.requestId||!r.conversationId)continue;
    if(r.status==='success'&&r.activity==='coordinator'&&Date.parse(r.completedAt??'')<=now)answers.add(requestKey(r));
    if(!r.featurePriceSnapshot)continue;
    const key=requestKey(r),list=byRequest.get(key)??[];
    list.push(r);byRequest.set(key,list);
  }
  type Observed={done:boolean;skills:Map<string,number>;hasWork:boolean};
  const observations=new Map<string,Observed|null>();
  for(const o of operations){
    const receipt=deliveryTime(o),at=Date.parse(receipt||o.updatedAt||o.createdAt);
    if(!(at<=now))continue;
    const run=o.workRun,done=!!receipt,group=root(o);
    const delegated=!!o.dispatchedTaskId||!!o.dispatchedTaskIds?.length;
    const answer=!delegated&&o.conversationId&&conversations.get(scoped(o,o.conversationId))?.coordinatorMain&&answers.has(requestKey(o));
    if(receipt&&(run||o.featureRun||answer))register(o.userId,o.workspaceId,receipt,'job:'+group);
    const linked=byRequest.get(requestKey(o))??[], observed:Observed={done:done&&!delegated,skills:new Map(),hasWork:!!run||delegated};
    function add(id:string,version:number,source:Source,ok:boolean){
      const b=skills.get(id);
      if(!b||!catalog.get(id)?.history.some(h=>h.version===version))return;
      observed.skills.set(id,version);
      const success=done&&ok;
      if(success){
        const deliveries=b.history.get(o.userId)??new Set<number>();
        deliveries.add(day(at));b.history.set(o.userId,deliveries);
      }
      if(!within(at))return;
      const old=b.runs.get(group);
      if(!old||at>=old.at)b.runs.set(group,{userId:o.userId,at,version,source,delivered:success,finished:o.status!=='pending'});
    }
    if(o.featureRun)add(o.featureRun.featureId,o.featureRun.version,'manual',true);
    if(run){
      for(const [i,f] of (run.skills??[]).entries()){
        const steps=run.steps?.filter(s=>s.namespace==='worker'&&s.tool==='feature_'+i)??[];
        const calls=linked.filter(x=>x.featurePriceSnapshot?.id===f.id&&x.featurePriceSnapshot.version===f.version);
        if(!steps.length&&!calls.length&&!run.directVisual)continue;
        const ok=steps.length?steps.some(s=>s.state==='completed'&&toolSucceeded(s.output)):
          !!run.directVisual||calls.some(r=>r.status==='success');
        add(f.id,f.version,run.explicitSkillIds===undefined?'unknown':run.explicitSkillIds.includes(f.id)?'manual':'auto',ok);
      }
    } else if(!o.featureRun){
      // Legacy chat has at most one explicitly selected Skill, identified by the price snapshot.
      for(const r of linked)if(r.featurePriceSnapshot)add(r.featurePriceSnapshot.id,r.featurePriceSnapshot.version,'manual',true);
    }
    if(o.requestId && o.conversationId){
      const k=requestKey(o);
      observations.set(k,observations.has(k)?null:observed);
    }
  }

  // Reconcile consumption by unique usage and payer. A retry is one task but can incur several real charges.
  const ledger=new Map<string,number>();
  const entries=new Set<string>();
  for(const l of db.powerLedger??[]){
    if(l.type!=='usage'||!l.usageRecordId||!owned(l)||l.amountMicros>=0||entries.has(scoped(l,l.id)))continue;
    entries.add(scoped(l,l.id));
    const key=scoped(l,l.usageRecordId);
    ledger.set(key,(ledger.get(key)??0)-l.amountMicros);
  }
  const power={total:0,direct:0,shared:0,other:0,unassigned:0,matched:0,disputed:0,costMicros:0,unknownCost:0,delivered:0,unfinished:0,unlinked:0};
  const seen=new Set<string>(),byUser=new Map<string,number>();
  for(const r of db.modelUsageRecords) {
    if(r.status!=='success'||!within(Date.parse(r.completedAt??'')))continue;
    const c=r.commercial,s=c?.snapshot;
    if(!owned(r)&&!(s&&included(s.payerUserId,s.payerWorkspaceId)))continue;
    if(r.id&&seen.has(scoped(r,r.id)))continue;
    if(r.id)seen.add(scoped(r,r.id));
    if(r.costMicros===undefined)power.unknownCost++;
    else power.costMicros+=r.costMicros;
    function charge(userId:string,workspaceId:string,amount=0){
      if(!included(userId,workspaceId)||amount<=0)return 0;
      const key=scoped({userId,workspaceId},r.id);
      if(ledger.get(key)===amount)power.matched+=amount;
      else power.disputed+=amount;
      byUser.set(userId,(byUser.get(userId)??0)+amount);
      return amount;
    }
    const amount=s&&c?charge(s.payerUserId,s.payerWorkspaceId,c.payerChargedMicros)
      + charge(s.publisherUserId,s.publisherWorkspaceId,c.publisherChargedMicros)
      :charge(r.payerUserId??r.userId,r.workspaceId,r.chargedMicros);
    power.total+=amount;
    const price=r.featurePriceSnapshot,obs=observations.get(requestKey(r));
    if(!obs||c||r.localExecution)power.unlinked+=amount;
    else if(obs.done)power.delivered+=amount;
    else power.unfinished+=amount;
    const b=price&&skills.get(price.id);
    if(!c&&price&&b&&obs?.skills.get(price.id)===price.version) {
      b.chargedMicros+=amount;power.direct+=amount;
      if(r.costMicros===undefined)b.unknownCost++;
      else b.costMicros+=r.costMicros;
    }else if(c||r.localExecution)power.other+=amount;
    else if(!obs||price)power.unassigned+=amount;
    else if(obs.hasWork&&(obs.skills.size||r.activity==='coordinator'))power.shared+=amount;
    else power.other+=amount;
  }
  const rows=[...skills.values()].map(b=>{
    const records=[...b.runs.values()],delivered=records.filter(r=>r.delivered);
    const finished=records.filter(r=>r.finished).length;
    // The most recent fully observable cohorts. Today's incomplete day is excluded.
    let mature=0,repeated=0;
    for(const dates of b.history.values()){
      const first=Math.min(...dates);
      if(first<start-8||first+7>=today)continue;
      mature++;
      if([...dates].some(d=>d>first&&d<=first+7))repeated++;
    }
    return {id:b.id,name:b.name,visible:b.visible,opens:b.opens,openers:b.openers.size,selections:b.selections,
      runs:records.length,users:new Set(records.map(r=>r.userId)).size,finished,
      manual:records.filter(r=>r.source==='manual').length,automatic:records.filter(r=>r.source==='auto').length,
      deliveries:delivered.length,deliveredUsers:new Set(delivered.map(r=>r.userId)).size,
      rate:finished?delivered.length/finished:null,mature,repeated,repeatRate:mature?repeated/mature:null,
      versions:[...new Set(records.map(r=>r.version))].sort((a,b)=>b-a),
      chargedMicros:b.chargedMicros,costMicros:b.costMicros,unknownCost:b.unknownCost};
  }).sort((a,b)=>b.deliveredUsers-a.deliveredUsers||b.runs-a.runs||b.opens-a.opens||b.visible-a.visible||a.name.localeCompare(b.name,'zh-CN'));
  return {skills:{days,rows,power},byUser};
}
