import {ApiError,type api as Api} from './oneApi';
import type {Directory,ProjectChat} from './projectDirectory';

export type ChatChange={title:string}|{folderId:string|null}|{archived:true};

function refused(error:unknown){
  return error instanceof ApiError && error.status !== undefined &&
    error.status>=400 && error.status<500 && error.status!==408;
}

/** The PATCH response may be lost after commit. Repeat only the scoped
 * directory read, and never infer success from a missing conversation. */
export async function saveProjectChatChange(api:typeof Api,chat:ProjectChat,patch:ChatChange){
  const expected={title:chat.title,folderId:chat.folderId??null,updatedAt:chat.updatedAt};
  const matches=(saved?:ProjectChat):saved is ProjectChat=>!!saved && saved.id===chat.id &&
    saved.archived===('archived' in patch) && typeof saved.updatedAt==='string' &&
    (saved.folderId??null)===('folderId' in patch?patch.folderId:expected.folderId) &&
    saved.title===('title' in patch?patch.title:expected.title);
  try{
    const response=await api<{conversation:ProjectChat}>('/api/projects/chats/'+encodeURIComponent(chat.id),{
      method:'PATCH',body:JSON.stringify({...patch,expected}),signal:AbortSignal.timeout(20_000),
    });
    if(matches(response?.conversation))return response.conversation;
  }catch(error){
    if(refused(error))throw error;
  }
  try{
    const data=await api<Directory>('/api/projects',{cache:'no-store',signal:AbortSignal.timeout(12_000)});
    const saved=data?.conversations?.find(matches);
    if(saved)return saved;
  }catch(error){
    if(refused(error))throw error;
  }
  throw new Error('还没确认这次修改，请重新载入后核对。');
}
