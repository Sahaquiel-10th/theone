import type {ExecutionUsageSummary} from '../server/executionUsage';
export type {ExecutionUsageSummary};

type LocalTask={
  provider:'codex'|'local_agent';
  status:string;
  startedAt?:string;
  activity?:{kind:string;text:string}[];
  executionUsage?:ExecutionUsageSummary;
};

/** The launcher sets startedAt after the process starts. A selected tool,
 * an old thread or a work folder is not proof of a running process. */
export function codexRunning(task?:LocalTask|null){
  return task?.provider==='codex' && task.status==='running' && !!task.startedAt && Number.isFinite(Date.parse(task.startedAt));
}

export function codexProgress(task?:LocalTask|null){
  if(task?.activity?.some(event=>['command','file_change','message','error'].includes(event.kind)))return;
  return codexRunning(task) ? 'ONE 要调用 Codex 了哟' : undefined;
}

const power=(micros:number)=>(micros/1_000_000).toFixed(6).replace(/\.?0+$/,'')+' 电力';

function usageLabel(usage?:ExecutionUsageSummary){
  if(!usage)return '暂无可核实的记录';
  const labels:string[]=[];
  if(usage.settledMicros!==undefined)labels.push('已结算 '+power(usage.settledMicros));
  if(usage.pending)labels.push(usage.pending+' 次结算中');
  if(usage.reviewing||usage.unknown)labels.push((usage.reviewing+usage.unknown)+' 次待核对');
  if(!labels.length&&usage.released)labels.push('已核对调用未扣费');
  return labels.join('，')||'暂无可核实的记录';
}

/** Counts and amounts include only this task's preparation and local rounds.
 * Never present a missing link to a historical charge as zero power. */
export function ExecutionUsage({task}:{task:LocalTask}){
  const usage=task.executionUsage;
  const codex=task.provider==='codex';
  const help='个人账号可到「会员与额度 → 使用记录」查看，公司账号请联系管理员。';
  return <details className="execution-step-history execution-usage">
    <summary>本机用量 · {usageLabel(usage)}</summary>
    {usage?<div>
      <p>只统计这件事可核实的本机用量，含后续修改，不含其他对话和调度。</p>
      {usage.preparationCalls>0?<p>整理执行要求 {usage.preparationCalls} 次</p>:null}
      {usage.executionCalls>0?<p>{codex?'Codex':'本机文件工具'}调用模型 {usage.executionCalls} 次</p>:null}
      {codex&&usage.gatewayThisRound?<p>本轮 Codex 通过 ONE 计费。{usage.roundModelNames?.length?'本轮使用 '+usage.roundModelNames.join('、')+'。':''}</p>:null}
      {usage.released>0?<p>{usage.released} 次调用未扣费。</p>:null}
      {usage.reservedMicros?<p>暂时预留 {power(usage.reservedMicros)}，未计入已结算金额。</p>:null}
      {usage.reviewing||usage.unknown?<p>用量待核对，不用重新执行任务。{help}</p>:null}
      {(!usage.preparationCalls||codex&&!usage.executionCalls)?<p>未匹配到的调用不计入这里的金额。</p>:null}
    </div>:<p>暂时无法把用量对应到这件事。{help}</p>}
  </details>;
}
