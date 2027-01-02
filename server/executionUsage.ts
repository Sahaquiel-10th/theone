import type { Database, ExecutionTask, ModelUsageRecord } from './types.js';

type Owner = Pick<ExecutionTask,'userId'|'workspaceId'>;

/** Aggregate only server-bound usage. A task can have many calls and follow-up
 * rounds. A conversation, budget, timestamp or request ID is not a task ID. */
export type ExecutionUsageSummary = {
  preparationCalls: number;
  executionCalls: number;
  pending: number;
  reviewing: number;
  released: number;
  unknown: number;
  settledMicros?: number;
  reservedMicros?: number;
  gatewayThisRound: boolean;
  roundModelNames?: string[];
};

function amount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function total(previous: number | undefined, addition: number | undefined){
  if(!amount(addition)) return;
  const value=(previous ?? 0)+addition;
  return amount(value) ? value : undefined;
}

function add(summary:ExecutionUsageSummary, row:ModelUsageRecord){
  switch(row.status){
    case 'pending':
    case 'needs_review': {
      if(row.status==='pending')summary.pending++;
      else summary.reviewing++;
      // Never add a hold to the settled amount, even if the task completed.
      const sum=total(summary.reservedMicros,row.reservedMicros);
      if(sum!==undefined)summary.reservedMicros=sum;
      break;
    }
    case 'success': {
      const sum=total(summary.settledMicros,row.chargedMicros);
      if(sum===undefined)summary.unknown++;
      else summary.settledMicros=sum;
      break;
    }
    case 'failed':
    case 'waived':
      if(row.chargedMicros===0&&!row.reservedMicros)summary.released++;
      else summary.unknown++;
      break;
    default: summary.unknown++;
  }
}

/** One pass for the entire list. Raw call identifiers, upstream model IDs, vendor
 * prices, payer details and the internal binding never leave the server. */
export function executionUsageByTask(db:Pick<Database,'modelUsageRecords'>,scope:Owner,tasks:readonly ExecutionTask[]){
  const own=(record:Owner)=>record.workspaceId===scope.workspaceId && record.userId===scope.userId;
  const selected=new Map(tasks.filter(own).map(task=>[task.id,task]));
  const summaries=new Map<string,ExecutionUsageSummary>();
  if(!selected.size)return summaries;
  for(const row of db.modelUsageRecords??[]){
    const binding=row.localExecution;
    if(!binding||!own(row)||row.commercial||row.sponsorship)continue;
    const task=selected.get(binding.taskId);
    if(!task||task.conversationId!==row.conversationId||!amount(binding.round)||binding.round>(task.reportRound??0))continue;
    const prepare=row.activity==='execution_compile'&&binding.round===0;
    if(!prepare&&row.activity!==(task.provider==='codex'?'codex_execution':'local_agent'))continue;
    let summary=summaries.get(task.id);
    if(!summary){
      summary={preparationCalls:0,executionCalls:0,pending:0,reviewing:0,released:0,unknown:0,gatewayThisRound:false};
      summaries.set(task.id,summary);
    }
    if(prepare)summary.preparationCalls++;
    else {
      summary.executionCalls++;
      if(row.activity==='codex_execution'&&binding.round===(task.reportRound??0)){
        summary.gatewayThisRound=true;
        // This is the public label frozen on the actual billed call, never
        // the current settings choice or a supplier identifier.
        if(row.status==='success'&&row.modelNameSnapshot&&amount(row.chargedMicros)){
          const names=summary.roundModelNames??=[];
          if(!names.includes(row.modelNameSnapshot))names.push(row.modelNameSnapshot);
        }
      }
    }
    add(summary,row);
  }
  return summaries;
}
