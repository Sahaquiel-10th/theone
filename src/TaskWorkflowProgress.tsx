import {taskWorkflowView,type TaskWorkflowView} from './taskWorkflowView';

type WorkflowView = NonNullable<ReturnType<typeof taskWorkflowView>>;
type Recovery = TaskWorkflowView['steps'][number]['recovery'];

function recoveryLabel(recovery:Recovery) {
 if (!recovery) return;
 if (recovery.state==='exhausted') return '已停止自动重试';
 const attempt = recovery.attempt && Number.isSafeInteger(recovery.attempt) && recovery.attempt>0 ? `第 ${recovery.attempt} 次` : '';
 if (recovery.state==='checking') return `正在进行${attempt}重试`;
 if (recovery.state!=='scheduled') return;
 const next = Date.parse(recovery.nextRetryAt??'');
 const time = Number.isFinite(next) ? new Date(next).toLocaleTimeString('zh-CN',{hour12:false}) : '';
 return `${time?`计划于 ${time} `:'等待'}${attempt}重试`;
}

/** Share the reviewed step projection between the conversation and legacy
 * detail view. Recovery metadata is never spread into the DOM. */
export function WorkflowSteps({view,workflow}:{view:WorkflowView;workflow?:TaskWorkflowView}){
 return <>
  <ol style={{fontSize:'inherit'}}>{view.steps.map((step,index)=>{
   const recovery = step.recovering || step.state==='failed'
    ? recoveryLabel(workflow?.steps.find(source=>source?.id===step.id)?.recovery) : undefined;
   return <li key={`${step.id}:${index}`}>
    <strong>{step.title}</strong> <span>{step.label}</span>
    {step.summary?<p>{step.summary}</p>:null}
    {recovery?<p>{recovery}</p>:null}
   </li>;
  })}</ol>
  {view.next?<p>下一步：{view.next}</p>:null}
 </>;
}

/** Native disclosure retains its open/closed state as refreshed props arrive.
 * This view has no API, acknowledgement, retry or per-step start action. */
export function TaskWorkflowProgress({workflow}:{workflow?:TaskWorkflowView}){
 const view=taskWorkflowView(workflow);
 if(!view)return null;
 return <details className="execution-step-history task-workflow" aria-label="任务处理步骤">
  <summary style={{fontSize:'inherit',color:'inherit'}}><strong>处理步骤</strong><span role="status"> · 已完成 {view.completed}/{view.total}{view.current?` · ${view.current}`:''}</span></summary>
  <WorkflowSteps view={view} workflow={workflow}/>
 </details>;
}
