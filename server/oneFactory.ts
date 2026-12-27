import crypto from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import type { Store } from "./db.js";
import type { Database } from "./types.js";
import { activeSessionKey, keySessionRole } from "./oneKeyAccess.js";
import { activationTrust } from "./oneActivationTrust.js";
import { uid } from "./security.js";

type Admin = { userId:string; workspaceId:string; deviceId:string };
type Entry = Admin & {
  requestId:string; serial:string; volumeUUID:string; digest:string; version:string;
  sessionHash:string; createdAt:string; readyAt?:string;
};
export type FactoryBook = { revision:number; entries:Entry[] };
type Pair = { hash:string; sessionHash:string; displayCode:string; expires:number; attempts:number; admin?:Admin };
type Input = Record<string,unknown>;
const hash = (s:string)=>crypto.createHash("sha256").update(s).digest("hex");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const pairTTL = 5 * 60_000, sessionTTL = 4 * 60 * 60_000, sessionLimit = 100;
const messages = {
  INVALID:"请检查制作器版本和盘内文件，再试一次。",
  EXPIRED:"制作授权已失效，请回到制作器重新授权。",
  CODE:"请核对制作器里的六位数字，连续输错五次需重新授权。",
  FORBIDDEN:"请用管理员 ONE Key 登录，再为本机授权。",
  LIMIT:"本次授权已用满，请回到制作器重新授权。",
  CONFLICT:"这只盘或这份凭证已有其他制盘记录。请保留原盘，核对编号后再试。",
  BUSY:"请求过多，请稍后重试。",
  UNAVAILABLE:"未能确认保存结果。请保留原盘，在制作器里重试。"
};
class FactoryError extends Error {
  constructor(readonly code:keyof typeof messages,readonly status:number){super(messages[code]);}
}
function guard(ok:unknown,code:keyof typeof messages="INVALID",status=400):asserts ok {
  if(!ok)throw new FactoryError(code,status);
}
function authorize(db:Database, a:Admin) {
  const key=activeSessionKey(db,a.userId,a.workspaceId,a.deviceId);
  const user=db.users.find(u=>u.id===a.userId && u.enabled && u.defaultWorkspaceId===a.workspaceId);
  guard(user && keySessionRole(user,key)==="admin" &&
    db.workspaces.some(w=>w.id===a.workspaceId && w.status==="active" && w.kind!=="company") &&
    db.workspaceMembers.some(m=>m.workspaceId===a.workspaceId && m.userId===a.userId &&
      m.role==="owner" && m.status!=="disabled"),"FORBIDDEN",403);
}
function secretHash(input:unknown) {
  guard(typeof input==="string" && /^[a-zA-Z0-9_-]{43}$/.test(input) &&
    Buffer.from(input,"base64url").toString("base64url")===input,"EXPIRED",401);
  return hash(input);
}
function nextSerial(db:Database, now:number) {
  const prefix="ONE-USB-F"+new Date(now+8*3600000).toISOString().slice(2,10).replaceAll("-","")+"-";
  const used=new Set([...(db.factoryBook?.entries??[]).map(e=>e.serial),
    ...db.oneKeyDevices.map(d=>d.serialNumber.trim().normalize("NFKC").toUpperCase()),
    ...activationTrust.grants.map(g=>g.serial)]);
  for(let n=1;n<=9999;n++){
    const value=prefix+String(n).padStart(4,"0");
    if(!used.has(value))return value;
  }
  throw new FactoryError("BUSY",429);
}
function receipt(entry:Entry) {
  return {serial:entry.serial,status:entry.readyAt?"ready" as const:"reserved" as const};
}

