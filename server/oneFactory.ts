import crypto from "node:crypto";
import type { Express, Request, RequestHandler } from "express";
import type { Store } from "./db.js";
import type { Database, OneKeyDevice } from "./types.js";
import { activeSessionKey, keySessionRole } from "./oneKeyAccess.js";
import { revokeDevice } from "./oneKeyService.js";
import { activationTrust } from "./oneActivationTrust.js";
import { uid } from "./security.js";

type Admin = { userId:string; workspaceId:string; deviceId:string };
// This grant belongs to exactly one original entry. Its id is stable across
// rotations so the workstation can resume its original, durable receipt.
type Reissue = {
  id:string; revision:number; codeHash:string; adminDeviceId:string; oldDeviceId:string;
  createdAt:string; expiresAt:string; checkedAt?:string; replacedBy?:string;
};
type Entry = Admin & {
  requestId:string; serial:string; volumeUUID:string; digest:string; version:string;
  sessionHash:string; createdAt:string; readyAt?:string;
  batchId?:string; hardwareHash?:string; profile?:"the-one-v1";
  sourceVolumeUUID?:string; reissue?:Reissue; replaces?:string;
  // Snapshot at the time of the grant. A later tier upgrade can defer the period.
  gift?:"standard-monthly"; giftGrantedAt?:string; giftStartsAt?:string; giftEndsAt?:string;
  giftAlreadyGranted?:true;
};
type Batch = Admin & {
  id:string; label:string; limit:number; codeHash:string;
  createdAt:string; expiresAt:string; revokedAt?:string;
  updatedAt?:string; archivedAt?:string; deletedAt?:string;
};
type BatchAction = "update"|"archive"|"restore"|"delete"|"revoke";
export type FactoryBook = { revision:number; entries:Entry[]; batches?:Batch[] };
type Pair = { hash:string; sessionHash:string; displayCode:string; expires:number; attempts:number; admin?:Admin; batchId?:string;
  reissue?:{id:string;revision:number} };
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
  VOUCHER:"制盘码无效、已停用或已过期。请联系发码人核对。",
  QUOTA:"这批制盘额度已用完。已领号的盘仍可复检。",
  HARDWARE:"这只盘的硬件序列号已有制盘记录，请核对原盘或联系管理员。",
  FORMAT_REQUIRED:"请使用 0.4.37 或以上制作器。新盘须先格式化，核对新卷标识和 USB 硬件标识后才能领号。",
  REISSUE:"返工信息与原盘不符或已变更。请在原工位核对原盘、返工码及后台记录。",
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
  guard(user && keySessionRole(db,user,key)==="admin" &&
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

function own(a:Admin, record:Admin) {
  return a.userId===record.userId && a.workspaceId===record.workspaceId;
}
function validVolume(v:unknown):v is string {
  return typeof v==="string" && uuid.test(v) && v===v.toUpperCase() && v!=="00000000-0000-0000-0000-000000000000";
}
function validHardware(v:unknown):v is string {
  return typeof v==="string" && /^[a-f0-9]{64}$/.test(v);
}

type Original = Entry & {reissue:Reissue};
function reissueHash(code:string) {
  const text=code.toUpperCase().replace(/[\s-]/g,"");
  guard(/^ONER[0-9A-F]{32}$/.test(text),"VOUCHER",403);
  return hash("ONE-REISSUE-V1:"+text.slice(4));
}
function eligible(e:Entry, key:OneKeyDevice|undefined, admin:Admin) {
  if(!key || key.adminGrant || key.id===admin.deviceId || !own(admin,e) || !e.readyAt || !validVolume(e.volumeUUID) ||
    !validHardware(e.hardwareHash) || e.profile!=="the-one-v1" || e.replaces ||
    key.accessScope!=="personal" || key.serialNumber!==e.serial || key.volumeUUID!==e.volumeUUID)return false;
  return e.reissue ? key.status==="revoked" && e.reissue.oldDeviceId===key.id : key.status==="active";
}
function sessionOriginal(db:Database,pair:Pair,now:number) {
  if(!pair.reissue)return;
  const ref=pair.reissue;
  const e=db.factoryBook?.entries.find((item):item is Original=>item.reissue?.id===ref.id);
  guard(e && !pair.batchId && pair.admin && e.reissue.revision===ref.revision &&
    e.reissue.adminDeviceId===pair.admin.deviceId && Date.parse(e.reissue.expiresAt)>now &&
    eligible(e,db.oneKeyDevices.find(k=>k.id===e.reissue.oldDeviceId),pair.admin),"VOUCHER",403);
  return e;
}
function reissueBalance(original:Original) {
  return {batchId:original.reissue.id,reissueSerial:original.serial,label:"原盘返工",limit:1,
    remaining:original.reissue.replacedBy ? 0 : 1};
}

// Source UUIDs may repeat across a manufacturer's *blank* drives. The final
// UUID must be new, and a recorded hardware ID can only follow its own grant.
function checkMedia(entries:Entry[],original:Original|undefined,source:unknown,hardware:unknown,volume?:unknown) {
  guard(validVolume(source) && validHardware(hardware),"FORMAT_REQUIRED",409);
  if(original) {
    guard(!original.reissue.replacedBy && original.volumeUUID===source &&
      original.hardwareHash===hardware,"REISSUE",409);
    if(volume!==undefined)guard(original.reissue.checkedAt,"REISSUE",409);
  }
  guard(!entries.some(e=>e!==original && e.hardwareHash===hardware),"HARDWARE",409);
  guard(!entries.some(e=>e!==original && e.volumeUUID===source),"CONFLICT",409);
  if(volume!==undefined) {
    guard(validVolume(volume) && source!==volume,"FORMAT_REQUIRED",409);
    guard(!entries.some(e=>e.volumeUUID===volume || e.sourceVolumeUUID===volume),"CONFLICT",409);
  }
}
function batchHash(code:unknown) {
  guard(typeof code==="string" && code.length<=96,"VOUCHER",403);
  const digits=code.toUpperCase().replace(/[\s-]/g,"").replace(/^ONE/,"");
  guard(/^[0-9A-F]{32}$/.test(digits),"VOUCHER",403);
  return hash("ONE-FACTORY-V1:"+digits);
}
function validBatch(batch:Batch|undefined,now:number):asserts batch is Batch {
  guard(batch && !batch.revokedAt && !batch.archivedAt && !batch.deletedAt &&
    Date.parse(batch.expiresAt)>now,"VOUCHER",403);
}
function checkSpec(label:unknown,limit:unknown) {
  guard(typeof label==="string" && label.trim().length>0 && label.length<=60 && !/[\p{C}\p{Zl}\p{Zp}]/u.test(label));
  guard(typeof limit==="number" && Number.isSafeInteger(limit) && limit>0 && limit<=10000);
  return {label:label.trim(),limit};
}
function sessionBatch(db:Database,pair:Pair,now:number) {
  if(!pair.batchId)return;
  const batch=db.factoryBook?.batches?.find(b=>b.id===pair.batchId);
  validBatch(batch,now);
  guard(pair.admin && own(pair.admin,batch) && batch.deviceId===pair.admin.deviceId,"FORBIDDEN",403);
  return batch;
}
function balance(db:Database,batch:Batch) {
  // Derive usage from permanent reservations. A request replay, lost reply or
  // restarted station can neither refund nor consume a second unit.
  const used=(db.factoryBook?.entries??[]).filter(e=>e.batchId===batch.id && own(batch,e)).length;
  return {batchId:batch.id,label:batch.label,limit:batch.limit,remaining:Math.max(0,batch.limit-used)};
}
// The original reservation still consumes its one slot. Once the replacement
// passes inspection, the same slot points to the new unbound unit in every
// stock report. Keep the issue ledger intact for retries and duplicate checks.
function stockEntries(db:Database) {
  const entries=db.factoryBook?.entries??[];
  const bySerial=new Map(entries.map(e=>[e.serial,e]));
  const retired=new Set<string>();
  const origin=new Map<string,Entry>();
  for(const e of entries) {
    if(!e.replaces || !e.readyAt)continue;
    const prior=bySerial.get(e.replaces);
    if(!prior || !own(prior,e) || prior.reissue?.replacedBy!==e.serial ||
      prior.hardwareHash!==e.hardwareHash || prior.volumeUUID!==e.sourceVolumeUUID)continue;
    retired.add(prior.serial);
    origin.set(e.serial,prior);
  }
  return entries.filter(e=>!retired.has(e.serial)).map(e=>{
    const prior=origin.get(e.serial);
    return prior?{...e,batchId:prior.batchId}:e;
  });
}
function batchCounts(db:Database,records:Entry[]) {
  const activated=new Set(db.oneKeyDevices.map(d=>d.serialNumber));
  return {used:records.length,ready:records.filter(e=>e.readyAt).length,
    activated:records.filter(e=>activated.has(e.serial)).length};
}
function batchInfo(b:Batch,counts={used:0,ready:0,activated:0}) {
  return {id:b.id,label:b.label,limit:b.limit,...counts,remaining:Math.max(0,b.limit-counts.used),
    createdAt:b.createdAt,expiresAt:b.expiresAt,revokedAt:b.revokedAt,
    archivedAt:b.archivedAt,deletedAt:b.deletedAt,updatedAt:b.updatedAt};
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
  async status(input:Input) {
    const {pairId,sessionSecret,preflight,hardwareHash,volumeUUID,sourceVolumeUUID}=input;
    this.prune();
    const pair=typeof pairId==="string"?this.pairs.get(pairId):undefined;
    if(!pair || pair.hash!==secretHash(sessionSecret))return {status:"expired",expiresAt:new Date(this.now()).toISOString()};
    if(!pair.admin)return {status:"pending",expiresAt:new Date(pair.expires).toISOString()};
    const admin=pair.admin;
    const check=(db:Database)=>{
      const now=this.now();
      guard(pair.expires>now,"EXPIRED",401);
      authorize(db,admin);
      const batch=sessionBatch(db,pair,now);
      const original=sessionOriginal(db,pair,now);
      const allowance=batch?balance(db,batch):original?reissueBalance(original):undefined;
      if(preflight!==undefined) {
        guard(preflight==="the-one-v1");
        const entries=db.factoryBook?.entries??[];
        if(allowance)guard(allowance.remaining>0,"QUOTA",409);
        else guard(entries.filter(e=>e.sessionHash===pair.sessionHash).length<sessionLimit,"LIMIT",429);
        checkMedia(entries,original,sourceVolumeUUID,hardwareHash,volumeUUID);
        if(original && volumeUUID===undefined) {
          // Persist only the successful verification, never the old credential.
          // After erase, a restarted station must not need to read it again.
          guard(input.reissueDigest===original.digest && input.reissueDeviceId===original.reissue.oldDeviceId,"REISSUE",409);
          if(!original.reissue.checkedAt) {
            original.reissue.checkedAt=new Date(now).toISOString();
            db.factoryBook!.revision++;
          }
        }
      }
      return {status:"approved",expiresAt:new Date(pair.expires).toISOString(),
        ...(preflight?{profile:"the-one-v1",formatRequired:true}:{}),...allowance};
    };
    if(pair.reissue && preflight!==undefined && volumeUUID===undefined)return this.store.mutate(check);
    return check(await this.store.read());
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
  async createCode(input:Input,a:Admin) {
    const {label,limit}=checkSpec(input.label,input.limit);
    const {validDays}=input;
    guard(typeof validDays==="number" && Number.isSafeInteger(validDays) && validDays>0 && validDays<=365);
    const code="ONE-"+crypto.randomBytes(16).toString("hex").toUpperCase().match(/.{4}/g)!.join("-");
    const codeHash=batchHash(code);
    return this.store.mutate(db=>{
      authorize(db,a);
      const ts=this.now();
      const book=db.factoryBook??={revision:0,entries:[],batches:[]};
      const batch:Batch={...a,id:crypto.randomUUID(),label,limit,codeHash,
        createdAt:new Date(ts).toISOString(),expiresAt:new Date(ts+validDays*86400000).toISOString()};
      (book.batches??=[]).push(batch);
      book.revision++;
      db.auditLogs.push({id:uid("aud"),actorUserId:a.userId,workspaceId:a.workspaceId,
        targetType:"factory_batch",targetId:batch.id,action:"one-key.factory.code.created",
        createdAt:batch.createdAt,details:{limit,validDays}});
      return {code,item:batchInfo(batch)};
    });
  }
  async codes(a:Admin) {
    const db=await this.store.read();
    authorize(db,a);
    const devices=new Set(db.oneKeyDevices.map(d=>d.serialNumber));
    const counts=new Map<string,{used:number;ready:number;activated:number}>();
    for(const e of stockEntries(db)) {
      if(!e.batchId || !own(a,e))continue;
      const totals=counts.get(e.batchId)??{used:0,ready:0,activated:0};
      totals.used++;
      if(e.readyAt)totals.ready++;
      if(devices.has(e.serial))totals.activated++;
      counts.set(e.batchId,totals);
    }
    return {items:(db.factoryBook?.batches??[]).filter(b=>own(a,b)).map(b=>batchInfo(b,counts.get(b.id))).reverse()};
  }
  revokeCode(body:Input,a:Admin) {return this.manageCode("revoke",body,a);}
  async manageCode(action:BatchAction,body:Input,a:Admin) {
    return this.store.mutate(db=>{
      authorize(db,a);
      const book=db.factoryBook;
      const b=book?.batches?.find(candidate=>candidate.id===body.id && own(a,candidate));
      guard(book && b,"FORBIDDEN",403);
      const records=stockEntries(db).filter(e=>e.batchId===b.id && own(a,e));
      const now=this.now();
      const previous=b.updatedAt??b.createdAt;
      // Two edits (including retries of a relative extension) cannot consume the same version.
      const at=new Date(Math.max(now,Date.parse(previous)+1)).toISOString();
      const before={limit:b.limit,expiresAt:b.expiresAt};
      const visible=!b.deletedAt && !b.archivedAt;
      if(action==="update") {
        guard(visible && !b.revokedAt && body.expectedUpdatedAt===previous,"CONFLICT",409);
        const {label,limit}=checkSpec(body.label,body.limit);
        const {extendDays=0}=body;
        guard(typeof extendDays==="number" && Number.isSafeInteger(extendDays) && extendDays>=0 && extendDays<=365);
        guard(limit>=records.length,"QUOTA",409);
        b.label=label;
        b.limit=limit;
        if(extendDays)b.expiresAt=new Date(Math.max(now,Date.parse(b.expiresAt))+extendDays*86400000).toISOString();
      }else if(action==="archive") {
        guard(visible && (b.revokedAt || Date.parse(b.expiresAt)<=now || records.length>=b.limit) &&
          records.every(e=>e.readyAt),"CONFLICT",409);
        b.archivedAt=at;
      }else if(action==="delete") {
        // Retain the tombstone and digest. Restoring a row must never reissue its voucher.
        guard(!b.deletedAt && !records.length,"CONFLICT",409);
        b.revokedAt??=at;
        delete b.archivedAt;
        b.deletedAt=at;
      }else if(action==="restore") {
        guard(b.archivedAt || b.deletedAt,"CONFLICT",409);
        delete b.archivedAt;
        delete b.deletedAt;
      }else if(!b.revokedAt) {
        guard(visible,"CONFLICT",409);
        b.revokedAt=at;
      }else return {item:batchInfo(b,batchCounts(db,records))};
      b.updatedAt=at;
      const actions={revoke:"revoked",archive:"archived",delete:"deleted",restore:"restored",update:"updated"};
      book.revision++;
      db.auditLogs.push({id:uid("aud"),actorUserId:a.userId,workspaceId:a.workspaceId,
        targetType:"factory_batch",targetId:b.id,action:"one-key.factory.code."+actions[action],createdAt:at,
        details:{used:records.length,oldLimit:before.limit,oldExpiresAt:before.expiresAt,limit:b.limit,expiresAt:b.expiresAt}});
      return {item:batchInfo(b,batchCounts(db,records))};
    });
  }
  async createReissue({serial,expectedRevision}:Input,a:Admin) {
    guard(typeof serial==="string" && /^ONE-USB-F[0-9]{6}-[0-9]{4}$/.test(serial) &&
      Number.isSafeInteger(expectedRevision));
    const code="ONE-R-"+crypto.randomBytes(16).toString("hex").toUpperCase().match(/.{4}/g)!.join("-");
    return this.store.mutate(db=>{
      authorize(db,a);
      const book=db.factoryBook;
      const e=book?.entries.find(c=>c.serial===serial && own(a,c));
      guard(book && e,"FORBIDDEN",403);
      const key=db.oneKeyDevices.find(d=>d.serialNumber===serial);
      const prior=e.reissue;
      guard(key && eligible(e,key,a) && (prior?.revision??0)===expectedRevision &&
        !book.entries.some(next=>next.replaces===serial && next.readyAt),"CONFLICT",409);
      const now=this.now(), at=new Date(now).toISOString();
      if(!prior) {
        // Revoking only a matching personal unit, grant and audit share one commit.
        revokeDevice(db,key.id);
        db.auditLogs.push({id:uid("aud"),workspaceId:key.workspaceId,actorUserId:a.userId,
          action:"admin.one_key.revoked",targetType:"one_key_device",targetId:key.id,createdAt:at});
      }
      const grant:Reissue={id:prior?.id??crypto.randomUUID(),revision:(prior?.revision??0)+1,
        codeHash:reissueHash(code),adminDeviceId:a.deviceId,oldDeviceId:key.id,
        createdAt:prior?.createdAt??at,expiresAt:new Date(now+86400000).toISOString(),
        checkedAt:prior?.checkedAt,replacedBy:prior?.replacedBy};
      e.reissue=grant;
      book.revision++;
      db.auditLogs.push({id:uid("aud"),actorUserId:a.userId,workspaceId:a.workspaceId,
        targetType:"device",targetId:serial,action:"one-key.factory.reissue.created",
        createdAt:at,details:{revision:grant.revision,expiresAt:grant.expiresAt}});
      return {code,serial,expiresAt:grant.expiresAt};
    });
  }
  async redeem({code,sessionSecret}:Input) {
    const h=secretHash(sessionSecret);
    guard(typeof code==="string" && code.length<=96,"VOUCHER",403);
    const db=await this.store.read();
    this.prune();
    guard(this.pairs.size<256,"BUSY",429);
    guard(![...this.pairs.values()].some(p=>p.hash===h),"CONFLICT",409);
    const pairId=crypto.randomBytes(18).toString("base64url");
    const now=this.now();
    const pair:Pair={hash:h,sessionHash:hash(pairId),displayCode:"",expires:now+sessionTTL,attempts:0};
    let allowance;
    if(code.toUpperCase().replace(/[\s-]/g,"").startsWith("ONER")) {
      const digest=reissueHash(code);
      const source=db.factoryBook?.entries.find(e=>e.reissue?.codeHash===digest);
      guard(source?.reissue,"VOUCHER",403);
      const grant=source.reissue;
      pair.admin={userId:source.userId,workspaceId:source.workspaceId,deviceId:grant.adminDeviceId};
      pair.reissue={id:grant.id,revision:grant.revision};
      pair.expires=Math.min(pair.expires,Date.parse(grant.expiresAt));
      allowance=reissueBalance(sessionOriginal(db,pair,now)!);
    } else {
      const digest=batchHash(code);
      const b=db.factoryBook?.batches?.find(batch=>batch.codeHash===digest);
      validBatch(b,now);
      pair.admin={userId:b.userId,workspaceId:b.workspaceId,deviceId:b.deviceId};
      pair.batchId=b.id;
      pair.expires=Math.min(pair.expires,Date.parse(b.expiresAt));
      allowance=balance(db,b);
    }
    authorize(db,pair.admin);
    this.pairs.set(pairId,pair);
    return {pairId,status:"approved",expiresAt:new Date(pair.expires).toISOString(),...allowance};
  }
  async inventory(a:Admin,batchId?:unknown) {
    const db=await this.store.read();
    authorize(db,a);
    const devices=new Map(db.oneKeyDevices.map(d=>[d.serialNumber,d]));
    const entries=stockEntries(db).filter(e=>own(a,e));
    const names=new Map(db.factoryBook?.batches?.filter(b=>own(a,b)).map(b=>[b.id,b.label]));
    if(batchId!==undefined)guard(typeof batchId==="string" && names.has(batchId),"FORBIDDEN",403);
    return {items:entries.filter(e=>batchId===undefined || e.batchId===batchId).map(e=>{
      const key=devices.get(e.serial), replacement=e.reissue?.replacedBy;
      return {
      serial:e.serial,createdAt:e.createdAt,readyAt:e.readyAt,status:key?.status??receipt(e).status,
      profile:e.profile,batchId:e.batchId,batchLabel:e.batchId?names.get(e.batchId):undefined,
      formatted:!!e.sourceVolumeUUID && e.sourceVolumeUUID!==e.volumeUUID,
      canReissue:eligible(e,key,a),reissueRevision:e.reissue?.revision,
      replaces:e.replaces,replacedBy:replacement,
      reissueStatus:e.reissue?(replacement?"reserved":"pending"):undefined,
      hardwareRecorded:!!e.hardwareHash,gift:e.gift,giftGrantedAt:e.giftGrantedAt,
      giftStartsAt:e.giftStartsAt,giftEndsAt:e.giftEndsAt,giftAlreadyGranted:e.giftAlreadyGranted
      };
    }).reverse()};
  }
  private station(secret:unknown) {
    const h=secretHash(secret);
    this.prune();
    const pair=[...this.pairs.values()].find(p=>p.hash===h);
    const admin=pair?.admin;
    guard(pair && admin,"EXPIRED",401);
    return {pair,admin};
  }
  // A station may recover a pre-release double-click only against its exact
  // durable receipt. Never use reserve as a probe: a miss could issue a new Key.
  async inspection(secret:unknown,body:Input) {
    const {pair,admin}=this.station(secret);
    const {requestId,volumeUUID,digest,version,serial,profile,hardwareHash,sourceVolumeUUID}=body;
    guard(Object.keys(body).every(k=>["requestId","volumeUUID","digest","version","serial","profile",
      "hardwareHash","sourceVolumeUUID"].includes(k)) &&
      typeof requestId==="string" && uuid.test(requestId) && validVolume(volumeUUID) &&
      typeof digest==="string" && /^[0-9a-f]{64}$/.test(digest) &&
      typeof serial==="string" && /^ONE-USB-F\d{6}-\d{4}$/.test(serial) &&
      typeof version==="string" && /^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(version) &&
      profile==="the-one-v1" && validHardware(hardwareHash) &&
      (sourceVolumeUUID===undefined || (validVolume(sourceVolumeUUID) && sourceVolumeUUID!==volumeUUID)));
    const db=await this.store.read(), now=this.now();
    guard(pair.expires>now,"EXPIRED",401);
    authorize(db,admin);
    sessionBatch(db,pair,now);
    const original=sessionOriginal(db,pair,now);
    const entries=db.factoryBook?.entries??[];
    const matches=entries.filter(e=>e.requestId===requestId || e.serial===serial ||
      e.digest===digest || e.volumeUUID===volumeUUID);
    const [entry]=matches;
    guard(matches.length===1 && own(admin,entry) && entry.deviceId===admin.deviceId &&
      entry.batchId===pair.batchId && entry.replaces===original?.serial &&
      (!original || (original.reissue.checkedAt && original.reissue.replacedBy===serial &&
        original.volumeUUID===sourceVolumeUUID && original.hardwareHash===hardwareHash)) &&
      entry.requestId===requestId && entry.serial===serial && entry.digest===digest &&
      entry.volumeUUID===volumeUUID && entry.sourceVolumeUUID===sourceVolumeUUID &&
      entry.hardwareHash===hardwareHash && entry.version===version && entry.profile===profile &&
      entry.readyAt===undefined && !entry.reissue && !entry.giftGrantedAt &&
      !entries.some(e=>e!==entry && e!==original &&
        (e.hardwareHash===hardwareHash || e.volumeUUID===sourceVolumeUUID || e.sourceVolumeUUID===volumeUUID)) &&
      !activationTrust.grants.some(g=>g.digest===digest || g.serial===serial) &&
      !db.oneKeyDevices.some(d=>d.serialNumber.trim().normalize("NFKC").toUpperCase()===serial ||
        d.volumeUUID===volumeUUID),"CONFLICT",409);
    return {status:"reserved" as const,serial};
  }
  async write(secret:unknown,body:Input,release:boolean) {
    const {pair,admin}=this.station(secret);
    const {requestId,volumeUUID,digest,version,serial,profile,hardwareHash,sourceVolumeUUID}=body;
    if(!release) {
      guard(profile==="the-one-v1" || (!pair.batchId && profile===undefined));
      guard(hardwareHash===undefined || (profile==="the-one-v1" && typeof hardwareHash==="string" && /^[a-f0-9]{64}$/.test(hardwareHash)));
    }
    guard(typeof requestId==="string" && uuid.test(requestId) && validVolume(volumeUUID) &&
      typeof digest==="string" && /^[0-9a-f]{64}$/.test(digest));
    return this.store.mutate(db=>{
      guard(pair.expires>this.now(),"EXPIRED",401);
      authorize(db,admin);
      const batch=sessionBatch(db,pair,this.now());
      const original=sessionOriginal(db,pair,this.now());
      const answer=(e:Entry)=>original?{...receipt(e),...reissueBalance(original)}:
        batch?{...receipt(e),...balance(db,batch)}:receipt(e);
      const book=db.factoryBook??={revision:0,entries:[]};
      const entry=book.entries.find(e=>e.requestId===requestId);
      const at=new Date(this.now()).toISOString();
      if(entry) {
        guard(own(admin,entry) && entry.batchId===pair.batchId && entry.replaces===original?.serial &&
          (!original || original.reissue.replacedBy===entry.serial) &&
          entry.volumeUUID===volumeUUID && entry.digest===digest &&
          (release?entry.serial===serial:entry.version===version && entry.hardwareHash===hardwareHash &&
            entry.profile===profile && entry.sourceVolumeUUID===sourceVolumeUUID),"CONFLICT",409);
        if(!release || entry.readyAt)return answer(entry);
        entry.readyAt=at;
        book.revision++;
        db.auditLogs.push({id:uid("aud"),actorUserId:admin.userId,workspaceId:admin.workspaceId,
          targetType:"device",targetId:entry.serial,action:"one-key.factory.ready",createdAt:at});
        if(original) {
          const former=db.oneKeyDevices.find(d=>d.id===original.reissue.oldDeviceId);
          guard(former && former.status==="revoked" && former.serialNumber===original.serial &&
            former.accessScope==="personal" && former.volumeUUID===entry.sourceVolumeUUID &&
            entry.hardwareHash===original.hardwareHash,"REISSUE",409);
          delete former.trustedInstallations;
          former.returnedToStockAt=at;
          db.auditLogs.push({id:uid("aud"),actorUserId:admin.userId,workspaceId:admin.workspaceId,
            targetType:"device",targetId:entry.serial,action:"one-key.factory.reissued",createdAt:at,
            details:{originalSerial:original.serial}});
        }
        return answer(entry);
      }
      guard(!release,"CONFLICT",409);
      guard(typeof version==="string" && /^\d{1,3}\.\d{1,3}\.\d{1,4}$/.test(version));
      guard(!book.entries.some(e=>e.digest===digest) &&
        !activationTrust.grants.some(e=>e.digest===digest),"CONFLICT",409);
      if(batch)guard(balance(db,batch).remaining>0,"QUOTA",409);
      else guard(book.entries.filter(e=>e.sessionHash===pair.sessionHash).length<sessionLimit,"LIMIT",429);
      // Old reservations can finish above. No obsolete client may start a
      // new issue without the hardware and before/after format measurements.
      guard(profile==="the-one-v1" && validVolume(sourceVolumeUUID) && validHardware(hardwareHash),"FORMAT_REQUIRED",409);
      checkMedia(book.entries,original,sourceVolumeUUID,hardwareHash,volumeUUID);
      const newEntry:Entry={...admin,requestId,volumeUUID,digest,version,sourceVolumeUUID,hardwareHash,
        ...(batch?{batchId:batch.id}:{}),
        ...(original?{replaces:original.serial}:{}),
        profile,gift:"standard-monthly",serial:nextSerial(db,this.now()),createdAt:at,sessionHash:pair.sessionHash};
      if(original)original.reissue.replacedBy=newEntry.serial;
      book.entries.push(newEntry);
      book.revision++;
      return answer(newEntry);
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
        guard(++bucket.count<=(path==="pair" || path==="redeem"?16:120),"BUSY",429);
        res.json(await handler(req));
      }catch(e){
        const err=e instanceof FactoryError?e:new FactoryError("UNAVAILABLE",503);
        res.status(err.status).json({error:err.message,code:err.code});
      }
    });
  }
  post("pair",r=>factory.pair(r.body));
  post("redeem",r=>factory.redeem(r.body));
  const confirm=(r:Request)=>{
    guard(r.get("X-ONE-Factory-Confirm")==="yes","FORBIDDEN",403);
    return scope(r);
  };
  post("codes",r=>factory.codes(scope(r)),true);
  post("codes/create",r=>factory.createCode(r.body,confirm(r)),true);
  post("reissue/create",r=>factory.createReissue(r.body,confirm(r)),true);
  for(const action of ["revoke","update","archive","delete","restore"] as const)
    post("codes/"+action,r=>factory.manageCode(action,r.body,confirm(r)),true);
  post("status",r=>factory.status(r.body));
  post("approve",r=>{
    guard(r.get("X-ONE-Factory-Confirm")==="yes","FORBIDDEN",403);
    return factory.approve(r.body,scope(r));
  },true);
  post("inventory",r=>factory.inventory(scope(r),r.body.batchId),true);
  const bearer=(r:Request)=>/^Bearer ([A-Za-z0-9_-]{43})$/.exec(r.get("Authorization")??"")?.[1];
  post("inspection",r=>factory.inspection(bearer(r),r.body));
  for(const op of ["reserve","release"])post(op,r=>factory.write(bearer(r),r.body,op==="release"));
}
