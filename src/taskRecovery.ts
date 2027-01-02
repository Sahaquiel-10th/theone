export type NotionVerificationView = {state:'scheduled'|'checking'|'exhausted';version:number;attempt:number;nextCheckAt?:string;deadlineAt?:string;lastReason?:'read_failed'|'mismatch'|'incomplete'|'authorization'|'stale'|'no_page'};
/** Public display fields only: never expose a server verification lease. */
export type NotionIntegrityView = {state:'pending'|'covered'|'missing'|'inconclusive';sourceBlockCount?:number;matchedBlockCount?:number;missingBlockCount?:number;missingBlockIndexes?:number[];title?:'matched'|'different'|'unavailable';reason?:string};
export type NotionReceiptView = {state:string;url?:string;error?:string;delivery?:string;writeAcknowledged?:boolean;deliveryConfirmed?:boolean;integrity?:NotionIntegrityView;recoveryInput?:'page_url';recoveredFromLink?:boolean;verification?:NotionVerificationView;comparison?:{kind:'matched'|'title_missing'|'title_changed'|'body_mismatch'|'incomplete'|'read_failed'}};
/** The server validates the operation-bound acknowledgement before publishing
 * deliveryConfirmed. A page link or a pending remote job alone is insufficient. */
export const notionDeliveryAvailable=(receipt?:NotionReceiptView)=>Boolean(receipt&&!['not_sent','rejected'].includes(receipt.delivery??'')&&(receipt.state==='verified'||receipt.deliveryConfirmed===true&&receipt.url));
export const notionVerificationActive=(receipt?:NotionReceiptView)=>Boolean(receipt&&receipt.state!=='verified'&&!['not_sent','rejected'].includes(receipt.delivery??'')&&['scheduled','checking'].includes(receipt.verification?.state??''));
export function notionVerificationPresentation(receipt:NotionReceiptView,reviewWorkflow=false){
 const verification=receipt.verification,active=notionVerificationActive(receipt);
 if(notionDeliveryAvailable(receipt)&&!reviewWorkflow){
  const integrity=receipt.integrity;
  if(integrity?.state==='missing'){
   const indexes=integrity.missingBlockIndexes?.filter(index=>Number.isInteger(index)&&index>0).slice(0,5)??[];
   const detail=indexes.length?`第 ${indexes.join('、')} 段内容在回读页面中尚未找到。`:'部分原稿内容在回读页面中尚未找到。';
   return {active:false,canVerify:true,message:`文章已保存。${detail}完整原稿可以在原对话里查看。`};
  }
  if(integrity?.title==='different')return {active:false,canVerify:true,message:'文章已保存。页面标题与原稿标题不同，完整原稿可以在原对话里查看。'};
  if(integrity?.title==='unavailable')return {active:false,canVerify:true,message:'文章已保存。本次读取没有取得页面标题，完整原稿可以在原对话里查看。'};
  if(integrity?.state==='covered')return {active:false,canVerify:false,message:'文章已保存，正文内容已检查齐全。'};
  if(active)return {active:true,canVerify:false,message:'文章已保存。后台正在检查内容完整性，你可以先看文章。'};
  if(integrity?.state==='inconclusive')return {active:false,canVerify:true,message:'文章已保存。本次暂未确认内容完整性，完整原稿可以在原对话里查看。'};
  if(receipt.state==='verified')return {active:false,canVerify:false,message:'文章已保存，正文内容已检查齐全。'};
  return {active:false,canVerify:true,message:'文章已保存。后台暂未确认内容完整性，完整原稿可以在原对话里查看。'};
 }
 if(receipt.state==='verified')return {active:false,canVerify:reviewWorkflow,message:reviewWorkflow?'Notion 正文已核对一致，其余任务步骤仍需核对。点“核对任务进度”，我会检查已有结果，不会重新执行或写入。':'Notion 保存结果已回读核对。'};
 if(receipt.delivery==='not_sent')return {active:false,canVerify:false,message:'这次保存还没有发出。请先检查 Notion 的连接和权限，再告诉我继续；不会自动重发保存请求。'};
 if(receipt.delivery==='rejected')return {active:false,canVerify:false,message:'Notion 没有接受这次保存。请先检查连接和权限，再告诉我继续；不会自动重发保存请求。'};
 if(active&&receipt.writeAcknowledged)return {active,canVerify:false,message:'已存入 Notion，正在后台核对正文。核对好后会更新结果，你可以继续聊天。'};
 if(active)return {active,canVerify:false,message:verification?.state==='checking'
  ?`正在读取 Notion 原页面，${verification.attempt>0?`进行第 ${verification.attempt} 次核对，`:''}确认刚才是否保存完整。不会重复写入，你可以继续聊天。`
  :'Notion 的保存结果还在核对中。我会自动再读同一页面，核对好后告诉你，不用重新开始。请保持 ONE Key 连接；不会重写。'};
 if(receipt.recoveryInput==='page_url'&&!receipt.url)return {active:false,canVerify:false,message:'文章已经保留，但 Notion 的保存响应没有带回页面编号，这一步已停止自动核对。需要你提供这次已保存的原页链接；ONE 会只读核对保存位置、标题和全文，不会新建或改写。'};
 if(verification?.state==='exhausted'){
  if(verification.lastReason==='authorization')return {active:false,canVerify:false,message:'卡在 Notion 连接或授权，自动核对已停下。请到“设置 → 连接与授权 → Notion”恢复连接，再告诉我继续核对；原保存请求不会重发。'};
  if(verification.lastReason==='stale')return {active:false,canVerify:false,message:'保存位置或任务要求已经变化，自动核对已停下。请直接告诉我要保留哪一版、存在哪里；我会先核对原页，不会按旧要求重写。'};
  if(verification.lastReason==='no_page'||!receipt.url)return {active:false,canVerify:false,message:'Notion 没有返回可核对的页面编号，自动核对已停下，现在不能确认保存成功。原稿和原保存位置的记录保留；这次缺少足够的保存证据，需要检查本次记录，不用反复重发任务。'};
  const difference=receipt.comparison?.kind==='title_missing'?'Notion 页面已找到，但这次没有读到标题，还不能确认保存完整。'
   :receipt.comparison?.kind==='title_changed'?'Notion 页面已找到，但标题与这次文稿不同。'
   :verification.lastReason==='mismatch'?'Notion 页面已找到，但回读内容与本次文稿还没对上，尚未确认全文保存一致。'
   :receipt.comparison?.kind==='incomplete'||verification.lastReason==='incomplete'?'Notion 页面已找到，但正文还没完整读回来，尚未确认全文保存一致。'
   :'Notion 原页暂时没能读回来，尚未确认保存结果。';
  const savedDifference=receipt.writeAcknowledged
   ?receipt.comparison?.kind==='title_changed'?'已存入 Notion，但回读标题与这次保存的标题不同。'
    :receipt.comparison?.kind==='title_missing'?'已存入 Notion，但核对时没能读到页面标题。'
    :verification.lastReason==='mismatch'?'已存入 Notion，但正文核对仍有差异。'
    :'已存入 Notion，但全文暂时没能完整读回。'
   :difference;
  if(receipt.writeAcknowledged)return {active:false,canVerify:true,message:`${savedDifference}${verification.attempt>0?`已自动核对 ${verification.attempt} 次，`:''}自动核对已停下。可以先打开文章查看，或点“再核对一次”检查正文。`};
  return {active:false,canVerify:true,message:`${difference}${verification.attempt>0?`已核对 ${verification.attempt} 次；`:''}自动核对已停下，不会自动重试。点“再核对一次”，我会只读取同一页面，不会覆盖或重复保存。`};
 }
 return {active:false,canVerify:Boolean(receipt.url),message:'Notion 保存结果还没确认。先查看原页面，必要时可以只读核对；不会重写。'};
}
export type TaskRecovery = { kind: 'retry' | 'resume' | 'review_image' | 'review_notion' | 'review_local' | 'reconciling' | 'connection' | 'input' | 'support' | 'none'; message: string;writeAcknowledged?:boolean; requestId?:string; spreadsheet?:boolean; word?:true; question?:true; modelTimeout?:true; attachment?:true; sourceJobId?: string; welcomeStep?:'manual'|'image'|'page'; };

