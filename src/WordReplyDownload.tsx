import React, {useRef, useState} from 'react';
import {FileDown} from 'lucide-react';
import {authenticatedBlob} from './oneApi';

export function wordDownloadName(disposition:string|null){
  const encoded=/filename\*=UTF-8''([^;]+)/i.exec(disposition||'')?.[1];
  if(encoded)try{
    const name=decodeURIComponent(encoded);
    if(/^[^\\/:*?"<>|\x00-\x1f\u202a-\u202e\u2066-\u2069]{1,80}\.docx$/iu.test(name))return name;
  }catch{/* Ignore malformed filenames. */}
  return 'ONE 回复.docx';
}

export function WordReplyDownload({taskId,messageId}:{taskId:string;messageId:string}){
  const lock=useRef(false);
  const [state,setState]=useState<'idle'|'busy'|'error'>('idle');
  async function download(){
    if(lock.current)return;
    lock.current=true;
    setState('busy');
    try{
      let name=wordDownloadName(null);
      const blob=await authenticatedBlob('/api/coordinator/tasks/'+encodeURIComponent(taskId)+'/messages/'+encodeURIComponent(messageId)+'/word',value=>{name=wordDownloadName(value);});
      if(!blob.size||blob.type!=='application/vnd.openxmlformats-officedocument.wordprocessingml.document')throw new Error();
      const url=URL.createObjectURL(blob);
      try{
        const link=document.createElement('a');
        link.href=url;
        link.download=name;
        link.click();
      }finally{window.setTimeout(()=>URL.revokeObjectURL(url),60_000);}
      setState('idle');
    }catch{setState('error');}
    finally{lock.current=false;}
  }
  return <div className="reply-word">
    <button type="button" disabled={state==='busy'} title="将这条回复下载为可编辑文档，不消耗电力" onClick={()=>void download()}>
      <FileDown size={15}/>{state==='busy'?'正在导出…':'导出 Word'}
    </button>
    {state==='error'&&<small role="alert">未能导出，请检查连接并重新打开这条回复。长文可以分段导出。</small>}
  </div>;
}
