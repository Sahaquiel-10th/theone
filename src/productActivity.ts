import {useEffect} from 'react';
import type {api as Api} from './oneApi';

// This scoped api rejects requests from a previous account generation. No local storage, payloads or URLs.
export function recordProductActivity(api: typeof Api, kind:'visit'|'open'|'select', featureId?:string) {
  if (typeof document==='undefined'||document.visibilityState!=='visible'||!globalThis.crypto?.randomUUID) return;
  void api('/api/me/product-activity',{method:'POST',body:JSON.stringify({eventId:crypto.randomUUID(),kind,featureId})}).catch(()=>{});
}
export function useWorkspaceVisit(api:typeof Api, enabled:boolean) {
  useEffect(()=>{
    if(!enabled)return;
    let last=0;
    function visit(){
      if(document.visibilityState!=='visible'||Date.now()-last<5*60000)return;
      last=Date.now();
      recordProductActivity(api,'visit');
    }
    visit();
    document.addEventListener('visibilitychange',visit);
    document.addEventListener('pointerdown',visit);
    document.addEventListener('keydown',visit);
    return ()=>{
      document.removeEventListener('visibilitychange',visit);
      document.removeEventListener('pointerdown',visit);
      document.removeEventListener('keydown',visit);
    };
  },[api,enabled]);
}