/** An earlier unresolved write must not disappear behind a verified receipt.
 * Callers pass chronological, owner-scoped jobs; no authorization is granted here. */
export function notionReceiptForReview<T extends {notionReceipt?: NotionReceiptView}>(jobs: T[]) {
  const receipts=jobs.filter(job=>job.notionReceipt);
 return receipts.filter(job=>!notionDeliveryAvailable(job.notionReceipt)&&!['not_sent','rejected'].includes(job.notionReceipt!.delivery??'')).at(-1)
    ??receipts.filter(job=>!notionDeliveryAvailable(job.notionReceipt)).at(-1)??receipts.at(-1);
}

/** A terminal job can retain an old workflow projection after readback. This
 * exposes only the existing read-only endpoint; the server still proves every
 * checkpoint before repairing progress, and never starts another step. */
export function notionWorkflowNeedsReview(jobs:{state:string;notionReceipt?:NotionReceiptView;workflow?:{phase:string}}[]){
 const job=notionReceiptForReview(jobs);
 return Boolean(job&&['completed','failed'].includes(job.state)&&notionDeliveryAvailable(job.notionReceipt)&&job.workflow&&job.workflow.phase!=='completed');
}

/** Only offer a first start for the saved latest handoff, never for an
 * existing/uncertain execution. Server authorization remains mandatory. */
