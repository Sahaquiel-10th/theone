import {executionReceiptPreview} from './executionReceiptPresentation';

export type Project = {id:string;name:string;createdAt:string;pinned?:boolean};
export type ProjectChat = {
  localMoveLocked?:boolean;
  dedicatedChat?:boolean;
  inAssistant?:boolean;
  projectModelLock?:'busy'|'specialized';
  id:string; modelId:string; title:string; createdAt:string; updatedAt:string; archived:boolean;
  folderId?:string; projectChat?:boolean; coordinatorMain?:boolean; codex?:boolean;
  topicId?:string; latestMessageId?:string; sourceTopic?:{mainId:string;topicId:string;latestMessageId:string};
  lastUserAt?:string; pastTopic?:boolean;
  messages:{id?:string;role:string;content:string;createdAt?:string}[];
};
export type Directory = {projects:Project[];conversations:ProjectChat[];nextCursor?:string};
export type ProjectEntry = Project & {legacyId?:string; chats:ProjectChat[]; recent:string};
export function buildDirectory(data:Directory){
  const live = data.conversations.filter(c=>!c.archived&&!c.pastTopic);
  const ordered = live.filter(c=>!c.inAssistant).sort((a,b)=>(b.lastUserAt||b.createdAt).localeCompare(a.lastUserAt||a.createdAt));
  const recent = ordered.filter(c=>c.lastUserAt);
  const projects = new Map<string,ProjectEntry>();
  for(const folder of data.projects)projects.set(folder.id,{...folder,chats:[],recent:folder.createdAt});
  for(const chat of ordered){
    if(chat.coordinatorMain)continue;
    if(!chat.folderId&&!chat.projectChat){
      const id='legacy/'+chat.id;
      projects.set(id,{name:chat.title,id,legacyId:chat.id,chats:[chat],createdAt:chat.createdAt,recent:chat.lastUserAt||chat.createdAt});
    }else if(chat.folderId){
      const project=projects.get(chat.folderId);
      if(!project)continue;
      project.chats.push(chat);
      const date=chat.lastUserAt||chat.createdAt;
      if(date>project.recent)project.recent=date;
    }
  }
  const list=Array.from(projects.values()).sort((a,b)=>Number(!!b.pinned)-Number(!!a.pinned)||b.recent.localeCompare(a.recent));
  return {list:list.filter(p=>!p.legacyId),history:list.filter(p=>p.legacyId),projects,recent,
    main:live.find(c=>c.coordinatorMain),chats:new Map(live.map(c=>[c.id,c])),projectFor:(c?:ProjectChat)=>c?projects.get(c.folderId||'legacy/'+c.id):undefined};
}
// Keep preview, search snippets and quoted drafts consistent. Leave the
// original conversation (including tool evidence) available via "打开原对话".
function previewMessage(message:ProjectChat['messages'][number]){
  if(message.role!=='assistant'||!message.id?.startsWith('execution_receipt_'))return message;
  const content=executionReceiptPreview(message.content);
  if(!content)return message;
  return {...message,content};
}
export function sessionRows(data:Directory){
  const index=buildDirectory(data);
  return data.conversations.map(c=>{
    const project=index.projectFor(c);
    return {...c,messages:c.messages.map(previewMessage),projectId:project?.id,projectName:project?.name,title:(c.archived?'已归档 · ':'')+c.title};
  });
}
export type ProjectSessions = ReturnType<typeof sessionRows>;

export async function readSessions(
  read:(url:string)=>Promise<Directory>,
  live:()=>boolean,
  onPartial?:(sessions:ProjectSessions)=>void,
){
  const seen=new Set<string>(),rows=new Map<string,ProjectSessions[number]>();
  let cursor='';
  while(live()){
    if(seen.has(cursor))throw new Error('会话列表发生变化，请重新载入。');
    seen.add(cursor);
    const page=await read('/api/projects?messages=1'+(cursor?'&cursor='+encodeURIComponent(cursor):''));
    if(!live())return;
    // Each page includes the project catalogue. Only index its new messages.
    for(const row of sessionRows(page))rows.set(row.id,row);
    cursor=page.nextCursor||'';
    if(!cursor)return [...rows.values()];
    onPartial?.([...rows.values()]);
  }
}
