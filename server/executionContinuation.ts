// Shared by the public view and the protected admission endpoint. Never infer
// permission from the browser. Device and project checks are server-side.
export const executionContinuationHints = {
  check:'本机操作是否结束还没确认。请保留原文件，连接原电脑和 ONE Key，核对文件和操作记录。',
  pending:'正在等原电脑补回结果。请保持 ONE Key 连接，不需要重新提交。',
  active:'本轮还在进行中，请等待本轮结束后再继续。',
  device:'请在原电脑上插入原来的 ONE Key，并从盘里打开 ONE 后继续。',
  folder:'没找到原工作文件夹。请先核对已有文件，在原电脑上重新选择原文件夹。',
  project:'对话或项目文件夹已变更。请回到原项目并核对工作文件夹。',
  conversation:'请先恢复并打开原对话，核对已有结果。',
  thread:'没有找到可接续的 Codex 会话。请先核对已有文件，如需重新开始，请在新对话中说明剩余要求。',
  round:'本轮进度已变化，请刷新并核对最新结果再继续。',
  offline:'原电脑暂时未连接，请在原电脑上重新打开 ONE 后再继续。',
  upgrade:'当前启动器不支持接续，请在原电脑上更新 ONE 启动器后再继续。',
  busy:'原电脑正在处理其他操作，请等它结束后再继续。',
} as const;
export type ExecutionContinuationIssue = keyof typeof executionContinuationHints;
export function validExecutionThread(thread:unknown):thread is string {
  // Same identifier grammar as CodexAppServer.validID. Do not trim / rewrite.
  return typeof thread==='string' && /^[a-zA-Z0-9_-]{1,200}$/.test(thread);
}
export function validExecutionFolder(folder:unknown):folder is string {
  return typeof folder==='string' && !!folder.trim() && folder.length<=4096 && !/[\x00-\x1f\x7f]/.test(folder);
}
export function continuationIssueFor(task:{
  status:string;provider?:string;providerThreadId?:string;reportRound?:number;targetName?:string;
  requiresExecutionCheck?:boolean;resultDeliveryPending?:boolean;continuationIssue?:ExecutionContinuationIssue|null;
}):ExecutionContinuationIssue|null{
  if(task.requiresExecutionCheck)return 'check';
  if(task.resultDeliveryPending)return 'pending';
  if(!['completed','failed','cancelled'].includes(task.status))return 'active';
  if(task.continuationIssue)return task.continuationIssue;
  const round=task.reportRound??0;
  if(!Number.isSafeInteger(round)||round<0||round>=Number.MAX_SAFE_INTEGER)return 'round';
  if(!validExecutionFolder(task.targetName))return 'folder';
  if(task.provider==='codex'&&!validExecutionThread(task.providerThreadId))return 'thread';
  return null;
}

/** Follow-ups have their own message. sourceMessageId stays fixed for the
 * original handoff. A late final receipt may supersede a disconnect notice. */
export function executionRoundAnchor(task:{
  id:string;sourceMessageId:string;reportRound?:number;roundReceiptMessageId?:string;
},round=task.reportRound??0) {
  const inputMessageId=round===0?task.sourceMessageId:`execution_followup_${task.id}_${round}`;
  const base=`execution_receipt_${task.id}_${round}`;
  const receipt=task.roundReceiptMessageId;
  const receiptMessageId=round===(task.reportRound??0)&&receipt?.startsWith(base+'_recovery_')&&/^[a-f0-9]{24}$/.test(receipt.slice((base+'_recovery_').length))
    ?receipt:base;
  return {inputMessageId,receiptMessageId};
}
