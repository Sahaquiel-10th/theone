import type {api as Api} from './oneApi';
import type {Directory,ProjectChat} from './projectDirectory';

function sameChat(chat:ProjectChat,current?:ProjectChat){
  return current?.id===chat.id&&current.folderId===chat.folderId&&current.projectChat&&!current.archived&&
    typeof current.modelId==='string'&&current.modelId.length>0;
}

export async function readProjectModel(api:typeof Api,chat:ProjectChat) {
  const directory=await api<Directory>('/api/projects',{cache:'no-store',signal:AbortSignal.timeout(12000)});
  const current=directory.conversations.find(c=>c.id===chat.id);
  if(!current||!sameChat(chat,current))throw new Error('对话或所属项目已变化，请重新打开。');
  return current.modelId;
}

type Choice={phase:'confirmed'|'unchanged';modelId:string;description?:string}|{phase:'unknown'};

/** A lost acknowledgement only permits a read. No retry of the write and
 * never a fallback to changing the account-level model. */
export async function saveProjectModel(api:typeof Api,chat:ProjectChat,modelId:string):Promise<Choice> {
  try{
    const {conversation}=await api<{conversation:ProjectChat}>('/api/projects/chats/'+encodeURIComponent(chat.id)+'/model',{
      method:'PATCH',signal:AbortSignal.timeout(12000),
      body:JSON.stringify({modelId,expectedModelId:chat.modelId,expectedProjectId:chat.folderId??null}),
    });
    if(sameChat(chat,conversation)&&conversation.modelId===modelId)return {phase:'confirmed',modelId};
  }catch(error){
    if(error instanceof Error&&'status' in error&&typeof error.status==='number'&&error.status>=400&&error.status<500&&error.status!==408)
      return {phase:'unchanged',modelId:chat.modelId,description:error.message};
  }
  try{
    const actual=await readProjectModel(api,chat);
    if(actual===modelId)return {phase:'confirmed',modelId};
  }catch{/* Require a deliberate recheck before sending. */}
  return {phase:'unknown'};
}
