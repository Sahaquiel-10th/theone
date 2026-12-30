import type {Transfer} from './TaskTransferRail';

export type TaskFollowUp = {
  id:string;
  taskId:string;
  title:string;
  state:'failed'|'interrupted'|'partial'|'needs_input';
  read:boolean;
  reported:boolean;
  reportMessageId?:string;
  recovery?:Transfer['recovery'];
  workflow?:Transfer['workflow'];
  updatedAt:string;
  disposition:'active'|'shelved';
};
export type FollowUpChoice=TaskFollowUp['disposition']|'closed';

/** The receipt, not its wording, determines which round is actionable.
 * Ordinary unread completions and unrelated jobs keep their normal lifecycle. */
export function withTaskFollowUps(transfers:Transfer[],followUps:TaskFollowUp[]=[]):Transfer[] {
  const byTask=new Map(followUps.map(item=>[item.taskId,item]));
  const rest=transfers.filter(item=>item.reportable===false||!byTask.has(item.taskId));
  return [...followUps.filter(item=>item.disposition==='active').map(item=>({
    ...item,followUp:true,reportable:true,outcome:item.state,
  })),...rest];
}

export function followUpLabel(state:TaskFollowUp['state']){
  switch(state){
    case 'needs_input':return '等你补充';
    case 'partial':return '有部分结果';
    case 'interrupted':return '等你核对';
    case 'failed':return '还没完成';
  }
}

export type ReminderTarget={taskId:string;receiptId:string};
export type ReminderReceipt={message:string;problem?:boolean};
type ShelveResult={shelved:ReminderTarget[];skipped:number;unconfirmed:number};

/** Capture every pending row, including the ones beyond the rail's preview.
 * A running task, ordinary unread result or unconfirmed animation never counts. */
export function reminderTargets(rows:Transfer[]):ReminderTarget[]{
  return rows.filter(row=>row.followUp&&row.reportable!==false&&['failed','interrupted','needs_input','partial'].includes(row.state))
    .map(({taskId,id})=>({taskId,receiptId:id}));
}

function confirmedTargets(value:unknown,batch:ReminderTarget[]):ReminderTarget[]|undefined {
  const result=value as {ok?:boolean;shelved?:ReminderTarget[];skipped?:number}|undefined;
  if(result?.ok!==true||!Array.isArray(result.shelved)||result.shelved.length>batch.length||
      result.skipped!==batch.length-result.shelved.length)return;
  const pending=new Map(batch.map(item=>[item.taskId,item.receiptId]));
  for(const item of result.shelved){
    if(!item?.receiptId||pending.get(item.taskId)!==item.receiptId)return;
    pending.delete(item.taskId);
  }
  return result.shelved;
}

/** The server accepts up to 100 exact pairs per mutation. A lost response is
 * ambiguous, so stop there and reconcile rather than retrying a changed list. */
export async function shelveCapturedReminders(targets:ReminderTarget[],post:(batch:ReminderTarget[])=>Promise<unknown>):Promise<ShelveResult>{
  const shelved:ReminderTarget[]=[];
  let skipped=0;
  for(let i=0;i<targets.length;i+=100){
    const batch=targets.slice(i,i+100);
    let confirmed:ReminderTarget[]|undefined;
    try{confirmed=confirmedTargets(await post(batch),batch);}catch{break;}
    if(!confirmed)break;
    shelved.push(...confirmed);
    skipped+=batch.length-confirmed.length;
  }
  return {shelved,skipped,unconfirmed:targets.length-shelved.length-skipped};
}

export function applyShelvedReminders(rows:TaskFollowUp[],confirmed:ReminderTarget[]):TaskFollowUp[]{
  const byTask=new Map(confirmed.map(row=>[row.taskId,row.receiptId]));
  return rows.map(row=>byTask.get(row.taskId)===row.id?{...row,read:true,disposition:'shelved'}:row);
}

export function reminderFeedback({shelved,skipped,unconfirmed}:ShelveResult):ReminderReceipt{
  const parts=[];
  if(shelved.length)parts.push(`已收起 ${shelved.length} 条提醒，原对话保留。`);
  if(skipped)parts.push(`${skipped} 条状态有变，未收起。`);
  if(unconfirmed)parts.push(`${unconfirmed} 条还没确认，请在原对话核对后再试。`);
  else if(shelved.length)parts.push('进度和结果仍在原对话里。');
  return {message:parts.join(''),problem:skipped+unconfirmed>0};
}
