import crypto from "node:crypto";
import type { Store } from "./db.js";
import type { Database, User } from "./types.js";
import { hashPassword, uid } from "./security.js";
import { validInstallationId } from "./oneKeyInstallation.js";
import { activationReserved, recordReferralActivation } from "./referrals.js";
import { activationTrust } from "./oneActivationTrust.js";
import { activeSessionKey, keySessionRole } from "./oneKeyAccess.js";

type Trust = { appId: string; verificationKey: string; grants: readonly {serial: string; digest: string}[] };
type Input = Record<string, unknown>;
type Owner = {userId: string; workspaceId: string; deviceId: string; installationId: string};
type Target = {kind:"device"; serial: string; publicKey: string; installationId: string} | ({kind:"link"} & Owner);
type Session = {
  id: string; scene: string; displayCode: string; nonce: string; expires: number;
  target: Target; subject?: string; active?: Owner; recovering?: boolean; awaitingLink?: boolean;
};
const hash = (s: string) => crypto.createHash("sha256").update(s).digest("hex");
const token = (size = 18) => crypto.randomBytes(size).toString("base64url");
const ttl = 5 * 60_000;
export class ActivationError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}
function guard(condition: unknown, code="INVALID_REQUEST", status=400): asserts condition {
  if (!condition) throw new ActivationError(code, status);
}
function encoded(v: unknown, bytes: number): v is string {
  return typeof v === "string" && v.length === Math.ceil(bytes * 4 / 3) &&
    Buffer.from(v, "base64url").toString("base64url") === v;
}
function owner(db: Database, id: string, workspaceId: string) {
  const user = db.users.find(u=>u.id === id && u.enabled && (u.role === "user" || u.role === "admin") && u.defaultWorkspaceId === workspaceId);
  guard(user && db.workspaces.some(w=>w.id === workspaceId && w.kind !== "company" && w.status === "active") &&
    db.workspaceMembers.some(m=>m.userId === id && m.workspaceId === workspaceId && m.role === "owner" && m.status !== "disabled"),
    "IDENTITY_CONFLICT", 409);
  return user;
}
function checkKey(db: Database, scope: Owner, purpose: "link" | "device") {
  const device = activeSessionKey(db, scope.userId, scope.workspaceId, scope.deviceId);
  guard(device && validInstallationId(scope.installationId), "UNAVAILABLE", 409);
  const user = owner(db, scope.userId, scope.workspaceId);
  if (purpose === "link" && user.role === "admin") {
    guard(keySessionRole(user, device) === "admin", "UNAUTHORIZED", 403);
  }
  return user;
}
function findLinked(db: Database, subject: string) {
  const matches = db.users.filter(u=>u.wechatBinding?.subjectHash === subject);
  guard(matches.length <= 1, "IDENTITY_CONFLICT", 409);
  const u = matches[0];
  if (u) return owner(db, u.id, u.wechatBinding!.workspaceId);
}
function bind(db: Database, user: User, subject: string, at: string) {
  guard(!user.wechatBinding || user.wechatBinding.subjectHash === subject, "IDENTITY_CONFLICT",409);
  if (!user.wechatBinding) {
    user.wechatBinding = {subjectHash:subject,workspaceId:user.defaultWorkspaceId,linkedAt:at};
    db.auditLogs.push({id:uid("aud"),actorUserId:user.id,workspaceId:user.defaultWorkspaceId,
      targetType:"user",targetId:user.id,action:"wechat.linked",createdAt:at});
  }
}
function newPersonalAccount(db: Database, createdAt: string) {
  const workspaceId = uid("wsp");
  const username = "one_" + crypto.randomBytes(7).toString("hex");
  const user: User = {id:uid("usr"),username,role:"user",enabled:true,createdAt,registrationOrigin:"wechat",
    passwordHash:hashPassword(token(32)),defaultWorkspaceId:workspaceId};
  db.users.push(user);
  db.workspaces.push({id:workspaceId,name:"我的 ONE",kind:"personal",slug:workspaceId,status:"active",createdAt,updatedAt:createdAt});
  db.workspaceMembers.push({id:uid("wsm"),workspaceId,userId:user.id,role:"owner",createdAt});
  db.powerAccounts.push({id:uid("pwa"),workspaceId,userId:user.id,balanceMicros:0,paidBalanceMicros:0,reservedMicros:0,createdAt,updatedAt:createdAt});
  return user; // Store assigns the permanent number in the same transaction.
}

