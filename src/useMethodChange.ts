import {useEffect,useRef,useState} from 'react';
import {ApiError,type api} from './oneApi';
import {changeMethod,checkMethodChange,type MethodRequest,type MethodReceipt} from './personalMethodActions';

export function useMethodChange(call:typeof api,changed:()=>void) {
 const [pending,setPending]=useState(''),[error,setError]=useState('');
 const running=useRef(false),active=useRef(false);
 const [unconfirmed,setUnconfirmed]=useState<{request:MethodRequest;done:(receipt:MethodReceipt)=>void}>();
 useEffect(()=>{active.current=true;return()=>{active.current=false;};},[]);
 async function apply(request:MethodRequest,done:(receipt:MethodReceipt)=>void,checkOnly=false){
  if(running.current||!checkOnly&&unconfirmed)return;
  running.current=true;
  const checking=()=>{if(active.current)setPending(request.type==='save'?'正在核对是否已保存…':'正在核对更改…');};
  setError('');setPending(request.type==='delete'?'正在移到已删除…':request.type==='restore'?'正在恢复…':'正在保存…');
  try{
   if(checkOnly)checking();
   const receipt=checkOnly?await checkMethodChange(call,request).catch(()=>undefined):await changeMethod(call,request,checking);
   if(receipt){
    changed();
    if(active.current){setUnconfirmed(undefined);done(receipt);}
   }else if(active.current){
    setUnconfirmed({request,done});
    setError('暂时无法确认。请先核对记录，也可在「我的做法」中查看，不用再次提交。');
   }
  }catch(e){
   if(e instanceof ApiError&&e.status===409)changed();
   if(active.current)setError(e instanceof ApiError?e.message:'暂时没能保存。已有内容保留，请检查连接。');
  }finally{
   running.current=false;if(active.current)setPending('');
  }
 }
 return {pending,error,clearError:()=>setError(''),locked:!!pending||!!unconfirmed,apply,
  recheck:unconfirmed?()=>void apply(unconfirmed.request,unconfirmed.done,true):undefined};
}
