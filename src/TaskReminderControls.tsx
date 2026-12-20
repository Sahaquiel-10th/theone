import {X} from 'lucide-react';
import type {Transfer} from './TaskTransferRail';
import type {ReminderReceipt} from './taskFollowUp';

export function ShelveAllReminders({count,busy,onShelve}:{
  count:number;busy:boolean;onShelve:()=>void;
}){
  if(!count)return null;
  return <button type="button" className="task-shelve-all" disabled={busy} aria-busy={busy}
    title="只收起两处的待处理提醒，原任务保留，可在任务记录里放回。执行中的任务不受影响。"
    aria-label={busy?'正在收起待处理提醒':`全部收起 ${count} 条待处理提醒`} onClick={onShelve}>
    {busy?'收起中…':`全部收起 · ${count}`}
  </button>;
}

export function RailReminder({task,onOpen,onShelve,busy}:{
  task:Transfer;onOpen:()=>void;onShelve:()=>void;busy:boolean;
}){
  return <div className="fluid-rail-reminder">
    <button type="button" title={task.title} onClick={onOpen}>
      <span aria-hidden="true">•</span><strong>{task.title}</strong><small>待处理</small>
    </button>
    <button type="button" disabled={busy} aria-label={`收起${task.title}的提醒`}
      title="收起提醒，原任务可在任务记录里找到" onClick={onShelve}><X aria-hidden="true" size={14}/></button>
  </div>;
}

export function ReminderResult({receipt,onHistory,onClose}:{
  receipt:ReminderReceipt;onHistory:()=>void;onClose:()=>void;
}){
  return <div className="one-shelved-receipt" role={receipt.problem?'alert':'status'}>
    <span>{receipt.message}</span>
    <button type="button" onClick={onHistory}>查看任务记录</button>
    {receipt.problem?<button type="button" aria-label="关闭收起结果提示" onClick={onClose}><X size={14} aria-hidden="true"/></button>:null}
  </div>;
}
