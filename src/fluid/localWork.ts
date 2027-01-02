import {executionNeedsReview} from '../executionReview';
import {executionRoundAnchor} from '../executionRecovery';

type Round = {
  id:string;workspaceId:string;userId:string;conversationId:string;
  status:string;reportRound?:number;sourceMessageId:string;roundInputMessageId?:string;
  startedAt?:string;createdAt:string;updatedAt:string;
  requiresExecutionCheck?:boolean;resultDeliveryPending?:boolean;blocksCurrentDevice?:boolean;
  finalResponse?:string;lastError?:string;proposal?:{checkedAt?:string};
  activity?:{taskId:string;round?:number;kind:string;createdAt:string;text?:string}[];
};

// Only a live operation, one we watched, or a pending question can own the
// lower panel. Selecting an old conversation must never replay its completion.
export function localWorkOwner<T extends Round>(tasks:T[],scope:{userId:string;workspaceId:string},
  watchedId:string,waiting?:{id:string;round:number}){
  const own=tasks.filter(t=>t.workspaceId===scope.workspaceId&&t.userId===scope.userId);
  const live=(t:T)=>['queued','selecting_target','running'].includes(t.status);
  const current=own.filter(t=>live(t)&&t.blocksCurrentDevice!==false);
  return current.find(t=>t.id===watchedId)??current[0]??
    own.find(t=>t.blocksCurrentDevice&&(t.requiresExecutionCheck||t.resultDeliveryPending))??
    own.find(t=>t.id===watchedId&&!live(t))??
    own.find(t=>t.id===waiting?.id&&(t.reportRound??0)===waiting.round);
}

// A grant, queued turn or existing provider thread is not evidence of a start.
// Resumes get a distinct input anchor and the launcher reports a new startedAt.
function hasStarted(task:Round){
  const round=task.reportRound??0;
  if(task.status!=='running'||!task.startedAt||!Number.isSafeInteger(round)||round<0)return false;
  const started=Date.parse(task.startedAt);
  if(!(started>=Date.parse(task.createdAt)&&started<=Date.parse(task.updatedAt)))return false;
  if(round>0&&task.roundInputMessageId!==executionRoundAnchor(task).inputMessageId)return false;
  return !task.activity?.some(e=>e.taskId===task.id&&(e.round??0)===round&&e.kind==='user_message'&&Date.parse(e.createdAt)>started);
}

export function localWorkView(task:Round,waiting?:{id:string;round:number}){
  const round=task.reportRound??0;
  const key=JSON.stringify([task.workspaceId,task.userId,task.id,round]);
  const view=(text:string,active=false,reveal=false)=>({key,text,active,reveal});
  if(task.requiresExecutionCheck)return view('还没确认文件有没有改动。请回到对话核对，先别重复发送。',true);
  if(task.resultDeliveryPending)return view(task.status==='cancelled'?'已请求停止，正在等电脑确认。':'正在等电脑发回结果，请先别重复发送。',true);
  if(task.status==='selecting_target'){
    // macOS also sends this status when silently checking a saved folder.
    const needsChoice=task.activity?.some(e=>e.taskId===task.id&&(e.round??0)===round&&e.kind==='status'&&e.text==='请在电脑上选择工作文件夹');
    return needsChoice?view('请在电脑弹出的窗口里选一个文件夹，选好后我会继续。',true,true):
      view('正在确认工作文件夹。如果电脑弹出选择窗口，请选好文件夹。',true);
  }
  if(task.status==='queued'||task.status==='running'){
    if(!hasStarted(task))return view('正在等这台电脑开始工作。',true);
    const change=task.activity?.some(e=>e.taskId===task.id&&(e.round??0)===round&&e.kind==='file_change');
    return view(change?'正在处理文件。':'我已开始处理。你可以切到其他对话，结果会发回原对话。',true,true);
  }
  if(task.status==='cancelled')return view('这次工作已停止。可以回到对话查看已做的部分。');
  if(executionNeedsReview(task))return view('这次有些内容还需要核对。请回到对话查看。');
  if(task.status==='failed')return view('这次没做完。回到对话查看原因和下一步。');
  if(task.status==='completed'){
    if(task.id===waiting?.id&&round===waiting.round)return view('还需要你补充信息，请回到对话告诉我。',true);
    if(task.proposal&&!task.proposal.checkedAt)return view('网页还没核对。请回到对话检查文件和效果。',true);
    return view('这轮已经结束，可以回到对话查看结果。');
  }
  return view('还没拿到最新进展，请回到对话查看。');
}

// Match the receipt to this user and this exact round before offering a link.
// A conversation can be moved, archived, or resumed between two polls.
export function projectWorkNotice(
  notice:{id:string;taskId?:string;read?:boolean;conversationId:string;outcome:string},
  tasks:Round[],scope:{workspaceId:string;userId:string},visibleChat:string,
  chat?:{id:string;archived:boolean;folderId?:string},waiting?:{id:string;round:number}
){
  if(notice.read||!notice.taskId||!chat?.folderId||chat.archived||chat.id!==notice.conversationId||chat.id===visibleChat)return;
  const task=tasks.find(t=>t.id===notice.taskId&&t.conversationId===chat.id&&
    t.workspaceId===scope.workspaceId&&t.userId===scope.userId);
  if(!task||task.status!==notice.outcome||task.requiresExecutionCheck||task.resultDeliveryPending||
    notice.id!==task.id+':'+task.updatedAt)return;
  if(task.status==='cancelled')return '已停止，查看进度';
  if(executionNeedsReview(task))return '查看并核对结果';
  if(task.status==='failed')return '没做完，查看原因';
  if(task.status!=='completed')return;
  if(task.id===waiting?.id&&(task.reportRound??0)===waiting.round)return '需要你补充信息';
  if(task.proposal&&!task.proposal.checkedAt)return '查看并核对网页';
  return '查看结果';
}