// Only short-lived rendezvous live here. A restart invalidates pending QR codes.
// The durable authority is the original account binding and unique Key serial.
export class OneActivation {
  private sessions = new Map<string,Session>();
  private receipts = new Map<string,number>();
  private verifier: crypto.KeyObject;
  private serialByDigest: Map<string,string>;
  constructor(private store: Store, private trust: Trust = activationTrust, private now=Date.now) {
    this.serialByDigest=new Map(trust.grants.map(g=>[g.digest,g.serial]));
    this.verifier=crypto.createPublicKey({key:Buffer.from(trust.verificationKey,"base64"),format:"der",type:"spki"});
  }
  private prune() {
    const t=this.now();
    for (const [id,s] of this.sessions) if (s.expires<=t) this.sessions.delete(id);
    for (const [id,till] of this.receipts) if (till<=t) this.receipts.delete(id);
  }
  private open(target:Target) {
    this.prune();
    const prior = [...this.sessions.values()].find(({target:t})=>t.kind==="device" && target.kind==="device"
      ? t.serial===target.serial : t.kind==="link" && target.kind==="link" && t.userId===target.userId);
    if (prior) {
      guard(JSON.stringify(prior.target)===JSON.stringify(target),"ALREADY_CLAIMED",409);
      return prior;
    }
    guard(this.sessions.size<300,"RATE_LIMIT",429);
    const s:Session={target,id:token(),nonce:token(32),scene:token(),displayCode:String(crypto.randomInt(1000,10000)),expires:this.now()+ttl};
    this.sessions.set(s.id,s);
    return s;
  }
  private byScene(scene:unknown) {
    guard(encoded(scene,18));
    this.prune();
    return [...this.sessions.values()].find(s=>s.scene===scene && !s.recovering);
  }
  // A QC read must never open a session, reserve a ticket or disclose its owner.
  async check({ticket}:Input) {
    guard(encoded(ticket,32));
    const serial=this.serialByDigest.get(hash(ticket));
    const unavailable={status:"unavailable"} as const;
    if (!serial) return unavailable;
    const db=await this.store.read();
    this.prune();
    if (activationReserved(db,serial)||db.oneKeyDevices.some(d=>d.serialNumber.trim().normalize("NFKC").toUpperCase()===serial.toUpperCase()) ||
        [...this.sessions.values()].some(s=>s.target.kind==="device" && s.target.serial===serial)) {
      return unavailable;
    }
    return {status:"ready",serial} as const;
  }
  async start({ticket,publicKeyRaw,installationId}:Input) {
    guard(encoded(ticket,32) && encoded(publicKeyRaw,32) && validInstallationId(installationId));
    const serial=this.serialByDigest.get(hash(ticket));
    guard(serial,"UNAUTHORIZED",403);
    const publicKey=crypto.createPublicKey({format:"jwk",key:{kty:"OKP",crv:"Ed25519",x:publicKeyRaw}})
      .export({format:"pem",type:"spki"}).toString();
    const db=await this.store.read();
    guard(!activationReserved(db,serial),"ALREADY_CLAIMED",409);
    const device=db.oneKeyDevices.find(d=>d.serialNumber.toLowerCase()===serial.toLowerCase());
    if(device) guard(device.status==="active" && device.publicKey===publicKey,"ALREADY_CLAIMED",409);
    guard(!db.oneKeyDevices.some(d=>d.publicKey===publicKey && d.id!==device?.id),"ALREADY_CLAIMED",409);
    const s=this.open({kind:"device",serial,installationId,publicKey});
    if(device && !s.subject) s.recovering=true;
    return {activationId:s.id,nonce:s.nonce,scene:s.scene,displayCode:s.displayCode,
      expiresAt:new Date(s.expires).toISOString(),alreadyActive:Boolean(device)};
  }
  async startLink(scope:Owner) {
    const user=checkKey(await this.store.read(),scope,"link");
    if(user.wechatBinding) return {status:"active" as const};
    const s=this.open({kind:"link",...scope});
    return {status:"pending" as const,scene:s.scene,displayCode:s.displayCode};
  }
  screen({scene,displayCode}:Input) {
    const s=this.byScene(scene);
    if(!s || displayCode!==s.displayCode) return {status:"expired" as const};
    return {status:s.active?"active":s.subject?"confirmed":"pending",kind:s.target.kind,expiresAt:new Date(s.expires).toISOString()};
  }
  private verifiedSubject(b:Input, signature:unknown) {
    const {action,scene,appId,openId,displayCode,timestamp,requestId}=b;
    guard(appId===this.trust.appId && typeof openId==="string" && /^[a-zA-Z0-9_-]{8,128}$/.test(openId) &&
      typeof timestamp==="number" && Number.isSafeInteger(timestamp) && Math.abs(this.now()-timestamp)<=60_000 &&
      typeof requestId==="string" && /^[a-f0-9]{32}$/.test(requestId) && encoded(signature,64) && encoded(scene,18) &&
      (action==="confirm" ? typeof displayCode==="string" && /^\d{4}$/.test(displayCode) :
        (action==="preview" || action==="status") && displayCode===undefined),"UNAUTHORIZED",403);
    const message=JSON.stringify(["ONE-WECHAT-V1",action,scene,appId,openId,displayCode||"",timestamp,requestId]);
    guard(crypto.verify(null,Buffer.from(message),this.verifier,Buffer.from(signature,"base64url")),"UNAUTHORIZED",403);
    this.prune();
    guard(!this.receipts.has(requestId),"UNAUTHORIZED",403);
    guard(this.receipts.size<10_000,"RATE_LIMIT",429);
    this.receipts.set(requestId,timestamp+60_001);
    return hash(JSON.stringify(["wx",appId,openId]));
  }
  async wechat(body:Input,signature:unknown) {
    const subject=this.verifiedSubject(body,signature);
    const db=await this.store.read();
    const s=this.byScene(body.scene);
    if(!s) return {status:"expired"};
    guard(!s.subject || s.subject===subject,"ALREADY_CLAIMED",409);
    if(s.active){
      const user=checkKey(db,s.active,s.target.kind);
      guard(user.wechatBinding?.subjectHash===subject,"IDENTITY_CONFLICT",409);
      return {status:"active",kind:s.target.kind,oneNumber:user.oneNumber};
    }
    const linked=findLinked(db,subject);
    if(s.target.kind==="link") {
      const user=checkKey(db,s.target,"link");
      guard((!linked || linked.id===user.id) && (!user.wechatBinding || user.wechatBinding.subjectHash===subject),"IDENTITY_CONFLICT",409);
    }
    if(body.action==="confirm"){
      guard(s.displayCode===body.displayCode,"CODE_MISMATCH",409);
      s.subject=subject;
    }
    return s.subject ? {status:"confirmed",kind:s.target.kind} : {status:"pending",kind:s.target.kind,displayCode:s.displayCode};
  }
  async finishLink(scope:Owner,body:Input) {
    const s=this.byScene(body.scene);
    guard(s && s.target.kind==="link" && s.displayCode===body.displayCode && s.subject,"SCENE_EXPIRED",409);
    const {target,subject}=s;
    guard(target.userId===scope.userId && target.workspaceId===scope.workspaceId &&
      target.installationId===scope.installationId && target.deviceId===scope.deviceId,"UNAUTHORIZED",403);
    await this.store.mutate(db=>{
      guard(this.now()<s.expires,"SCENE_EXPIRED",409);
      const user=checkKey(db,scope,"link"), linked=findLinked(db,subject);
      guard(!linked || linked.id===user.id,"IDENTITY_CONFLICT",409);
      bind(db,user,subject,new Date(this.now()).toISOString());
    });
    s.active=scope;
    return {status:"active"};
  }
  async finish({activationId,installationId,signature}:Input){
    guard(encoded(activationId,18) && validInstallationId(installationId) && encoded(signature,64));
    this.prune();
    const s=this.sessions.get(activationId);
    if(!s) return {status:"expired"};
    const t=s.target;
    guard(t.kind==="device" && t.installationId===installationId,"UNAUTHORIZED",403);
    const msg=["ONE-ACTIVATE-V1",s.id,installationId,s.nonce].join("\n");
    guard(crypto.verify(null,Buffer.from(msg),t.publicKey,Buffer.from(signature,"base64url")),"UNAUTHORIZED",403);
    if(!s.subject && !s.recovering) return {status:"pending"};
    const recover=(db:Database)=>{
      const device=db.oneKeyDevices.find(d=>d.serialNumber===t.serial);
      if(!device || device.status!=="active" || device.publicKey!==t.publicKey) return;
      const {id:deviceId,userId,workspaceId}=device;
      const user=owner(db,userId,workspaceId);
      guard(user.wechatBinding && (!s.subject || user.wechatBinding.subjectHash===s.subject),"IDENTITY_CONFLICT",409);
      return {deviceId,userId,workspaceId,installationId};
    };
    if(s.recovering || s.active) {
      const found=recover(await this.store.read());
      return found ? {status:"active",deviceId:found.deviceId} : {status:"revoked"};
    }
    const subject=s.subject;
    guard(subject);
    const result=await this.store.mutate(db=>{
      guard(this.now()<s.expires,"SCENE_EXPIRED",409);
      guard(!activationReserved(db,t.serial),"ALREADY_CLAIMED",409);
      if(db.oneKeyDevices.some(d=>d.serialNumber.toLowerCase()===t.serial.toLowerCase()))return recover(db);
      guard(!db.oneKeyDevices.some(d=>d.publicKey===t.publicKey),"ALREADY_CLAIMED",409);
      const at=new Date(this.now()).toISOString();
      const linked=findLinked(db,subject);
      // If the phone already approved an existing-account link, let that
      // computer finish before a simultaneous USB can create a second account.
      if (!linked && (s.awaitingLink || [...this.sessions.values()].some(other => other.target.kind === "link" &&
        other.subject === subject && other.expires > this.now() && !other.active))) {
        s.awaitingLink = true;
        return "pending" as const;
      }
      const user=linked??newPersonalAccount(db,at);
      bind(db,user,subject,at);
      const deviceId=uid("dev"),workspaceId=user.defaultWorkspaceId,userId=user.id;
      db.oneKeyDevices.push({id:deviceId,userId,workspaceId,serialNumber:t.serial,accessScope:"personal",
        publicKey:t.publicKey,status:"active",createdAt:at});
      db.auditLogs.push({id:uid("aud"),actorUserId:userId,workspaceId,action:"one-key.activated",
        targetType:"device",targetId:deviceId,createdAt:at});
      recordReferralActivation(db,t.serial,user,at);
      return {deviceId,workspaceId,userId,installationId};
    });
    if(result === "pending") return {status:"pending"};
    if(!result) return {status:"revoked"};
    s.active=result;
    return {status:"active",deviceId:result.deviceId};
  }
}
