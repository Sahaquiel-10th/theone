import type express from 'express';
import type {RequestHandler} from 'express';
import type {Store} from './db.js';
import {asyncRoute} from './middleware.js';
import type {OneKeyPresence} from './oneKeyPresence.js';
import {currentCheck,parseProposalEvidence,proposalTask,proposalMatches,recordProposalCheck,type ProposalOwner} from './localProposal.js';

const guidance:Record<string,string>={
 proposal_upgrade:'这台电脑的启动器还不能自动核对。请更新 Mac 启动器，再回来核对同一份方案。也可以先在原项目文件夹查看。',
 proposal_busy:'电脑正在切换目录或打开预览，稍后再核对这份方案。',
 proposal_changed:'文件或任务版本已变化，请检查原目录和这轮操作，不要覆盖旧稿。',
 proposal_missing:'没在原项目文件夹读到这份网页。请检查文件名和位置，保留旧稿。',
 proposal_layout:'网页在窄屏或桌面有内容超出边界，请在原任务中说明要修整排版。',
 proposal_links:'页内链接有缺失的目标，请在原任务中要求修正跳转。',
 proposal_amount:'分项与合计没有对上，请先核对报价表，再决定是否修改。',
 proposal_print:'还没确认打印版可用，请检查打印样式和分页。',
 proposal_content:'文件缺内容，或存在非静态内容。请核对原文件，要求生成可独立打开的静态网页。',
};
const conflict='这个版本目前不能核对。请在原电脑打开对应任务，先确认最新进度。';
type Presence=Pick<OneKeyPresence,'inspectProposal'>;
export async function reviewProposal(store:Store,presence:Presence,scope:ProposalOwner,id:string,round:unknown,open:boolean){
 const before=structuredClone(proposalTask(await store.read(),scope,id,round));
 if(!before?.proposal)return {error:conflict};
 const previous=currentCheck(before);
 if(open&&!previous)return {error:'请先核对本轮方案。'};
 if(!open&&previous)return {status:'checked' as const,title:previous.title};
 try{
   const output=await presence.inspectProposal(scope,before,open);
   if(open){
     const latest=proposalTask(await store.read(),scope,id,round);
     const parsed=/^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})\/[a-f0-9]{32}\/([^/?#]+)$/.exec(output);
     if(!latest||!proposalMatches(before,latest)||currentCheck(latest)?.digest!==previous?.digest||!parsed||Number(parsed[1])>65535
       ||decodeURIComponent(parsed[2])!==before.proposal.path)return {error:conflict};
     return {status:'ready' as const,url:output};
   }
   const evidence=parseProposalEvidence(output,before.proposal.path);
   if(!evidence)throw new Error('proposal_content');
   const result=await store.mutate(db=>recordProposalCheck(db,scope,before,evidence));
   return result?{status:'checked' as const,title:result.title}:{error:conflict};
 }catch(err){
   const code=err instanceof Error?err.message:'';
   const reason=Object.hasOwn(guidance,code)?guidance[code]:'没收到原电脑的确认。保持 ONE Key 连接后再试，只核对已有方案，不会重新制作。';
   if(!open&&Object.hasOwn(guidance,code)&&code!=='proposal_busy')await store.mutate(db=>{
     const t=proposalTask(db,scope,id,round);
     if(t?.proposal&&proposalMatches(before,t)&&!currentCheck(t)&&t.proposal.issue!==reason){
       t.proposal.issue=reason;t.updatedAt=new Date().toISOString();
     }
   });
   return {error:reason};
 }
}
export function installLocalProposalRoutes(app:express.Express,keyAuth:readonly RequestHandler[],store:Store,presence:Presence){
  const pending=new Map<string,ReturnType<typeof reviewProposal>>();
  app.post('/api/executions/:id/proposal',...keyAuth,asyncRoute(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');
    const body=req.body;
    if(!body||!['review','open'].includes(body.action)||!Number.isSafeInteger(body.round)||body.round<0||Object.keys(body).some(k=>!['action','round'].includes(k))){
      res.status(400).json({error:'请从对应的方案版本重新打开。'});return;
    }
    const scope={userId:req.user!.id,workspaceId:req.workspaceId!,deviceId:req.oneKeyDeviceId!,installationId:req.oneKeyInstallationId};
    const id=String(req.params.id),key=JSON.stringify([scope,id,body.round,body.action]);
    const promise=pending.get(key)??reviewProposal(store,presence,scope,id,body.round,body.action==='open');
    pending.set(key,promise);
    try{
      const value=await promise;
      res.status('error' in value?409:200).json(value);
    }finally{if(pending.get(key)===promise)pending.delete(key);}
  }));
}
