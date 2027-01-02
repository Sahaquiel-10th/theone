import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import type { Database } from "./types.js";
import { installAdminPaymentRoutes, installPaymentRoutes } from "./paymentRoutes.js";
import { installMemberAccountRoutes } from "./membershipRoutes.js";
import { activateMembershipOnly } from "./memberships.js";

test("personal top-up requires authenticated owner, keeps one order across tabs and credits once after verification", async t=>{
  // Only the fake transport below sees this fixture, never the payment network.
  for(const [name,value] of Object.entries({APP_ID:'app',MCH_ID:'m',MERCHANT_SERIAL_NO:'mock',PRIVATE_KEY_PATH:'mock',
    PUBLIC_KEY_ID:'mock',PUBLIC_KEY_PATH:'mock',API_V3_KEY:'x'.repeat(32),NOTIFY_URL:'https://example.invalid/notify'})){
    const key='WECHAT_PAY_'+name,old=process.env[key];process.env[key]=value;
    t.after(()=>{if(old===undefined) delete process.env[key];else process.env[key]=old;});
  }
  const users=[{id:'u',enabled:true},{id:'v',enabled:true}];
  const scopes=[{workspaceId:'w',userId:'u'},{workspaceId:'w2',userId:'v'},{workspaceId:'c',userId:'u'}];
  const db={users,settings:{rechargeCnyPerPower:5},workspaceMembers:scopes,
    workspaces:[{id:'w',status:'active'},{id:'w2',status:'active'},{id:'c',kind:'company',status:'active'}],
    powerAccounts:scopes.map(s=>({...s,balanceMicros:0})),rechargeOrders:[],modelUsageRecords:[],powerLedger:[],auditLogs:[]} as unknown as Database;
  activateMembershipOnly(db);
  const app=express();app.use(express.json());
  const auth:express.RequestHandler=(req,res,next)=>{
    const who=Number(req.headers.authorization);
    if(!scopes[who])return res.sendStatus(401);
    req.workspaceId=scopes[who].workspaceId;req.user={id:scopes[who].userId} as any;next();
  };
  let posts=0,checks=0;
  const remote={out_trade_no:'',trade_state:'NOTPAY',appid:'app',mchid:'m',amount:{total:1050,currency:'CNY'},transaction_id:'fixture-tx'};
  for(const prefix of ['/api/me','/api/visitors']){
    const store={read:async()=>db,mutate:async<T>(f:(d:Database)=>T)=>f(db)};
    installMemberAccountRoutes(app,[auth],store,prefix);
    installPaymentRoutes(app,[auth],store,prefix,async(method,path,data)=>{
      if(method==='POST'){
        posts++;const payload=data as any;assert.equal(path,'/v3/pay/transactions/native');
        assert.equal(payload.amount.total,1050);remote.out_trade_no=payload.out_trade_no;
        return {code_url:'weixin://wxpay/local_fixture'};
      }
      checks++;return remote;
    });
  }
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>{server.closeAllConnections();server.close();});
  const base='http://127.0.0.1:'+(server.address() as any).port+'/api/';
  const call=(path:string,body?:object,auth='0',prefix='me')=>fetch(base+prefix+'/'+path,{
    method:body?'POST':'GET',headers:{authorization:auth,'content-type':'application/json'},body:body?JSON.stringify(body):undefined});
  const pay='payments/wechat',request={topUpFen:1050,operationId:'first-payment-0001',workspaceId:'w2',userId:'v',rate:1,requestedMicros:900e6};
  assert.equal((await(await call('membership')).json()).topUpCnyPerPower,7);
  assert.equal((await(await call('membership',undefined,'0','visitors')).json()).topUpCnyPerPower,undefined);
  assert.equal((await call(pay,request,'anonymous')).status,401);
  assert.equal((await call(pay,request,'2')).status,403);
  assert.equal((await call(pay,request,'0','visitors')).status,403);
  for(const bad of [{...request,power:1},{...request,productId:'standard-monthly'},{...request,amountFen:3},{...request,topUpFen:'1050'},
    {operationId:request.operationId,power:{topUpFen:1050}}])assert.equal((await call(pay,bad)).status,400);
  assert.equal(posts,0);assert.equal(db.rechargeOrders.length,0);
  const first=await(await call(pay,request)).json(),id=first.order.id;
  assert.equal(first.order.requestedMicros,1500000);assert.equal(first.order.permanentTopUp,true);
  assert.equal(first.order.cnyPerPowerSnapshot,7);assert.match(first.qrCode,/^data:image\/png/);
  assert.doesNotMatch(JSON.stringify(first),/wxpay|mchId|appId|transaction_id/);
  const alias={...request,operationId:'second-payment-0002'};
  const duplicate=await(await call(pay,alias)).json();
  assert.equal(duplicate.order.id,id);assert.equal(duplicate.qrCode,null);assert.equal(posts,1);
  const check='payments/'+id+'/check';
  assert.equal((await call(check,{resume:true},'1')).status,404);
  assert.equal((await call(check,{resume:true},'0','visitors')).status,404);
  assert.equal((await(await call('billing/history?kind=orders',undefined,'0','visitors')).json()).total,0);
  assert.equal(checks,0);
  assert.match((await(await call(check,{resume:true})).json()).qrCode,/^data:image\/png/);
  remote.trade_state='SUCCESS';remote.amount.total=1049;
  assert.equal((await call(check,{})).status,502);assert.equal(db.powerLedger.length,0);
  remote.amount.total=1050;
  for(const callReceipt of [()=>call(check,{}),()=>call(check,{}),()=>call(pay,alias)]){
    const result=await(await callReceipt()).json();assert.equal(result.order.status,'paid');assert.equal(result.qrCode,null);
  }
  assert.equal(posts,1);assert.equal(db.powerLedger.length,1);assert.equal(db.rechargeOrders.length,1);
  assert.deepEqual(db.powerAccounts.map(a=>a.balanceMicros),[1.5e6,0,0]);
  assert.equal((await(await call('membership')).json()).permanentPowerMicros,1.5e6);
});

