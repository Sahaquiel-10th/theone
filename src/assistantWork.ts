import type {Transfer} from './TaskTransferRail';

/** Coordinator work and the local execution may be two views of one job.
 * Every count here links to an entry in the existing activity panel. */
export function assistantWork(tasks:readonly Transfer[]){
  const active=new Set<string>(),waiting=new Set<string>(),check=new Set<string>();
  for(const task of tasks){
    if(task.followUp||task.state==='selecting_target'||task.state==='prepared_local'||task.state==='paused'){
      check.add(task.taskId);
    }else if(task.state==='running'||task.state==='reconciling'){
      active.add(task.taskId);
    }else if(task.state==='queued'||task.state==='waiting'){
      waiting.add(task.taskId);
    }
  }
  for(const id of check){active.delete(id);waiting.delete(id);}
  for(const id of active)waiting.delete(id);
  const running=active.size,queued=waiting.size;
  const label=[running&&running+' 件进行中',queued&&queued+' 件等待中'].filter(Boolean).join(' · ');
  return {running,queued,label};
}
