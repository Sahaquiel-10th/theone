import {useEffect, useRef, useState} from 'react';
import {FolderOpen, RefreshCw} from 'lucide-react';
import type {api as Api} from './oneApi';
import {ONE_LOCAL_SETTINGS_EVENT,refreshLocalDeviceReadiness} from './localDeviceReadinessStore';
import {LocalPreparation} from './LocalPreparation';
import {projectLocalApi} from './projectFolderApi';
import './project-folder.css';
export {projectLocalApi};

export function ProjectFolder({api,projectId}:{api:typeof Api;projectId:string}){
  const local=projectLocalApi(api,projectId);
  const [state,setState]=useState<{api:typeof Api;busy?:'check'|'choose';path?:string;error?:string;notice?:string;upgradeRequired?:boolean}>({api:local,busy:'check'});
  const current:typeof state=state.api===local?state:{api:local,busy:'check'};
  const upgradeRequired=current.upgradeRequired;
  const latest=useRef(0);
  async function check(change=false){
    const request=++latest.current;
    setState({api:local,busy:change?'choose':'check'});
    try{
      const result=await local<{targetName?:string}>('/api/me/local-device',{
        method:change?'POST':'GET', cache:'no-store',signal:AbortSignal.timeout(change?130_000:15_000),
      });
      if(request!==latest.current)return;
      if(change&&!result.targetName)throw new Error('还没确认文件夹。请检查电脑上的选择窗口。');
      setState({api:local,path:result.targetName,notice:change?'已保存，之后在这台电脑上沿用。':undefined});
    }catch(error){
      if(request!==latest.current)return;
      const detail=error instanceof Error?error.message:'';
      const cancelled=/已取消|没有选择/.test(detail);
      if(cancelled&&current.path){
        setState({api:local,path:current.path,notice:'已取消更换，仍使用原文件夹。'});
        return;
      }
      const upgradeRequired=error instanceof Error&&'code' in error&&error.code==='ONE_KEY_UPGRADE_REQUIRED'||/更新 ONE|升级 ONE/.test(detail);
      const errorText=cancelled?'这次没有选择文件夹，仍可继续聊天。':
        upgradeRequired?'请先更新 ONE 启动器，再选择项目文件夹。':
        /连接|插入|签名/.test(detail)?'请插好 ONE Key，双击 ONE 后重新检查。':
        /系统根目录|不能把|选择的 ONE 工作文件夹不可用/.test(detail)?'请改选一个可供 ONE 读写的具体项目文件夹。':
        /暂时不可用|发生变化/.test(detail)?'原目录不可用，请恢复或重新选择。':
        /有任务在执行|还有操作|正在设置/.test(detail)?'请等本机操作完成后再更换文件夹。':
        change?'还没确认选择结果，请重新检查。':'暂时无法读取文件夹，请重新检查。';
      setState({api:local,error:errorText,upgradeRequired});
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
      <div className="project-folder-header"><strong>本机文件夹</strong>
        {!upgradeRequired&&<LocalPreparation api={local} disabled={!!current.busy} projectSetup/>}
      </div>
      <div role="status" title={current.path}>
        {current.busy==='check'?'正在检查这台电脑…':current.busy?'请在电脑上选择或新建文件夹。':
          current.error||current.path||'需要在本机工作时再选。仅用于这个项目。'}
      </div>
      {current.path&&<small>{current.notice||'更换后，原任务需选回原文件夹才能继续。'}</small>}
    </div>
    {current.error&&<button type="button" onClick={()=>void check()}><RefreshCw size={14}/>重新检查</button>}
    {!upgradeRequired&&<button type="button" disabled={!!current.busy} onClick={()=>void check(true)}>{current.path?'更换':'选择文件夹'}</button>}
  </div>;
}
