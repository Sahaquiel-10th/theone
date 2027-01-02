import type {LocalDeviceReadiness} from './localDeviceReadiness';
import {discussionOnly,notionWriteRequested} from '../server/executionIntent';

export type ProjectMode='codex'|'chat';
export type ProjectRoute='codex'|'chat'|'skill'|'notion'|'image'|'legacy';
export type ProjectTurnInput={
  project:boolean; mode:ProjectMode; text:string; image:boolean; skills:boolean; notion:boolean;
};

export function asksForDiscussion(text:string){
  return discussionOnly(text)||/(?:^|[，,。！!、；;：:\n\s])(?:这次|现在|我们|咱们)?(?:先讨论|先聊聊|只聊|只做分析|只分析|先别做|先别改|先不改|先不做|暂时不改|先不要动|先不着急改|先不急着改|先不要改|先不动|不改文件|不要改文件|不要动文件)/u.test(text);
}

// A deliberate specialist action stays separate. Neither device availability
// nor a failed send can silently select a different, billable route.
export function projectRoute(input:ProjectTurnInput):ProjectRoute {
  if(input.image)return 'image';
  if(!input.project)return 'legacy';
  if(asksForDiscussion(input.text))return 'chat';
  if(input.skills)return 'skill';
  if(input.notion)return 'notion';
  if(input.mode==='chat')return 'chat';
  if(notionWriteRequested(input.text))return 'notion';
  return 'codex';
}
export type ProjectGate={label:string;action?:'folder'|'check'|'settings'|'new'|'status'};
export function projectGate(input:{
  device?:LocalDeviceReadiness;checking:boolean;verified:boolean;failed:boolean;busy:boolean;
  cannotResume?:string;running:boolean;waitingReceipt:boolean;backgroundCheck?:boolean;
}):ProjectGate|undefined{
  const d=input.device;
  if(input.failed)return {label:'上次执行的状态还没核对好。',action:'check'};
  if(!input.verified||input.checking&&!input.backgroundCheck)return {label:'正在核对项目和电脑…'};
  if(input.waitingReceipt)return {label:'上一次操作还没有确认结果，先核对进度。',action:'status'};
  if(input.running)return {label:'Codex 正在处理上一条。可以切到其他对话。'};
  // The direct endpoint independently probes the real device twice. A scheduled
  // poll must not swallow Enter every ten seconds or override a blocked round.
  if(!d&&input.checking&&input.backgroundCheck&&!input.busy&&!input.cannotResume)return;
  if(!d)return {label:'还没有读到电脑状态。',action:'check'};
  if(!d.connected)return {label:'请插入 ONE Key 并打开启动器，再检查连接。',action:'check'};
  if(d.platform==='windows'||d.executor.installedSource==='builtin')return {label:'当前启动器只有内置文件工具。可切换到「仅讨论」或用内置工具。',action:'settings'};
  if(d.folder.state!=='ready')return {label:d.folder.state==='unselected'?'选择项目文件夹后，Codex 会在这里工作。':'请重新核对项目文件夹的访问权限。',action:'folder'};
  if(input.busy||d.executor.state==='busy')return {label:'这台电脑正在处理其他工作，完成后再发送。',action:'check'};
  if(d.executor.state!=='ready')return {label:'请先准备这台电脑的 Codex。',action:'folder'};
  if(input.cannotResume)return {label:input.cannotResume,action:'new'};
}