test("admin payment check verifies exact order and credits only its owner once", async t => {
  const db = { rechargeOrders: [{ id: "one-a", workspaceId: "wa", userId: "a", status: "pending", requestedMicros: 1000000, payment: { mchId: "merchant", appId: "app", amountFen: 700 } }], powerAccounts: [{ userId: "a", workspaceId: "wa", balanceMicros: 0 }, { userId: "b", workspaceId: "wb", balanceMicros: 0 }], powerLedger: [], auditLogs: [] } as unknown as Database;
  let calls = 0;
  let remote: any = { out_trade_no: "one-a", trade_state: "NOTPAY" };
  const app = express(); app.use(express.json());
  installAdminPaymentRoutes(app, [(req, res, next) => { if (req.headers.authorization !== "admin-key") return res.sendStatus(403); next(); }], { read: async () => db, mutate: async f => f(db) }, async () => { calls++; return remote; });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => { server.closeAllConnections(); server.close(); });
  const url = `http://127.0.0.1:${(server.address() as any).port}/api/admin/recharge-orders/one-a/check`;
  const check = (auth = "admin-key") => fetch(url, { method: "POST", headers: { authorization: auth } });
  assert.equal((await check("user-key")).status, 403); assert.equal(calls, 0);
  assert.equal((await check()).status, 200); assert.equal(db.powerLedger.length, 0);
  remote = { out_trade_no: "other", trade_state: "SUCCESS", appid: "app", mchid: "merchant", amount: { total: 700, currency: "CNY" }, transaction_id: "transaction" };
  assert.equal((await check()).status, 502); assert.equal(db.powerLedger.length, 0);
  remote.out_trade_no = "one-a"; remote.amount.total = 1;
  assert.equal((await check()).status, 502); assert.equal(db.powerLedger.length, 0);
  remote.amount.total = 700;
  assert.equal((await check()).status, 200); assert.equal((await check()).status, 200);
  assert.deepEqual(db.powerAccounts.map(a => a.balanceMicros), [1000000, 0]); assert.equal(db.powerLedger.length, 1);
});

test("billing HTTP pagination is owner-scoped and rejects a foreign payment before contacting WeChat", async t => {
  const db = { rechargeOrders: [ { id: "foreign", workspaceId: "w2", userId: "b", payment: { channel: "wechat" } } ],
    modelUsageRecords: Array.from({ length: 25 }, (_, i) => ({ id: String(i), workspaceId: i === 24 ? "w2" : "w", userId: i === 24 ? "b" : "a", createdAt: new Date(1000 + i).toISOString(), costMicros: 777, chargedMicros: 1 })), powerLedger: [
      { workspaceId: "w", userId: "a", type: "usage", amountMicros: -123 },
      { workspaceId: "w2", userId: "a", type: "usage", amountMicros: -999 },
      { workspaceId: "w", userId: "b", type: "usage", amountMicros: -999 },
      { workspaceId: "w", userId: "a", type: "gift", amountMicros: 1000 }
    ] } as unknown as Database;
  const app = express(); app.use(express.json());
  installPaymentRoutes(app, [(req, res, next) => { if (req.headers.authorization !== "test-key") return res.sendStatus(401); req.user = { id: "a" } as any; req.workspaceId = "w"; next(); }], { read: async () => db, mutate: async f => f(db) });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening"); t.after(() => { server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  assert.equal((await fetch(`${base}/api/me/billing/history`)).status, 401);
  assert.equal((await fetch(`${base}/api/me/billing/summary`)).status, 401);
  assert.deepEqual(await (await fetch(`${base}/api/me/billing/summary?workspaceId=w2`, { headers: { authorization: "test-key" } })).json(), { spentMicros: 123 });
  const result = await (await fetch(`${base}/api/me/billing/history?kind=usage&page=2&workspaceId=w2`, { headers: { authorization: "test-key" } })).json() as any;
  assert.equal(result.total, 24); assert.equal(result.items.length, 10); assert.ok(result.items.every((i: any) => i.workspaceId === "w" && i.userId === "a" && !("costMicros" in i)));
  assert.equal((await fetch(`${base}/api/me/payments/foreign/check`, { method: "POST", headers: { authorization: "test-key" } })).status, 404);
});

