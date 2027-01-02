import {ArrowUpRight,MessageSquare} from 'lucide-react';

export function LocalTaskEmptyState({unavailable,canExecute,onCompose,onSettings,onRetry}:{
 unavailable:boolean;canExecute:boolean;onCompose:()=>void;onSettings:()=>void;onRetry:()=>void;
}) {
 return <div className="fluid-panel-empty local-task-empty" data-state={unavailable?'unavailable':'empty'}>
  <p>{unavailable?'还没查到工作进展':'暂时没有在处理的工作'}</p>
  <small>{unavailable?'刷新后查看，或到电脑设置检查连接。':canExecute?'在主对话输入框里告诉 ONE 要处理哪些文件。':'开始处理文件后，可以在这里查看进展。'}</small>
  <div className="local-task-empty-actions">
   {unavailable?<button type="button" onClick={onRetry}>重新检查</button>:<button type="button" onClick={onCompose}><MessageSquare size={13}/>在主对话中填写要求</button>}
   <button type="button" className="local-task-settings" onClick={onSettings}>电脑设置 <ArrowUpRight size={12}/></button>
  </div>
 </div>;
}
