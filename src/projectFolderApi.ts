import type {api as Api} from './oneApi';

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
