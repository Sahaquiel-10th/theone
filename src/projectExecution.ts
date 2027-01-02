import type {LocalDeviceReadiness} from './localDeviceReadiness';
import {discussionOnly,notionWriteRequested} from '../server/executionIntent';

export type ProjectMode='codex'|'chat';
// The suggestion is editable. The selected reply remains a separate, server-verified source.
export const replyWorkRequest='根据这条回复做一份初稿，保存到项目文件夹，保留原文件。';
export type ReplyWork={id:string;preview:string;originalMode:ProjectMode;seeded:boolean;folderId:string};
export function prepareReplyWork(id:string,text:string,folderId:string,draft:string,mode:ProjectMode,prior?:ReplyWork){
  const seeded=!draft.trim()||!!prior?.seeded&&draft===replyWorkRequest;
  const selection:ReplyWork={id,folderId,originalMode:prior?.originalMode??mode,seeded,
    preview:text.replace(/[#*`]+/g,'').replace(/\s+/g,' ').trim().slice(0,100)};
  return {selection,draft:seeded?replyWorkRequest:draft};
}
export function undoReplyWork(draft:string,selection:ReplyWork) {
  return selection.seeded&&draft===replyWorkRequest?'':draft;
}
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
export type ProjectGate={label:string;button?:string;action?:'folder'|'check'|'settings'|'new'|'status'};
export function projectGate(input:{
  device?:LocalDeviceReadiness;checking:boolean;verified:boolean;failed:boolean;busy:boolean;
  cannotResume?:string;running:boolean;waitingReceipt:boolean;backgroundCheck?:boolean;
}):ProjectGate|undefined{
  const d=input.device;
  if(input.failed)return {label:'还不知道上次有没有做完，请先检查进度。',action:'check'};
  if(!input.verified||input.checking&&!input.backgroundCheck)return {label:'正在连接这台电脑…'};
  if(input.waitingReceipt)return {label:'上次的结果还没确认，请先查看进度。',action:'status'};
  if(input.running)return {label:'正在处理上一条。可以切到其他对话。'};
  // The direct endpoint independently probes the real device twice. A scheduled
  // poll must not swallow Enter every ten seconds or override a blocked round.
  if(!d&&input.checking&&input.backgroundCheck&&!input.busy&&!input.cannotResume)return;
  if(!d)return {label:'还没有读到电脑状态。',action:'check'};
  if(!d.connected)return {label:'请插入 ONE Key 并打开启动器，再检查连接。',action:'check'};
  if(d.platform==='windows'||d.executor.installedSource==='builtin')return {label:'这台电脑暂时接不上之前的工作。可以切到「聊天形态」继续聊。',action:'settings'};
  if(d.folder.state!=='ready')return {label:d.folder.state==='unselected'?'先选一个文件夹，做好的文件会放在那里。':'ONE 打不开项目文件夹。请检查它的位置和访问权限。',action:'folder'};
  if(input.busy||d.executor.state==='busy')return {label:'这台电脑正在处理其他工作，完成后再发送。',action:'check'};
  if(d.executor.state!=='ready')return {label:'处理文件前，请先在这台电脑上准备好 Codex。',action:'folder',button:'去准备'};
  if(input.cannotResume)return {label:input.cannotResume,action:'new'};
}
