import type {TaskRecovery} from './taskRecovery';

/** Hide only the file chip for the very same image already shown in the message. */
export function remainingResultAttachments<T extends { id: string }>(attachments: T[] | undefined, imageUrl: string | undefined): T[] {
  return (attachments ?? []).filter(file => imageUrl !== `/api/attachments/${encodeURIComponent(file.id)}/content`);
}

/** The failed workflow can also store the exact same report as its assistant
 * message. Only collapse that receipt when it has a matching recovery panel. */
export function timeoutReceipt(job:{id:string;state:string;resultOutcome?:string;resultMessageId?:string;userReport?:string},recovery?:TaskRecovery){
  if(!recovery?.modelTimeout||!['support','retry'].includes(recovery.kind)||recovery.sourceJobId!==job.id||
    !recovery.requestId||!job.resultMessageId||!job.userReport?.trim()||job.state!=='failed'||job.resultOutcome!=='failed')return;
  return {id:job.resultMessageId,requestId:recovery.requestId,report:job.userReport};
}

export function matchesTimeoutReceipt(message:{id?:string;role:string;content:string;requestId?:string;finishReason?:string;rejectedSubmission?:unknown},
  receipt:ReturnType<typeof timeoutReceipt>){
  return !!receipt&&message.role==='assistant'&&message.id===receipt.id&&message.requestId===receipt.requestId&&
    message.finishReason==='stop'&&!message.rejectedSubmission&&message.content===receipt.report;
}
