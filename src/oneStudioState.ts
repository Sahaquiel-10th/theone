/** The same execution ID can be reused on a later, explicitly approved round.
 * A delayed progress event may have a fresh timestamp but an older round. */
type Snapshot = {id:string;updatedAt:string;status?:string;reportRound?:number;resultDeliveryPending?:boolean;requiresExecutionCheck?:boolean;activity?:unknown};
export function mergeTaskSnapshots<T extends Snapshot>(current:T[],incoming:T[]):T[]{
  const merged=new Map(current.map(task=>[task.id,task]));
  for(const task of incoming){
    const previous=merged.get(task.id);
    if(!previous){merged.set(task.id,task);continue;}
    const diff=(task.reportRound??0)-(previous.reportRound??0);
    if(diff<0)continue;
    if(diff>0){merged.set(task.id,task);continue;}
    if(task.updatedAt<previous.updatedAt)continue;
    const ended=previous.status&&['completed','failed','cancelled'].includes(previous.status);
    if(ended&&task.status&&['queued','selecting_target','running'].includes(task.status))continue;
    if(ended&&task.updatedAt===previous.updatedAt&&!previous.resultDeliveryPending&&!previous.requiresExecutionCheck
      &&(task.resultDeliveryPending||task.requiresExecutionCheck))continue;
    // List responses omit the event log. Retain it only for this round.
    merged.set(task.id,previous.activity&&!task.activity?{...task,activity:previous.activity}:task);
  }
  return [...merged.values()].sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
}

export type StudioDraft<T> = { content: string; attachments: T[] };

/** Failure recovery is scoped to the originating draft, including newer notes. */
export function recoverTaskDraft<T extends { id: string }>(sent: StudioDraft<T>, newer?: StudioDraft<T>): StudioDraft<T> {
  return {
    content: newer?.content ? `${sent.content}\n\n${newer.content}` : sent.content,
    attachments: [...sent.attachments, ...(newer?.attachments || []).filter(item => !sent.attachments.some(original => original.id === item.id))]
  };
}