// A station authorization lives in RAM only. Unfinished work belongs to the
// approving account, so that it survives restart without reissuing a ticket.
export class OneFactory {
  private pairs=new Map<string,Pair>();
  constructor(private store:Store,private now=Date.now){}
  private prune() {
    for(const [id,p] of this.pairs)if(p.expires<=this.now())this.pairs.delete(id);
  }
  pair(body:Input) {
    this.prune();
    const h=secretHash(body.sessionSecret);
    guard(this.pairs.size<256,"BUSY",429);
    guard(![...this.pairs.values()].some(p=>p.hash===h),"CONFLICT",409);
    const pairId=crypto.randomBytes(18).toString("base64url");
    const displayCode=String(crypto.randomInt(100000,1000000)), expires=this.now()+pairTTL;
    this.pairs.set(pairId,{hash:h,sessionHash:hash(pairId),displayCode,expires,attempts:0});
    return {pairId,displayCode,expiresAt:new Date(expires).toISOString()};
  }
  async status({pairId,sessionSecret}:Input) {
    this.prune();
    const pair=typeof pairId==="string"?this.pairs.get(pairId):undefined;
    if(!pair || pair.hash!==secretHash(sessionSecret))return {status:"expired",expiresAt:new Date(this.now()).toISOString()};
    if(pair.admin)authorize(await this.store.read(),pair.admin);
    return {status:pair.admin?"approved":"pending",expiresAt:new Date(pair.expires).toISOString()};
  }
  async approve({pairId,displayCode}:Input,admin:Admin) {
    const db=await this.store.read();
    authorize(db,admin);
    this.prune();
    const pair=typeof pairId==="string"?this.pairs.get(pairId):undefined;
    guard(pair && !pair.admin,"EXPIRED",409);
    if(pair.displayCode!==displayCode) {
      if(++pair.attempts>=5)pair.expires=0;
      throw new FactoryError("CODE",409);
    }
    pair.admin={...admin};
    pair.expires=this.now()+sessionTTL;
    return {status:"approved",expiresAt:new Date(pair.expires).toISOString()};
  }
  async inventory(a:Admin) {
    const db=await this.store.read();
    authorize(db,a);
    const devices=new Map(db.oneKeyDevices.map(d=>[d.serialNumber,d.status]));
    return {items:(db.factoryBook?.entries??[]).filter(e=>e.workspaceId===a.workspaceId && e.userId===a.userId)
      .map(e=>({serial:e.serial,createdAt:e.createdAt,readyAt:e.readyAt,status:devices.get(e.serial)??receipt(e).status})).reverse()};
  }
  async write(secret:unknown,body:Input,release:boolean) {
    const h=secretHash(secret);
    this.prune();
    const pair=[...this.pairs.values()].find(p=>p.hash===h);
    const admin=pair?.admin;
    guard(pair && admin,"EXPIRED",401);
    const {requestId,volumeUUID,digest,version,serial}=body;
    guard(typeof requestId==="string" && uuid.test(requestId) && typeof volumeUUID==="string" &&
      uuid.test(volumeUUID) && volumeUUID===volumeUUID.toUpperCase() && !/^0{8}-0{4}-0{4}-0{4}-0{12}$/.test(volumeUUID) &&
      typeof digest==="string" && /^[0-9a-f]{64}$/.test(digest));
    return this.store.mutate(db=>{
      guard(pair.expires>this.now(),"EXPIRED",401);
      authorize(db,admin);
      const book=db.factoryBook??={revision:0,entries:[]};
      const entry=book.entries.find(e=>e.requestId===requestId);
      const at=new Date(this.now()).toISOString();
      if(entry) {
        guard(entry.workspaceId===admin.workspaceId && entry.userId===admin.userId &&
          entry.volumeUUID===volumeUUID && entry.digest===digest &&
          (release?entry.serial===serial:entry.version===version),"CONFLICT",409);
        if(!release || entry.readyAt)return receipt(entry);
        entry.readyAt=at;
        book.revision++;
        db.auditLogs.push({id:uid("aud"),actorUserId:admin.userId,workspaceId:admin.workspaceId,
          targetType:"device",targetId:entry.serial,action:"one-key.factory.ready",createdAt:at});
        return receipt(entry);
      }
      guard(!release,"CONFLICT",409);
      guard(typeof version==="string" && /^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(version));
      guard(!book.entries.some(e=>e.volumeUUID===volumeUUID || e.digest===digest) &&
        !activationTrust.grants.some(e=>e.digest===digest),"CONFLICT",409);
      guard(book.entries.filter(e=>e.sessionHash===pair.sessionHash).length<sessionLimit,"LIMIT",429);
      const newEntry={...admin,requestId,volumeUUID,digest,version,serial:nextSerial(db,this.now()),createdAt:at,sessionHash:pair.sessionHash};
      book.entries.push(newEntry);
      book.revision++;
      return receipt(newEntry);
    });
  }
}

export function installFactoryRoutes(app:Express,admin:readonly RequestHandler[],factory:OneFactory){
  const scope=(req:Request)=>({userId:req.user!.id,workspaceId:req.workspaceId!,deviceId:req.oneKeyDeviceId!});
  const rates=new Map<string,{count:number;until:number}>();
  function post(path:string,handler:(req:Request)=>unknown,privileged=false) {
    app.post("/api/factory/"+path,...(privileged?admin:[]),async(req,res)=>{
      res.set("Cache-Control","private, no-store");
      try {
        guard(req.is("application/json") && req.body && typeof req.body==="object" &&
          !Array.isArray(req.body) && JSON.stringify(req.body).length<=1024);
        const key=path+"|"+req.ip,now=Date.now();
        let bucket=rates.get(key);
        if(!bucket || bucket.until<=now) {
          if(rates.size>=1024)for(const [k,v] of rates)if(v.until<=now)rates.delete(k);
          guard(rates.size<1024,"BUSY",429);
          rates.set(key,bucket={count:0,until:now+60_000});
        }
        guard(++bucket.count<=(path==="pair"?16:120),"BUSY",429);
        res.json(await handler(req));
      }catch(e){
        const err=e instanceof FactoryError?e:new FactoryError("UNAVAILABLE",503);
        res.status(err.status).json({error:err.message,code:err.code});
      }
    });
  }
  post("pair",r=>factory.pair(r.body));
  post("status",r=>factory.status(r.body));
  post("approve",r=>{
    guard(r.get("X-ONE-Factory-Confirm")==="yes","FORBIDDEN",403);
    return factory.approve(r.body,scope(r));
  },true);
  post("inventory",r=>factory.inventory(scope(r)),true);
  for(const op of ["reserve","release"])post(op,r=>factory.write(
    /^Bearer ([A-Za-z0-9_-]{43})$/.exec(r.get("Authorization")??"")?.[1],r.body,op==="release"));
}
