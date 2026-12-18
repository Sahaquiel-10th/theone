import {randomUUID} from 'node:crypto';
import type {Database,ExecutionTask} from './types.js';
import {executionAnswerMissing,executionExplicitlyUnfinished} from './executionResultState.js';

export type ProposalCheck={round:number;path:string;title:string;digest:string;checkedAt:string;messageId:string;amountGroups:number};
export type LocalProposal={source?:{id:string;binding:string};round:number;path:string;checks:ProposalCheck[];issue?:string};
export type ProposalOwner={userId:string;workspaceId:string;deviceId:string;installationId?:string};
export function newProposal(round=0,previous?:LocalProposal):LocalProposal{
  return {round,path:`ONE-提案-${randomUUID().replaceAll('-','').slice(0,16)}.html`,checks:previous?.checks??[]};
}
export function proposalRequirements(proposal:LocalProposal){
 return [
  '本轮只在授权工作文件夹新建一份独立静态 HTML。文件名严格使用 '+proposal.path+'。用仅新建模式，若重名则停止并说明。不要改动旧稿，不外发，不上传，不创建其他文件。',
  '先看本次材料与明确指定的样稿，按收件人要做的决定安排阅读顺序。请自行设计版式，用业务内容支撑视觉。根据实际内容选择空间图、对照表、批注或时间图等恰当表达，避免重复套用相同的卡片和结构。用户指定的版式、语气和已确认的业务边界优先。',
  '文件须为完整 UTF-8 HTML，低于 2 MB。要有明确 title、h1 和 viewport。样式、必要图形内联，禁止脚本、表单、外部资源和外链，页内锚点必须可用。为打印编写 @media print。确保在 320、390、1280 像素下不横向溢出，重要信息无需点击即可读。',
  '金额依据仅限本次报价，缺项标待确认。凡有合计，给每组父容器加 data-one-total="合计的整数分"，分项金额节点写 data-one-cents="整数分"，合计金额节点写 data-one-sum。每个金额节点只显示对应的人民币元数，可含 ¥ 和千分位。不同方案不要相加。无金额时不要编造。',
  '写完原地回读，比对标题、文件位置、金额、跳转和布局。仅在本轮允许的新文件内修整，前轮成果保留。若缺少必要资料则暂停，说明缺什么，不制作占位成品。最终回复简述标题、文件名、关键结论与仍需用户核实的事实，不要把已写入当成已交付。'
 ].join('\n');
}
export function currentCheck(task:ExecutionTask){
 const p=task.proposal;
 return p&&p.round===(task.reportRound??0)?p.checks.find(c=>c.round===p.round&&c.path===p.path):undefined;
}
export function proposalReceiptId(task:ExecutionTask){
 return task.terminalReceipt?.round===(task.reportRound??0)&&task.terminalReceipt.receiptMessageId||`execution_receipt_${task.id}_${task.reportRound??0}`;
}
export function proposalCanCheck(task:ExecutionTask){
 const r=task.reportRound??0;
 return !!task.proposal&&task.proposal.round===r&&/^ONE-提案-[a-f0-9]{16}\.html$/.test(task.proposal.path)
   &&task.provider==='codex'&&task.status==='completed'&&!!task.targetName&&!!task.installationId
   &&!task.executionSafetyHold&&!task.transportInterruption&&!!task.terminalReceipt
   &&task.deliveryAttempt?.id===task.terminalReceipt.attemptId&&task.deliveryAttempt.round===r&&task.terminalReceipt.round===r
   &&task.terminalReceipt.disposition==='accepted'&&task.terminalReceipt.outcome==='completed'
   &&!executionAnswerMissing(task.finalResponse)&&!executionExplicitlyUnfinished(task.finalResponse);
}
export function proposalView(task:ExecutionTask,scope?:ProposalOwner){
 const p=task.proposal;
 if(!p||!scope||task.workspaceId!==scope.workspaceId||task.userId!==scope.userId||p.round!==(task.reportRound??0))return;
 const check=currentCheck(task);
 const sameDevice=!!task.installationId&&task.deviceId===scope.deviceId&&task.installationId===scope.installationId;
 return {round:p.round,path:p.path,sameDevice,canCheck:sameDevice&&proposalCanCheck(task),
    messageId:check?.messageId??proposalReceiptId(task),title:check?.title,checkedAt:check?.checkedAt,
    amountGroups:check?.amountGroups,issue:p.issue};
}
export type ProposalEvidence={title:string;digest:string;amountGroups:number};
export function parseProposalEvidence(raw:string,path:string):ProposalEvidence|undefined{
 if(raw.length>4096)return;
 let evidence;
 try{evidence=JSON.parse(raw);}catch{return;}
 if(!evidence||evidence.path!==path||typeof evidence.title!=='string'||!evidence.title.trim()||evidence.title.length>120
   ||/[\x00-\x1f\x7f<>\[\]\u202a-\u202e]/.test(evidence.title)||typeof evidence.digest!=='string'||!/^[a-f0-9]{64}$/.test(evidence.digest)
   ||evidence.print!==true||evidence.links!==true||evidence.layout!==true
   ||!Number.isSafeInteger(evidence.amountGroups)||evidence.amountGroups<0||evidence.amountGroups>200)return;
 return {title:evidence.title.trim(),digest:evidence.digest,amountGroups:evidence.amountGroups};
}
export function proposalTask(db:Database,scope:ProposalOwner,id:string,round:unknown){
 if(!Number.isSafeInteger(round)||!scope.installationId||
    !db.users.some(u=>u.id===scope.userId&&u.enabled)||
    !db.workspaces.some(w=>w.id===scope.workspaceId&&w.status==='active')||
    !db.workspaceMembers.some(m=>m.userId===scope.userId&&m.workspaceId===scope.workspaceId&&m.status!=='disabled')||
    !db.oneKeyDevices.some(d=>d.workspaceId===scope.workspaceId&&d.userId===scope.userId&&d.id===scope.deviceId&&d.status==='active'))return;
 const t=db.executionTasks.find(t=>t.id===id&&t.deviceId===scope.deviceId&&t.installationId===scope.installationId
    &&t.userId===scope.userId&&t.workspaceId===scope.workspaceId&&(t.reportRound??0)===round);
 if(!t||!proposalCanCheck(t))return;
 const c=db.conversations.find(c=>c.userId===scope.userId&&c.workspaceId===scope.workspaceId&&c.id===t.conversationId);
 if(!c||!c.messages.some(m=>m.id===proposalReceiptId(t)&&m.role==='assistant'))return;
 return t;
}
export function proposalMatches(before:ExecutionTask,after:ExecutionTask){
 return before.terminalReceipt?.id===after.terminalReceipt?.id&&before.terminalReceipt?.hash===after.terminalReceipt?.hash
   &&before.targetName===after.targetName&&before.proposal?.path===after.proposal?.path&&before.providerThreadId===after.providerThreadId;
}
export function recordProposalCheck(db:Database,scope:ProposalOwner,before:ExecutionTask,evidence:ProposalEvidence){
 const t=proposalTask(db,scope,before.id,before.reportRound??0);
 if(!t?.proposal||!proposalMatches(before,t))return;
 const check=currentCheck(t);
 if(check)return check.digest===evidence.digest?check:undefined;
 const p=t.proposal, checkedAt=new Date().toISOString(), messageId=`execution_proposal_${t.id}_${p.round}`;
 const c=db.conversations.find(c=>c.id===t.conversationId&&c.userId===scope.userId&&c.workspaceId===scope.workspaceId)!;
 if(c.messages.some(m=>m.id===messageId))return;
 const receipt={...evidence,path:p.path,round:p.round,checkedAt,messageId};
 const content=`《${receipt.title}》已在原电脑核对，可以打开。\n文件位置为原项目文件夹里的 ${p.path}。\n已检查窄屏、桌面、打印预览和页内跳转。${receipt.amountGroups?'已核对 '+receipt.amountGroups+' 组分项和合计。':'没有可自动核算的分项合计。'}报价依据和业务事实请对照原材料确认。`;
 const message={id:messageId,role:'assistant' as const,content,createdAt:checkedAt};
 c.messages.push(message);c.updatedAt=checkedAt;
 db.messages.push({...message,workspaceId:scope.workspaceId,userId:scope.userId,conversationId:c.id});
 p.checks.push(receipt);p.issue=undefined;
 t.updatedAt=checkedAt;t.reportedToCoordinatorAt=undefined;t.reportedRound=undefined;t.reportMessageId=undefined;t.noticeReadRound=undefined;
 return receipt;
}
