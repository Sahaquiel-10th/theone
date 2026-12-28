import {useLayoutEffect,useRef,useState} from 'react';
import {QuickModelPicker} from './QuickModelPicker';
import type {ModelPreference} from './modelPreference';
import type {api as Api} from './oneApi';
import type {ProjectChat} from './projectDirectory';
import {readProjectModel,saveProjectModel} from './projectModelChoice';

type Props={
  api:typeof Api;chat:ProjectChat;models:ModelPreference['models'];
  refresh:()=>void;onConfirmed:(id:string,modelId:string)=>void;
  busy:boolean;specialized:boolean;onBusyChange?:(pending:boolean)=>void;
};

export function ProjectModelPicker({api,chat,models,refresh,onConfirmed,busy,specialized,onBusyChange}:Props){
  const [state,setState]=useState<{phase:ModelPreference['phase'];description?:string}>({phase:'idle'});
  const generation=useRef(0);
  const sending=state.phase==='saving'||state.phase==='checking';
  const pending=sending||state.phase==='unknown';
  useLayoutEffect(()=>{
    setState({phase:'idle'});
    return ()=>{generation.current++;};
  },[api,chat.id,chat.folderId]);
  useLayoutEffect(()=>{
    if(!pending)return;
    onBusyChange?.(true);
    return ()=>onBusyChange?.(false);
  },[pending,onBusyChange]);

  const current=models.find(model=>model.id===chat.modelId);
  const dedicated=specialized||chat.projectModelLock==='specialized'||current?.kind==='image';
  const locked=dedicated?'这次使用专用功能的模型。切换普通对话模型不会改变这项功能。':
    busy||chat.projectModelLock==='busy'?'这段对话还有工作在进行，处理结束后可以切换模型。':undefined;

  async function choose(id:string){
    if(locked||pending)return;
    const token=++generation.current;
    setState({phase:'saving'});
    const result=await saveProjectModel(api,chat,id);
    if(token!==generation.current)return;
    if(result.phase==='confirmed')onConfirmed(chat.id,id);
    else refresh();
    setState(result);
  }
  async function check(){
    if(sending)return;
    const token=++generation.current;
    setState({phase:'checking'});
    try{
      const modelId=await readProjectModel(api,chat);
      if(token!==generation.current)return;
      onConfirmed(chat.id,modelId);
      setState({phase:'confirmed'});
    }catch{
      if(token!==generation.current)return;
      refresh();
      setState({phase:'unknown'});
    }
  }
  return <QuickModelPicker value={{models,defaultModelId:chat.modelId,selection:'chosen',phase:state.phase}}
    project={{locked,recheckLock:!dedicated&&!!locked,label:dedicated?'专用模型':!current?'选择模型':undefined,description:state.description||
      (!pending&&!current&&models.length?'原模型暂不可用，请选择其他模型。':undefined)}}
    onSelect={choose} onCheck={check}/>;
}
