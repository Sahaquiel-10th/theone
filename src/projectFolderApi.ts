import type {api as Api} from './oneApi';
import type {Project} from './projectDirectory';

export class UnconfirmedProjectCreation extends Error {
  constructor(){super('还没确认是否创建成功。请先查看「全部项目」，避免重复创建。');}
}

/** Only a name may cross this boundary. The signed-in launcher opens its
 * native dialog and the server allocates the project after a positive reply. */
export async function createFolderProject(api:typeof Api,name:string) {
  try{
    const result=await api<{project:Project}>('/api/projects/from-folder',{
      // Allow the native picker its full two minutes plus presence checks and read-back.
      method:'POST',body:JSON.stringify(name.trim()?{name:name.trim()}:{}),signal:AbortSignal.timeout(165_000),
    });
    if(!result?.project?.name||!result.project.id||!/^[a-zA-Z0-9_-]{1,96}$/.test(result.project.id))throw new UnconfirmedProjectCreation();
    return result;
  }catch(e){
    const code=e instanceof Error&&'code' in e?e.code:undefined;
    if(code==='PROJECT_FOLDER_CANCELLED')throw new Error('已取消选择，没有创建项目。可以重新选择，或先只聊天。');
    if(code==='ONE_KEY_UPGRADE_REQUIRED')throw new Error('请更新 ONE 启动器后再选文件夹。如果只想聊天，请回到 ONE 助理。');
    if(code==='ONE_KEY_REQUIRED'||code==='ONE_KEY_LOGIN_REQUIRED')throw new Error('请插好 ONE Key，从盘里双击 ONE，再选择文件夹。');
    if(e instanceof Error&&'status' in e&&typeof e.status==='number'&&e.status<500&&e.status!==408)throw e;
    throw new UnconfirmedProjectCreation();
  }
}

// Readiness is keyed by the function identity, which already includes the
// account and login generation. Scope only the two folder endpoints.
const clients = new WeakMap<typeof Api,Map<string,typeof Api>>();
export function projectLocalApi(api:typeof Api,projectId?:string): typeof Api {
  if(projectId===undefined)return api;
  let projects=clients.get(api);
  if(!projects){projects=new Map();clients.set(api,projects);}
  let client=projects.get(projectId);
  if(!client){
    client=<T>(url:string,options?:RequestInit)=> {
      if(/^\/api\/me\/local-device(?:\/readiness)?(?:\?|$)/.test(url)){
        if(!/^[A-Za-z0-9_-]{1,96}$/.test(projectId))throw new Error('请重新打开项目再选择文件夹。');
        url+=(url.includes('?')?'&':'?')+'projectId='+encodeURIComponent(projectId);
      }
      return api<T>(url,options);
    };
    projects.set(projectId,client);
  }
  return client;
}
