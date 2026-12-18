import {createHash} from 'node:crypto';
import type {Attachment,Conversation,Database,Message} from './types.js';
import type {EnterpriseScope as Owner} from './enterprisePolicy.js';
import type {MethodCandidate} from './personalMethodTypes.js';
import {methodBlueprint,methodOutputs,type MethodTool} from './personalMethodBlueprint.js';
import {proposalCanCheck} from './localProposal.js';
import {completedSteps,type TaskStep} from './taskSteps.js';
import {validOperationEvidence} from './operationRecovery.js';
import type {ChatOperation} from './chatOperations.js';
import type {ReportDocument} from './reportDocument.js';

type Evidence = Omit<MethodCandidate,'method'> & {instructions:string};
type FileSet = {tool:MethodTool;key:string;files:Attachment[]};
const own=(s:Owner,item:Owner)=>s.userId===item.userId&&s.workspaceId===item.workspaceId;
const hash=(parts:unknown[])=>createHash('sha256').update(JSON.stringify(parts)).digest('hex');

// A message belongs to this exact conversation. Authorization does not
// transfer via a file shared with the conversation, or an inbox notification.
function exactMessage(history:Map<string,Message|null>,id:string|undefined,role:Message['role']){
  const message=id?history.get(id):undefined;
  return message?.role===role&&message.id&&!message.rejectedSubmission?message:undefined;
}
function producedBy(file:Attachment,tool:MethodTool){
  if(file.status!=='ready'||!Number.isSafeInteger(file.size)||file.size<=0||file.welcomeGuide)return false;
  switch(tool){
    case 'oneHtml':return !!file.visualDocument&&file.mimeType==='text/html';
    case 'oneFlowchart':return !!file.visualDocument&&file.mimeType==='image/svg+xml';
    case 'oneWorkbook':return file.officeArtifact==='file'&&file.mimeType==='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'oneDocument':return file.officeArtifact==='file'&&file.mimeType==='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'oneSlides':return file.officeArtifact==='slides'&&file.mimeType==='text/html'
      ||file.officeArtifact==='file'&&file.mimeType==='application/vnd.openxmlformats-officedocument.presentationml.presentation';
  }
}

/** Only the native artifact's own completion is evidence. A planner, feature
 * or text model claiming that it produced a file cannot substitute for it. */
function deliveredFiles(step:TaskStep,op:ChatOperation,assistant:Message,files:Map<string,Attachment>):FileSet|undefined{
  if(step.effect!=='artifact'||step.scopeId!==op.id||!step.key||!Object.hasOwn(methodOutputs,step.tool))return;
  const proof=step.operation;
  if(proof!==undefined&&(!validOperationEvidence(proof)||proof.execution!=='succeeded'||
    !['verified','not_required'].includes(proof.verification)||proof.artifactRef!==undefined&&proof.artifactRef!==step.key))return;
  const tool=step.tool as MethodTool;
  const output=step.output as {status?:string;file?:{id?:string};files?:{id?:string}[]}|undefined;
  if(output?.status!=='completed'||output.file&&output.files)return;
  const list=output.file?[output.file]:output.files;
  if(!Array.isArray(list)||!list.length)return;
  const found:Attachment[]=[];
  for(const ref of list){
    const file=ref?.id&&files.get(ref.id);
    if(!file||!producedBy(file,tool)||!assistant.attachments?.some(item=>item.id===file.id)||found.includes(file))return;
    // A partial receipt on a failed run can publish a finished child before
    // binding its file.messageId. A conflicting binding is never acceptable.
    if(file.messageId!==assistant.id&&!(op.status==='failed'&&file.messageId===undefined))return;
    found.push(file);
  }
  return {tool,key:step.key,files:found};
}

