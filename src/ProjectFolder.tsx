import {useEffect, useRef, useState} from 'react';
import {FolderOpen, RefreshCw} from 'lucide-react';
import type {api as Api} from './oneApi';
import {ONE_LOCAL_SETTINGS_EVENT,refreshLocalDeviceReadiness} from './localDeviceReadinessStore';
import {LocalPreparation} from './LocalPreparation';
import {SettingsDialog} from './SettingsControls';
import {projectLocalApi} from './projectFolderApi';
import {projectFileUse,projectFolderProblem,windowsFolderHint} from './folderPickerHint';
import './project-folder.css';
export {projectLocalApi};

export function ProjectFolderDialog({api,projectId,name,onClose}:{api:typeof Api;projectId:string;name:string;onClose:()=>void}){
  return <SettingsDialog title="项目文件夹" className="project-editor project-folder-dialog" onClose={onClose}>
    <ProjectFolder api={api} projectId={projectId} name={name}/>
  </SettingsDialog>;
}

export function ProjectFolder({api,projectId,name}:{api:typeof Api;projectId:string;name?:string}){
  const local=projectLocalApi(api,projectId);
  const [state,setState]=useState<{api:typeof Api;busy?:'check'|'choose';path?:string;problem?:ReturnType<typeof projectFolderProblem>;notice?:string}>({api:local,busy:'check'});
  const current:typeof state=state.api===local?state:{api:local,busy:'check'};
  const needsCheck=current.problem?.kind==='retry';
  const replacing=!!current.path||current.problem?.kind==='choose';
  const hint=windowsFolderHint();
  const latest=useRef(0);
  async function check(change=false){
    if(change&&replacing&&!window.confirm("要更换这个项目的文件夹吗？\n\n原文件不会移动。要接着做原文件夹里的工作，需要选回原文件夹。"))return;
    const request=++latest.current;
    setState({api:local,busy:change?'choose':'check'});
    try{
      const result=await local<{targetName?:string}>('/api/me/local-device',{
        method:change?'POST':'GET', cache:'no-store',signal:AbortSignal.timeout(change?130_000:15_000),
      });
      if(request!==latest.current)return;
      if(!result||typeof result!=='object'||(change&&!result.targetName)||
        (result.targetName!==undefined&&typeof result.targetName!=='string'))throw new Error('还没确认文件夹。');
      setState({api:local,path:result.targetName,notice:change?'已选好。这个项目在这台电脑上会用这个文件夹。':undefined});
    }catch(error){
      if(request!==latest.current)return;
      const problem=projectFolderProblem(error,change?'change':'check');
      if(problem.kind==='cancel'){
        setState({...current,notice:current.path?'已取消更换，仍使用原文件夹。':current.problem?'已取消，文件夹没有更换。':problem.message});
        return;
      }
      setState({api:local,problem});
    }finally{
      if(change){
        void refreshLocalDeviceReadiness(local);
        window.dispatchEvent(new Event(ONE_LOCAL_SETTINGS_EVENT));
      }
    }
  }
  useEffect(()=>{
    void check();
    return ()=>{latest.current++};
  },[local]);
  return <div className="one-project-folder">
    <FolderOpen size={19} aria-hidden/>
    <div>
      <div className="project-folder-header"><strong>{name?'「'+name+'」的对话共用这个文件夹':'项目文件夹'}</strong>
        {!current.problem&&<LocalPreparation api={local} disabled={!!current.busy} projectSetup hideWhenReady/>}
      </div>
      <div role="status" title={current.path}>
        {current.busy==='check'?'正在查找项目文件夹…':current.busy?'请在弹出的窗口里选择或新建文件夹。':
          current.problem?.message||current.path||projectFileUse}
      </div>
      {hint&&!needsCheck&&!current.path&&<small>{hint}</small>}
      {current.notice&&<small role="status">{current.notice}</small>}
    </div>
    {current.problem&&<button type="button" onClick={()=>void check()}><RefreshCw size={14}/>重新检查</button>}
    {!needsCheck&&<button type="button" className={current.path?'':'choose-folder'} disabled={!!current.busy} onClick={()=>void check(true)}>{current.path?'更换文件夹':'选择文件夹'}</button>}
  </div>;
}
