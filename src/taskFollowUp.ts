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