test("member and visitor recovery only show an original live QR after an exact unpaid reply, with late credit once",async t=>{
  const payment={appId:'app',mchId:'merchant',channel:'wechat',amountFen:700,codeUrl:'weixin://wxpay/fixture',state:'pending',expiresAt:new Date(Date.now()+300000).toISOString()};
  const row={id:'own',workspaceId:'w',userId:'a',requestedMicros:1000000,status:'pending',amountCny:7,createdAt:new Date().toISOString(),payment};
  const db={rechargeOrders:[row,{...row,id:'foreign',workspaceId:'x'},{...row,id:'other',userId:'b'}],modelUsageRecords:[],
    powerAccounts:[{workspaceId:'w',userId:'a',balanceMicros:0}],powerLedger:[],auditLogs:[]} as unknown as Database;
  const app=express();app.use(express.json());
  const remote={out_trade_no:'own',transaction_id:'fixture-tx',appid:'app',mchid:'merchant',trade_state:'NOTPAY',amount:{total:700,currency:'CNY'}};
  let calls=0;
  for(const prefix of ['/api/me','/api/visitors'])installPaymentRoutes(app,[(req,res,next)=>{
    if(req.headers.authorization!=='auth')return res.sendStatus(401);
    req.workspaceId='w';req.user={id:'a'} as any;next();
  }],{read:async()=>db,mutate:async f=>f(db)},prefix,async method=>{assert.equal(method,'GET');calls++;return remote;});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{server.closeAllConnections();server.close();});
  const origin='http://127.0.0.1:'+(server.address() as any).port;
  const headers={authorization:'auth','content-type':'application/json'};
  const check=(base:string,id='own',resume=true)=>fetch(base+'/payments/'+id+'/check',{method:'POST',headers,body:JSON.stringify({resume,workspaceId:'x'})});
  for(const prefix of ['/api/me','/api/visitors']){
    const base=origin+prefix;
    const before=calls;
    assert.equal((await check(base,'other')).status,404);
    assert.equal((await check(base,'foreign')).status,404);
    assert.equal(calls,before);
    const summary=await (await fetch(base+'/billing/history?kind=usage&workspaceId=x',{headers})).json();
    assert.deepEqual(summary.pendingOrders.map((o:any)=>o.id),['own']);
    assert.doesNotMatch(JSON.stringify(summary),/merchant|wxpay|codeUrl|qrCode/);
    assert.equal((await (await check(base,'own',false)).json()).qrCode,null);
    const result=await check(base);
    assert.equal(result.headers.get('cache-control'),'no-store');
    assert.match((await result.json()).qrCode,/^data:image\/png;base64,/);
    remote.trade_state='USERPAYING';
    const processing=await (await check(base)).json();
    assert.equal(processing.qrCode,null);assert.equal(processing.order.checkout,'unconfirmed');
    remote.trade_state='NOTPAY';remote.amount.total=1;
    assert.equal((await check(base)).status,502);
    remote.amount.total=700;
  }
  const base=origin+'/api/me';
  payment.expiresAt=new Date(Date.now()-1000).toISOString();
  const expired=await(await check(base)).json();
  assert.equal(expired.qrCode,null);assert.equal(expired.order.checkout,'expired');
  const history=await(await fetch(base+'/billing/history?kind=orders',{headers})).json();
  assert.equal(history.items.length,1);assert.equal(history.items[0].checkout,'expired');
  remote.trade_state='SUCCESS';remote.out_trade_no='foreign';
  assert.equal((await check(base)).status,502);assert.equal(db.powerLedger.length,0);
  remote.out_trade_no='own';
  for(let i=0;i<2;i++){
    const result=await(await check(base)).json();
    assert.equal(result.order.status,'paid');assert.equal(result.qrCode,null);
  }
  assert.equal(db.powerLedger.length,1);assert.equal(db.powerAccounts[0].balanceMicros,1e6);
});
