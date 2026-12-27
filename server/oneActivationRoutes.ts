import type { Express, Request, RequestHandler } from "express";
import QRCode from "qrcode";
import { ActivationError, OneActivation } from "./oneActivation.js";

const messages: Record<string,string> = {
  UNAUTHORIZED:"激活凭证无效，请检查当前 ONE Key。",
  INSPECTION_REQUIRED:"这只 ONE Key 尚未通过制盘复检。请交回制盘人员，在原制作电脑上用 ONE 制作器完成复检后再打开。",
  ALREADY_CLAIMED:"这份资格已使用或正在另一台电脑上激活，请回到原电脑确认。",
  SCENE_EXPIRED:"激活码已过期，请重新打开 ONE。",
  CODE_MISMATCH:"核对数字不一致，请重新扫码。",
  IDENTITY_CONFLICT:"账号无法绑定，请使用原账号或联系管理员。",
  RATE_LIMIT:"尝试过于频繁，请稍后重试。",
  INVALID_REQUEST:"无法识别本次激活请求，请重新打开 ONE。",
  UNAVAILABLE:"暂时无法完成激活，请稍后重新打开 ONE。"
};
const scope = (req:Request)=>({userId:req.user!.id,workspaceId:req.workspaceId!,
  installationId:req.oneKeyInstallationId!,deviceId:req.oneKeyDeviceId!});
export function installActivationRoutes(app:Express, keyAuth:readonly RequestHandler[], service:OneActivation) {
  const base="/api/one-key/activation";
  const buckets=new Map<string,{count:number;until:number}>();
  function post(path:string,handle:(req:Request)=>unknown,requiresKey=false) {
    app.post(base+path,...(requiresKey?keyAuth:[]),async (req,res)=>{
      res.set("Cache-Control","private, no-store");
      try {
        const now=Date.now(),key=path+req.ip;
        if(buckets.size>500)for(const [k,v] of buckets)if(v.until<=now)buckets.delete(k);
        let rate=buckets.get(key);
        if(!rate || rate.until<=now) {
          if(buckets.size>=4096)throw new ActivationError("RATE_LIMIT",429);
          buckets.set(key,rate={count:0,until:now+60_000});
        }
        if(++rate.count>(path==="/start"?30:240))throw new ActivationError("RATE_LIMIT",429);
        if(!req.is("application/json") || !req.body || Array.isArray(req.body) ||
          typeof req.body!=="object" || JSON.stringify(req.body).length>4096)throw new ActivationError("INVALID_REQUEST");
        res.json(await handle(req));
      } catch(e) {
        const code=e instanceof ActivationError?e.code:"UNAVAILABLE";
        res.status(e instanceof ActivationError?e.status:503).json(path==="/wechat"?{error:code}:{error:messages[code],code});
      }
    });
  }
  post("/computer/start",req=>service.computerStart(req.body));
  post("/computer/finish",req=>service.computerFinish(req.body));
  post("/check",req=>service.check(req.body));
  post("/start",req=>service.start(req.body));
  post("/finish",req=>service.finish(req.body));
  post("/wechat",req=>service.wechat(req.body,req.get("X-ONE-Signature")));
  post("/screen",async req=>{
    const result=service.screen(req.body);
    if(result.status!=="pending" || req.body.includeQR!==true)return result;
    return {...result,qrDataUrl:await QRCode.toDataURL("ONE-ACTIVATE-V1:"+req.body.scene,
      {width:480,errorCorrectionLevel:"M",margin:4})};
  });
  post("/link/start",req=>service.startLink(scope(req)),true);
  post("/link/finish",req=>{
    if(req.get("X-ONE-Link-Confirm")!=="yes") throw new ActivationError("UNAUTHORIZED",403);
    return service.finishLink(scope(req),req.body);
  },true);
}