function cloudCandidates(task:Conversation,op:ChatOperation,history:Map<string,Message|null>,files:Map<string,Attachment>):Evidence[]{
  const run=op.workRun;
  if(!run||run.executionMode==='local'||op.executionCancelled||run.welcomeGuide||run.welcomeManual||run.kind==='image')return [];
  const input=exactMessage(history,run.inputMessageId,'user');
  const assistant=exactMessage(history,run.resultMessageId,'assistant');
  if(!input||!assistant||!assistant.attachments?.length||op.assistantMessageId&&op.assistantMessageId!==assistant.id)return [];
  const full=op.status==='completed'&&op.assistantMessageId===assistant.id&&run.state==='completed'&&['completed','returned'].includes(run.resultOutcome??'')
    &&(!run.workflow||run.workflow.phase==='completed')&&assistant.finishReason!=='length';
  // A partial task never gets a whole-task action. We can keep an independent,
  // already delivered artifact with its own checkpoint on a partial receipt.
  const partial=['completed','failed'].includes(op.status)&&run.state==='failed'&&run.resultOutcome==='partial';
  if(!full&&!partial)return [];
  if(run.workflow&&(!own(task,run.workflow.binding)||run.workflow.binding.operationId!==op.id))return [];
  const delivered=completedSteps(run.steps??[]).map(step=>deliveredFiles(step,op,assistant,files))
    .filter((group):group is FileSet=>group!==undefined);
  if(!delivered.length)return [];
  const unique=new Set(delivered.flatMap(group=>group.files.map(file=>file.id)));
  if(full&&assistant.attachments.some(summary=>!unique.has(summary.id)))return [];
  const groups=full?[delivered]:delivered.map(group=>[group]);
  const request=run.inputContentMode==='brief'?run.instruction:input.content;
  return groups.flatMap(group=>{
    const tools=[...new Set(group.map(item=>item.tool))];
    const report=group.flatMap(item=>item.files.map(file=>file.visualDocument))
      .find((doc):doc is ReportDocument=>doc?.version===2);
    const blueprint=methodBlueprint({request,tools,report});
    if(!blueprint)return [];
    // A later status-only receipt (for example a Notion read-back) does
    // not create a new edition of an unchanged attachment.
    const version=hash(['cloud',task.userId,task.workspaceId,task.id,op.id,input.id,assistant.id,
      group.map(g=>[g.tool,g.key,g.files.map(f=>[f.id,f.createdAt,f.size])])]);
    return [{taskId:task.id,messageId:run.resultMessageId!,version,deliveredAt:assistant.createdAt,...blueprint,...(partial?{part:true}:{} )}];
  });
}

/** Private server function. The caller has verified active membership. The
 * save path resolves this again inside its mutation; no client blueprint,
 * previous consent, cost, path or material is carried into a saved method. */
export function deliveryEvidence(db:Database,s:Owner,task:Conversation):Evidence[]{
  if(!own(s,task)||task.coordinatorMain)return [];
  const history=new Map<string,Message|null>();
  for(const message of task.messages)if(message.id)history.set(message.id,history.has(message.id)?null:message);
  const files=new Map(db.attachments.filter(f=>own(s,f)&&f.conversationId===task.id).map(file=>[file.id,file]));
  const results=(db.chatOperations??[]).flatMap(op=>own(s,op)&&op.conversationId===task.id
    ?cloudCandidates(task,op,history,files):[]);
  for(const local of db.executionTasks??[]){
    const proposal=local.proposal;
    if(!own(s,local)||local.conversationId!==task.id||local.provider!=='codex'||!proposal)continue;
    const input=exactMessage(history,local.sourceMessageId,'user');
    if(!input)continue;
    for(const check of proposal.checks){
      if(!Number.isSafeInteger(check.round)||check.round<0||check.round>(local.reportRound??0)
          ||check.messageId!==`execution_proposal_${local.id}_${check.round}`
          ||!/^[a-f0-9]{64}$/.test(check.digest)||!check.title.trim()||!check.checkedAt
          ||!/^ONE-提案-[a-f0-9]{16}\.html$/.test(check.path))continue;
      // Only server-verified delivery history survives a later round. A
      // terminal message by itself, including a "completed" exit, never does.
      if(check.round===(local.reportRound??0)&&(!proposalCanCheck(local)||proposal.path!==check.path))continue;
      const assistant=exactMessage(history,check.messageId,'assistant');
      if(!assistant?.content.trim()||assistant.createdAt!==check.checkedAt)continue;
      const edits=(db.executionEvents??[]).filter(event=>own(s,event)&&event.taskId===local.id
          &&event.kind==='user_message'&&event.round!==undefined&&event.round>0&&event.round<=check.round)
        .sort((a,b)=>a.round!-b.round!);
      const request=[input.content,...edits.map(event=>event.text)].join('\n');
      const blueprint=methodBlueprint({request,local:true,tools:['oneHtml']});
      if(!blueprint)continue;
      const version=hash(['local',s.userId,s.workspaceId,task.id,local.id,input.id,check.messageId,check.round,check.digest]);
      results.push({taskId:task.id,messageId:check.messageId,version,deliveredAt:check.checkedAt,...blueprint});
    }
  }
  return results;
}
