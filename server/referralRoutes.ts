import {createHash,createPublicKey,verify} from 'node:crypto';
import type {Express,RequestHandler,Response} from 'express';
import type {Database,User} from './types.js';
import type {Store} from './db.js';
import {activationTrust} from './oneActivationTrust.js';
import {isListedKey} from './oneKeyAccess.js';
import {manualSale,confirmOffline,refundOffline,assignSerial,auditSales,check,configureSeller,invoiceable,linkedUser,personal,recordSale,registerSeller,resolveSeller,SalesError,sellerOwner,type Form} from './referrals.js';
import {openStatements,settlementBatch,closeDue,dueMonth,localMonth,project,publicStatement,recordPaymentRefund,releaseHardware,reviewStatement,totals} from './referralStatements.js';

type Trust={appId:string;verificationKey:string;grants:readonly {serial:string}[]};
function receiver(store:Store,trust:Trust,clock:()=>number){
  const key=createPublicKey({key:Buffer.from(trust.verificationKey,'base64'),format:'der',type:'spki'});
  const seen=new Map<string,number>();
  return async(b:Form,sig:unknown)=>{
    const now=clock(),{action,appId,openId,payload,timestamp,requestId}=b;
    check(appId===trust.appId&&typeof openId==='string'&&/^[A-Za-z0-9_-]{8,128}$/.test(openId)&&
      (action==='mine'||action==='resolve'||action==='order'||action==='devices')&&typeof timestamp==='number'&&Number.isSafeInteger(timestamp)&&
      Math.abs(now-timestamp)<=60000&&typeof requestId==='string'&&/^[a-f0-9]{32}$/.test(requestId)&&
      typeof sig==='string'&&/^[A-Za-z0-9_-]{86}$/.test(sig)&&payload&&typeof payload==='object'&&!Array.isArray(payload),
      '请求验证失败','UNAUTHORIZED');
    const canonical=JSON.stringify(['ONE-REFERRAL-V1',action,appId,openId,payload,timestamp,requestId]);
    const raw=Buffer.from(sig,'base64url');
    check(raw.toString('base64url')===sig&&verify(null,Buffer.from(canonical),key,raw),'请求验证失败','UNAUTHORIZED');
    for(const [id,expires] of seen)if(expires<=now)seen.delete(id);
    check(!seen.has(requestId)&&seen.size<10000,'请求已使用','UNAUTHORIZED');seen.set(requestId,timestamp+60001);
    const subject=createHash('sha256').update(JSON.stringify(['wx',appId,openId])).digest('hex');
    const data=payload as Form;
    // Lost Keys must be identifiable without a Key session, a purchase or a referral account.
    if(action==='devices'){
      check(Object.keys(data).length===0);
      const db=await store.read(),owner=linkedUser(db,subject);
      check(owner,'请先绑定 ONE 账号','NOT_LINKED');
      const devices=db.oneKeyDevices
        .filter(d=>d.userId===owner.id&&d.workspaceId===owner.defaultWorkspaceId)
        .filter(isListedKey)
        .map(({serialNumber,status,createdAt,lastUsedAt,revokedAt})=>({serialNumber,status,createdAt,lastUsedAt,revokedAt}))
        .sort((a,b)=>Number(a.status==='revoked')-Number(b.status==='revoked')||b.createdAt.localeCompare(a.createdAt));
      return {oneNumber:owner.oneNumber,devices};
    }
    if(action==='resolve')return resolveSeller(await store.read(),subject,data.code);
    if(action==='order'){
      await store.mutate(db=>{recordSale(db,subject,data,now);});return {ok:true};
    }
    const db=await store.read(),u=linkedUser(db,subject);
    check(u,'请先绑定 ONE 账号','NOT_LINKED');
    if(!db.referralBook?.sellers.some(s=>s.userId===u.id))await store.mutate(d=>{
      const current=linkedUser(d,subject);check(current,'请先绑定 ONE 账号','NOT_LINKED');registerSeller(d,current,now);
    });
    const latest=await store.read(),account=linkedUser(latest,subject);
    check(account,'账号不可用','NOT_LINKED');
    return ownReport(latest,account,clock());
  };
}
export function ownReport(db:Database,u:User,now:number){
  const book=db.referralBook,s=book?.sellers.find(s=>s.userId===u.id&&s.workspaceId===u.defaultWorkspaceId);
  check(book&&s&&sellerOwner(db,s)&&!u.analyticsExcluded,'请先开通推荐','NOT_LINKED');
  const posted=book.statements.filter(t=>t.userId===s.userId&&t.workspaceId===s.workspaceId).map(publicStatement);
  const open=openStatements(db,now).filter(b=>b.userId===s.userId&&b.workspaceId===s.workspaceId)
    .map(b=>({month:b.month,status:b.status,...totals(b.lines)}));
  const bills=[...open,...posted.reverse()];
  return {code:s.code,active:s.active,rateBps:s.rateBps,totalCents:bills.reduce((n,b)=>n+b.totalCents,0),bills};
}
export function salesReport(db:Database,now:number,grants:Trust['grants']=activationTrust.grants){
  const b=db.referralBook;
  const {lines,reviewCount}=project(db,now);
  const sellers=(b?.sellers??[]).map(s=>{
    const user=sellerOwner(db,s);
    const billed=b!.statements.filter(t=>t.userId===s.userId&&t.workspaceId===s.workspaceId);
    return {userId:s.userId,oneNumber:user?.oneNumber,linked:!!user?.wechatBinding,code:s.code,rateBps:s.rateBps,active:s.active,
      customers:b!.bindings.filter(a=>a.sellerId===s.userId).length,
      paidCents:billed.filter(t=>t.status==='paid').reduce((n,t)=>n+totals(t.lines).totalCents,0),
      pendingCents:billed.filter(t=>t.status!=='paid').reduce((n,t)=>n+totals(t.lines).totalCents,0),
      ...totals(lines.get(s.userId)??[])};
  });
  const sellerNumber=(id?:string)=>id?sellers.find(s=>s.userId===id)?.oneNumber??'待核对':'直销';
  const orders=(b?.orders??[]).map(o=>({
    orderNo:o.orderNo,seller:sellerNumber(o.sellerId),rateBps:o.rateBps,status:o.status,paidAt:o.paidAt,channel:o.channel,
    releasedAt:o.releasedAt,orderOnly:o.orderOnly,units:o.units.map((u,i)=>({item:i+1,serial:u.serial,paidCents:u.cents,netCents:invoiceable(u),
      activeAt:u.activation?.at,oneNumber:u.activation?sellerOwner(db,u.activation)?.oneNumber:undefined}))
  })).sort((x,y)=>y.paidAt.localeCompare(x.paidAt));
  const assigned=new Set((b?.orders??[]).flatMap(o=>o.units.flatMap(u=>[u.serial,...u.retired??[]])));
  const issued=new Set(db.oneKeyDevices.map(d=>d.serialNumber.trim().toUpperCase()));
  const inventory=grants.map(g=>g.serial).filter(n=>!issued.has(n)&&!assigned.has(n));
  const bindings=(b?.bindings??[]).map(a=>({seller:sellerNumber(a.sellerId),customer:sellerOwner(db,a)?.oneNumber,
    boundAt:a.boundAt,source:a.source}));
  const draft=openStatements(db,now).map(d=>({userId:d.userId,seller:sellerNumber(d.userId),month:d.month,
    status:d.status,lines:d.lines,...totals(d.lines)}));
  const statements=(b?.statements??[]).map(t=>({...publicStatement(t),userId:t.userId,seller:sellerNumber(t.userId),
    lines:t.lines,issuedAt:t.issuedAt,receipt:t.receipt,
    ...t.status==='paid'?{}:{netCents:settlementBatch(db,t).netCents,months:settlementBatch(db,t).batch.map(r=>r.month).join(',')}})).reverse();
  return {revision:b?.revision??0,reviewCount,month:localMonth(now),closedThrough:b?.closedThrough,
    orders,inventory,bindings,sellers,statements,draft};
}
function fail(res:Response,e:unknown,external=false){
  if(e instanceof SalesError){
    const code=e.code;
    return res.status(code==='UNAUTHORIZED'?403:code==='CONFLICT'?409:code==='UNAVAILABLE'?503:400)
      .json(external?{error:code}:{error:e.message,code});
  }
  return res.status(503).json({error:external?'UNAVAILABLE':'暂时无法核对销售数据，请刷新后重试'});
}
export function installReferralRoutes(app:Express,admin:readonly RequestHandler[],keyAuth:readonly RequestHandler[],store:Store,
  trust:Trust=activationTrust,clock:()=>number=Date.now){
  const handle=receiver(store,trust,clock);
  app.post('/api/referrals/wechat',async(req,res)=>{
    res.set('Cache-Control','private, no-store');
    try{
      // A shop order can carry 999 unit amounts and 999 refund amounts (up to 8 digits each).
      const limit=req.body?.action==='order'?20*1024:8192;
      check(req.is('application/json')&&req.body&&JSON.stringify(req.body).length<=limit,'请求无效');
      res.json(await handle(req.body,req.get('X-ONE-Signature')));
    }catch(e){fail(res,e,true);}
  });
  app.post('/api/me/referrals',...keyAuth,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      const at=clock(),uid=req.user!.id;
      const owner=(db:Database)=>{
        const u=personal(db,db.users.find(x=>x.id===uid),req.workspaceId);
        check(u&&u.wechatBinding?.workspaceId===req.workspaceId,'请先在我的 ONE Key 绑定微信','NOT_LINKED');return u;
      };
      await store.mutate(db=>{registerSeller(db,owner(db),at);});
      const db=await store.read();res.json(ownReport(db,owner(db),at));
    }catch(e){fail(res,e);}
  });
  const base='/api/admin/referrals';
  app.get(base,...admin,async(_req,res)=>{
    res.set('Cache-Control','no-store');
    try{res.json(salesReport(await store.read(),clock(),trust.grants));}catch(e){fail(res,e);}
  });
  app.post(base,...admin,async(req,res)=>{
    res.set('Cache-Control','no-store');
    try{
      const p=req.body as Form;
      check(req.is('application/json')&&p&&typeof p==='object'&&!Array.isArray(p)&&JSON.stringify(p).length<8192);
      await store.mutate(db=>{
        const now=clock();
        check(p.revision===(db.referralBook?.revision??0),'销售数据已变化，请刷新后确认','CONFLICT');
        const actor=personal(db,db.users.find(u=>u.id===req.user!.id),req.workspaceId);
        check(actor?.role==='admin','请使用超管账号','UNAUTHORIZED');
        switch(p.action){
          case 'manual':manualSale(db,p,now);break;
          case 'offlineDelivery':confirmOffline(db,p,now);break;
          case 'offlineRefund':refundOffline(db,p,now);break;
          case 'configure':configureSeller(db,p,now);break;
          case 'assign':assignSerial(db,p,now,trust.grants);break;
          case 'release':releaseHardware(db,p,now);break;
          case 'paymentRefund':recordPaymentRefund(db,p,now);break;
          case 'review':reviewStatement(db,p,actor.id,now);break;
          case 'close':closeDue(db,now);break;
          default:check(false);
        }
        auditSales(db,actor,p.action,now,typeof p.orderNo==='string'&&/^[A-Z0-9_-]{6,64}$/.test(p.orderNo)?p.orderNo:undefined);
      });
      res.json({ok:true});
    }catch(e){fail(res,e);}
  });
}
export function startMonthlyRun(store:Store){
  let busy=false;
  const run=async()=>{
    if(busy)return;busy=true;
    try{
      const now=Date.now();
      if(dueMonth(await store.read(),now))await store.mutate(db=>closeDue(db,now));
    }catch{console.error('ONE monthly statements awaiting retry');}finally{busy=false;}
  };
  void run();
  return setInterval(run,3600000).unref();
}