export function unstartedLocalInput<T extends {id?:string;role:string}>(
  conversationId:string,
  jobs:{state:string;inputMessageId:string;dependencyBlocked?:boolean;dependenciesReady?:boolean;waitingFor?:unknown[]}[],
  messages:T[],
  executions:{conversationId:string;sourceMessageId:string}[],
) {
  const latest=jobs.at(-1);
  if(!latest||!latest.inputMessageId||latest.state!=='prepared'||latest.dependencyBlocked||latest.dependenciesReady===false||latest.waitingFor?.length&&latest.dependenciesReady!==true)return undefined;
  if(executions.some(task=>task.conversationId===conversationId&&task.sourceMessageId===latest.inputMessageId))return undefined;
  return messages.find(message=>message.id===latest.inputMessageId&&message.role==='user');
}

/** A recovery action follows the persisted latest job, not a guessed UI state. */
export function taskRecovery(jobs: { id: string; state: string; kind?: string;failureCode?:string;verificationPending?:boolean;steps?:{effect:string;state:string;tool?:string;operation?:{execution?:string}}[];dependencyBlocked?:boolean;dependsOnOperationIds?:string[]; notionTarget?: unknown; notionReceipt?: NotionReceiptView;welcomeManual?:{document?:unknown};welcomeImageAttachmentId?:string }[]): TaskRecovery {
  const latest = jobs.at(-1);
  if (!latest) return { kind: 'none', message: '原话仍在，请核对已有结果后发送新的要求。' };
  if(latest.state==='cancelled'&&latest.dependsOnOperationIds?.length)return {kind:'none',message:'前面的任务停下后，这一项也停下了。想继续的话，在这里补充新的要求就好，不会自己重新开始。'};
  if(latest.dependencyBlocked)return {kind:'none',message:'先继续前面卡住的任务。它做好后，这一项会接着处理，不用重新交代。'};
  if (jobs.some(job => job.state === 'running')) return { kind: 'none', message: '本轮仍在处理，请查看进展或停止，暂不重复启动。' };
 if(latest.verificationPending&&(latest.state!=='completed'||!notionDeliveryAvailable(latest.notionReceipt)))return {kind:'reconciling',message:notionDeliveryAvailable(latest.notionReceipt)?'文章已保存，正在整理交付结果。':'正在整理 Notion 的保存核对结果；不用再次开始。'};
 const checking=jobs.filter(job=>!notionDeliveryAvailable(job.notionReceipt)&&notionVerificationActive(job.notionReceipt)).at(-1)?.notionReceipt;
  if(checking)return {kind:'reconciling',message:notionVerificationPresentation(checking).message,...(checking.writeAcknowledged?{writeAcknowledged:true}:{})};
  // A failed external write intentionally leaves its checkpoint unresolved.
  // Prefer the specific Notion readback path over a generic dead-end notice.
 const unresolved=jobs.filter(job=>job.notionReceipt&&!notionDeliveryAvailable(job.notionReceipt)&&!['not_sent','rejected'].includes(job.notionReceipt.delivery||'')).at(-1)?.notionReceipt;
  if(unresolved)return {kind:'review_notion',message:notionVerificationPresentation(unresolved).message,...(unresolved.writeAcknowledged?{writeAcknowledged:true}:{})};
  if(latest.steps?.some(step=>['model','artifact','external_write'].includes(step.effect)&&step.state!=='completed'&&['unknown','submitted'].includes(step.operation?.execution??'')))return {kind:'support',message:'已有操作的结果还没有确认，这一轮已暂停，不会自动重新制作。请查看已确认成果和本次记录；核对原结果后才能继续，不用反复重发要求。'};
  // This diagnostic is emitted before processing any tool in a truncated turn.
  // Only an explicitly recorded empty checkpoint list proves that no earlier
  // turn started an effect. Missing legacy records are not proof of no write.
  const truncatedBeforeTools=latest.state==='failed'&&latest.failureCode==='task_tool_instruction_incomplete'&&!latest.notionReceipt&&Array.isArray(latest.steps)&&latest.steps.length===0;
  // The current worker records a checkpoint before every effect and a receipt
  // before sending a Notion write. An explicit Key failure with both records
  // absent is admission-only, not an uncertain save. Legacy missing step lists
  // and any earlier unresolved receipt must still stay protected.
  const keyFailedBeforeTools=latest.state==='failed'&&latest.failureCode==='task_key_required'&&!latest.notionReceipt&&Array.isArray(latest.steps)&&latest.steps.length===0;
  const onlyDocumentReads=!latest.notionReceipt&&Array.isArray(latest.steps)&&latest.steps.length>0&&latest.steps.every(s=>s.tool==='read_notion_document'&&s.effect==='read');
  const knownNotWritten=latest.notionTarget&&(['not_sent','rejected'].includes(latest.notionReceipt?.delivery||'')||truncatedBeforeTools||keyFailedBeforeTools||onlyDocumentReads);
 if(latest.steps?.some(s=>s.state==='started'&&['artifact','external_write'].includes(s.effect)&&!((knownNotWritten||notionDeliveryAvailable(latest.notionReceipt))&&s.tool==='save_notion_draft')))return {kind:'support',message:'有份文件是否保存好还没确认，这一轮已暂停，不会自动重新制作。请查看已确认的成果和本次记录；核对原结果后才能继续，不用反复重发要求。'};
  if (latest.state === 'prepared') return { kind: 'review_local', message: '请先查看本机执行回执；确认已完成的修改后，再从本机执行入口继续。' };
  if (latest.state === 'completed') return { kind: 'none', message: '最新一轮已有结果，请查看结果或提出新的修改要求。' };
  if (latest.state==='queued'&&(latest.notionTarget||latest.kind==='image')) return {kind:'resume',sourceJobId:latest.id,message:'最新要求尚未开始。确认后只启动这一条，较早待办保留历史，不再执行。'};
 if (latest.notionTarget&&!knownNotWritten&&!notionDeliveryAvailable(latest.notionReceipt)) return { kind: 'review_notion', message: '本轮不会自动重复写入。请核对 Notion 原页面；需要继续时在原对话提出新的修改要求，再确认启动。' };
  if(latest.kind==='image'&&latest.welcomeManual){const welcomeStep=latest.welcomeImageAttachmentId?'page':latest.welcomeManual.document?'image':'manual';return {kind:'review_image',welcomeStep,message:welcomeStep==='manual'?'说明还没有整理好，图片尚未生成。可以从这一步继续，不重跑其他任务。':welcomeStep==='image'?'说明已经整理好了，图片还没有交付。继续时会复用说明，只补后面的步骤。':'说明和图片都在。可以继续整理网页，不会重新画图。'};}
  if (latest.kind === 'image') return { kind: 'review_image', message: '请先查看本轮图片和用量记录。确需重新生成时，在主对话明确提出“重新生成图片”，将产生新用量。' };
  if (!['queued', 'failed', 'cancelled', 'interrupted'].includes(latest.state)) return { kind: 'none', message: '请刷新原对话，查看下一步。' };
  return { kind: 'retry', sourceJobId: latest.id, message: '原话和附件仍在。重新处理只执行最新要求；较早待办保留在历史中。' };
}
