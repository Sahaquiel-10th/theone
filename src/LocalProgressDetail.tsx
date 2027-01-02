import {ArrowUpRight,Check,CircleAlert,Folder,Square} from 'lucide-react';
import {executionNeedsReview} from './executionReview';
import {localWorkView} from './fluid/localWork';
import './local-progress-detail.css';

type Work=Parameters<typeof localWorkView>[0];
type Event=NonNullable<Work['activity']>[number]&{userId?:string;workspaceId?:string};
type Props={
  task:Work;
  progress:ReturnType<typeof localWorkView>;
  label?:string;
  stopping?:boolean;
  onOpen?:()=>void;
  onStop?:(button:HTMLButtonElement)=>void;
  onFolder?:()=>void;
};

// The launcher reports observations, not a list of future steps. Never put a
// command, file path, message, tool result or arbitrary status into the bubble.
function observation(event:Event):{done?:string;now?:string;issue?:boolean}|undefined{
  const text=event.text??'';
  if(event.kind==='error')return {now:'这一步遇到问题，正在等电脑确认。',issue:true};
  if(event.kind==='command'){
    if(text.startsWith('工具返回：'))return {done:'已收到工具回复'};
    return {now:'正在使用工具'};
  }
  if(event.kind==='file_change'){
    // On Windows this is a request. On Mac even a failed edit can emit this event.
    if(text.startsWith('请求写入：'))return {now:'正在请求保存文件'};
    if(text.startsWith('请求修改：'))return {now:'正在请求修改文件'};
    return {now:'正在处理文件'};
  }
  if(event.kind==='message')return {now:'已收到回复，正在等最终结果'};
  if(event.kind!=='status')return;
  if(/^(开始执行|继续执行) · 工作位置：|^ONE Local Agent 已连接：/.test(text))return {done:'已连接项目文件夹'};
  if(text==='Codex 会话已建立')return {done:'已连接 Codex'};
  if(text==='正在整理内容')return {now:'正在整理内容'};
  if(text.startsWith('正在查看：'))return {now:'正在查看文件夹'};
  if(text.startsWith('正在读取：'))return {now:'正在读取文件'};
  if(text.startsWith('正在搜索：'))return {now:'正在查找内容'};
  if(text.startsWith('工具返回 · ')){
    if(/^工具返回 · \w+\n错误：/.test(text))return {now:'这一步遇到问题，正在等电脑确认。',issue:true};
    if(text.startsWith('工具返回 · read_file\n'))return {done:'已收到文件内容'};
    if(text.startsWith('工具返回 · list_files\n'))return {done:'已收到文件列表'};
    if(text.startsWith('工具返回 · search_text\n'))return {done:'已收到搜索结果'};
    return {done:'已收到工具回复'};
  }
}

function currentWork(task:Work){
  const start=Date.parse(task.startedAt??''),end=Date.parse(task.updatedAt);
  const sameRound=(event:Event)=>{
    const time=Date.parse(event.createdAt);
    return event.taskId===task.id&&(event.round??0)===(task.reportRound??0)
      &&(event.workspaceId===undefined||event.workspaceId===task.workspaceId)
      &&(event.userId===undefined||event.userId===task.userId)
      &&time>=start&&time<=end;
  };
  const done:string[]=[];
  let latest:ReturnType<typeof observation>;
  // Events arrive in chronological order. Keep the latest distinct milestones
  // only; neither a pending request nor a streamed message is proof of success.
  for(const event of task.activity??[]){
    if(!sameRound(event))continue;
    const step=observation(event);
    if(!step)continue;
    latest=step;
    if(step.done&&!done.includes(step.done))done.push(step.done);
  }
  return {steps:done.slice(-2),text:latest?.now??'正在处理你的要求',issue:latest?.issue};
}

export function LocalProgressDetail({task,progress,label,stopping,onStop,onOpen,onFolder}:Props){
  const current=localWorkView(task);
  if(current.key!==progress.key||!Number.isSafeInteger(task.reportRound??0)||(task.reportRound??0)<0)return null;
  const pending=!!(task.requiresExecutionCheck||task.resultDeliveryPending);
  const live=['queued','selecting_target','running'].includes(task.status)&&!pending;
  if(live&&task.blocksCurrentDevice===false)return null;
  const work=task.status==='running'&&live&&current.reveal&&!stopping?currentWork(task):undefined;
  const text=live&&stopping?'已请求停止，正在等电脑确认。':work?.text??progress.text;
  const issue=work?.issue||task.requiresExecutionCheck||task.status==='failed'||executionNeedsReview(task)
    ||(task.status==='completed'&&progress.active&&!task.resultDeliveryPending);
  const Icon=issue?CircleAlert:task.status==='completed'&&!pending?Check:task.status==='cancelled'&&!pending?Square:null;
  const stop=onStop&&live&&!stopping;
  const folder=onFolder&&!(stop&&onOpen);
  return <div className="one-progress-detail">
    {label&&<div className="one-progress-label" title={label}>{label}</div>}
    {!!work?.steps.length&&<ol aria-label="本轮已完成的步骤">
      {work.steps.map(step=><li key={step}><Check size={13} aria-hidden/>{step}</li>)}
    </ol>}
    <div role="status" className="one-progress-now">
      {Icon?<Icon size={14} aria-hidden/>:<i aria-hidden/>}
      <span>{text}</span>
    </div>
    {(onOpen||folder||stop)&&<div className="one-progress-actions">
      {onOpen&&<button type="button" onClick={onOpen}>回到对话<ArrowUpRight size={13} aria-hidden/></button>}
      {folder&&<button type="button" onClick={onFolder}><Folder size={13} aria-hidden/>项目文件夹</button>}
      {stop&&<button type="button" onClick={event=>onStop(event.currentTarget)}><Square size={11} aria-hidden/>停止工作</button>}
    </div>}
  </div>;
}
