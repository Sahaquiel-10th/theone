import type {ConversationRunTurn} from '../server/conversationTurns';

// A fresh page is authoritative for its visible inputs. Keep earlier pages
// without retaining stale capabilities when the server stops returning a job.
export function mergeConversationRuns(
  previous:ConversationRunTurn[]|undefined, incoming:ConversationRunTurn[]|undefined,
  inputs:{id?:string}[],
) {
  if(!incoming)return [];
  const ids=new Set(inputs.map(m=>m.id));
  const rows=new Map((previous??[]).filter(t=>!ids.has(t.originMessageId)).map(t=>[t.jobId,t]));
  for(const row of incoming)rows.set(row.jobId,row);
  return Array.from(rows.values());
}

export function visibleRunState(run:{state:string;resultOutcome?:string;recovery?:{kind:string};verificationPending?:boolean}){
  if(run.state==='cancelled')return run.state;
  if(run.verificationPending||run.recovery?.kind==='reconciling')return 'reconciling';
  if(run.recovery?.kind==='input'||run.resultOutcome==='needs_input')return 'needs_input';
  if(run.resultOutcome==='partial'||run.resultOutcome==='failed')return run.resultOutcome;
  return run.state;
}

export function runPhase(retry:ConversationRunTurn['retryProgress'],fallback?:string){
  if(!retry)return fallback;
  const time=Date.parse(retry.nextRetryAt);
  const when=Number.isFinite(time)&&time>Date.now()?'计划于 '+new Date(time).toLocaleTimeString('zh-CN',{hour12:false})+' ':'正在';
  return when+'重试 · '+retry.attempt+'/'+retry.maxRetries;
}

// The conversation endpoint returns 40 messages. Continue observing work that
// was already on screen when its input falls out of the newest page.
export function watchConversationRuns(rows:ConversationRunTurn[]){
  const ids=rows.filter(r=>['running','queued','prepared'].includes(r.state)||r.recovery?.kind==='reconciling')
    .map(r=>r.originMessageId).filter(id=>/^[a-zA-Z0-9_-]{1,128}$/.test(id));
  return Array.from(new Set(ids)).slice(-16);
}

/** A late delivery can arrive many messages above the composer. Newly paged
 * history is deliberately excluded so it never appears to be new work. */
export function newlySettledTurns(previous:Set<string>,rows:{id:string;state:string}[]){
  const busy=new Set(['running','queued','prepared','reconciling','selecting_target']);
  return {
    watching:new Set(rows.filter(t=>busy.has(t.state)).map(t=>t.id)),
    settled:rows.filter(t=>previous.has(t.id)&&!busy.has(t.state)&&t.state!=='cancelled').map(t=>t.id)
  };
}
