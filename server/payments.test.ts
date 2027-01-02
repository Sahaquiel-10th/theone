import {trialCatalog} from "./memberships.js";
import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import type { Database } from "./types.js";
import { adminPendingPayment, OfferChanged, ResumeOnly, preparePayment, publicPayment, settlePayment } from "./payments.js";
import { verifyPaymentSignature } from "./wechatPay.js";
import { publishPricing, effectiveModel } from "./modelPricing.js";
import { activateMembershipOnly } from "./memberships.js";
function fixture() {
  return { users: [{ id: "u", enabled: true, role: "admin" }, { id: "v", enabled: true }],
    workspaces: [{ id: "w", status: "active" }, { id: "x", status: "active" }], workspaceMembers: [{ userId: "u", workspaceId: "w" }, { userId: "v", workspaceId: "x" }],
    rechargeOrders: [], powerLedger: [], auditLogs: [], powerAccounts: [{ id: "a", userId: "u", workspaceId: "w", balanceMicros: 0 }, { id: "b", userId: "v", workspaceId: "x", balanceMicros: 0 }],
    settings: { rechargeCnyPerPower: 7 }, models: [{ id: "m", kind: "chat", name: "test", inputPowerPerMillion: 10, outputPowerPerMillion: 20 }] } as unknown as Database;
}
test('explicit personal top-up is separate from old yuan retries, power orders and membership periods',()=>{
  const db=fixture(),scope={workspaceId:'w',userId:'u'},config={appId:'a',mchId:'m'};
  const old=preparePayment(db,scope,'legacy-custom-00001',{amountFen:700},config).order;
  activateMembershipOnly(db);
  const memberships=structuredClone(db.powerAccounts[0].membershipPeriods);
  assert.throws(()=>preparePayment(db,scope,'legacy-custom-00001',{topUpFen:700},config));
  const fresh=preparePayment(db,scope,'personal-topup-00001',{topUpFen:700},config);
  assert.ok(fresh.created);assert.notEqual(fresh.order.id,old.id);
  assert.equal(preparePayment(db,scope,'legacy-custom-00001',{amountFen:700},config).order.id,old.id);
  assert.throws(()=>preparePayment(db,scope,'personal-topup-00001',{amountFen:700},config));
  assert.throws(()=>preparePayment(db,scope,'personal-topup-00001',1,config));
  db.settings.rechargeCnyPerPower=5;
  for(const topUpFen of [0,-1,.5,1_000_001,NaN,Infinity,'7' as unknown as number]){
    assert.throws(()=>preparePayment(db,scope,'personal-topup-00002',{topUpFen},config));
  }
  const another=preparePayment(db,scope,'personal-topup-00002',{topUpFen:1},config).order;
  assert.equal(another.requestedMicros,1428);
  assert.equal(another.cnyPerPowerSnapshot,7);
  const remote={trade_state:'SUCCESS',appid:'a',mchid:'m',amount:{total:700,currency:'CNY'},out_trade_no:fresh.order.id,transaction_id:'tx-fixture'};
  db.workspaceMembers[0].status='disabled';
  assert.throws(()=>settlePayment(db,remote));assert.equal(db.powerLedger.length,0);
  db.workspaceMembers[0].status='active';
  settlePayment(db,remote);settlePayment(db,remote);
  assert.deepEqual(db.powerAccounts[0].membershipPeriods,memberships);
  assert.equal(db.powerAccounts[0].balanceMicros,1e6);
  assert.equal(db.powerAccounts[0].paidBalanceMicros,1e6);
  assert.equal(db.powerLedger.length,1);assert.equal(db.rechargeOrders[0].status,'pending');
  assert.equal(activateMembershipOnly(db),false);
});
test("payment replay freezes recharge exchange rate and settlement credits only the exact owner once", () => {
  const db = fixture(), scope = { userId: "u", workspaceId: "w" }, config = { appId: "app", mchId: "merchant" };
  const first = preparePayment(db, scope, "operation-123456789", 100, config);
  assert.match(first.order.id, /^ONE[0-9a-f]{29}$/);
  db.settings.rechargeCnyPerPower = 8;
  assert.equal(preparePayment(db, scope, "operation-123456789", 100, config).order.amountCny, 700);
  assert.throws(() => preparePayment(db, { userId: "u", workspaceId: "x" }, "operation-123456789", 100, config));
  assert.throws(() => preparePayment(db, scope, "operation-123456789", 50, config));
  const remote = { out_trade_no: first.order.id, appid: "app", mchid: "merchant", trade_state: "SUCCESS", amount: { total: 70000, currency: "CNY" }, transaction_id: "wx-transaction" };
  for (const change of [{ appid: "bad" }, { mchid: "bad" }, { amount: { total: 1, currency: "CNY" } }]) assert.throws(() => settlePayment(db, { ...remote, ...change }));
  settlePayment(db, remote);
  const restored = JSON.parse(JSON.stringify(db)); settlePayment(restored, remote);
  assert.equal(restored.powerLedger.length, 1); assert.deepEqual(restored.powerAccounts.map((a: any) => a.balanceMicros), [100e6, 0]);
  assert.equal(restored.powerAccounts[0].paidBalanceMicros,100e6);assert.equal(restored.powerLedger[0].paidPrincipalMicros,100e6);
  const second = preparePayment(db, { userId: "v", workspaceId: "x" }, "operation-123456789", 100, config);
  assert.throws(() => settlePayment(db, { ...remote, out_trade_no: second.order.id, amount: { total: 80000, currency: "CNY" } }), /已入账/);
});
test("custom yuan recharge freezes fen and micro-power, isolates owners, and settles once", () => {
  const db = fixture(), scope = { userId: "u", workspaceId: "w" }, config = { appId: "app", mchId: "merchant" };
  const op = "custom-operation-12345";
  const first = preparePayment(db, scope, op, { amountFen: 1 }, config).order;
  assert.equal(first.amountCny, 0.01); assert.equal(first.requestedMicros, 1428);
  db.settings.rechargeCnyPerPower = 8;
  assert.deepEqual(preparePayment(db, scope, op, { amountFen: 1 }, config).order, first);
  assert.throws(() => preparePayment(db, scope, op, { amountFen: 2 }, config));
  assert.throws(() => preparePayment(db, scope, op, 1, config));
  assert.throws(() => preparePayment(db, { userId: "u", workspaceId: "x" }, op, { amountFen: 1 }, config));
  const other = preparePayment(db, { userId: "v", workspaceId: "x" }, op, { amountFen: 1 }, config).order;
  assert.notEqual(first.id, other.id);
  const remote = { out_trade_no: first.id, appid: "app", mchid: "merchant", trade_state: "SUCCESS", amount: { total: 1, currency: "CNY" }, transaction_id: "wx-custom" };
  settlePayment(db, remote); settlePayment(db, remote);
  assert.deepEqual(db.powerAccounts.map(a => a.balanceMicros), [1428, 0]);
  assert.equal(db.powerLedger.length, 1);
});
test("custom recharge rejects malformed, out-of-range and zero-credit amounts", () => {
  const db = fixture(), scope = { userId: "u", workspaceId: "w" }, config = { appId: "app", mchId: "merchant" };
  for (const amountFen of [0, -1, 0.5, 1000001, NaN, Infinity, "1", true, null, undefined]) {
    assert.throws(() => preparePayment(db, scope, "invalid-operation-123", { amountFen: amountFen as number }, config));
  }
  db.settings.rechargeCnyPerPower = 100000;
  assert.throws(() => preparePayment(db, scope, "invalid-operation-123", { amountFen: 1 }, config));
  assert.equal(db.rechargeOrders.length, 0);
});
test("legacy ONE payment retries keep their merchant order number and do not create a second order", () => {
  const db = fixture(), scope = { userId: "u", workspaceId: "w" }, config = { appId: "app", mchId: "merchant" };
  const operationId = "operation-123456789";
  preparePayment(db, scope, operationId, 10, config);
  const legacyId = crypto.createHash("sha256").update(JSON.stringify([scope.workspaceId, scope.userId, operationId])).digest("hex").slice(0, 32);
  db.rechargeOrders[0].id = legacyId;
  const retried = preparePayment(db, scope, operationId, 10, config);
  assert.equal(retried.created, false); assert.equal(retried.order.id, legacyId);
  assert.equal(db.rechargeOrders.length, 1);
});
test("payment signature rejects a modified body, untrusted key id, and stale notification", () => {
  const pair = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 }), body = '{"event":"test"}', time = String(Math.floor(Date.now() / 1000));
  const signature = crypto.sign("RSA-SHA256", Buffer.from(`${time}\nnonce\n${body}\n`), pair.privateKey).toString("base64");
  const headers = new Headers({ "wechatpay-timestamp": time, "wechatpay-nonce": "nonce", "wechatpay-signature": signature, "wechatpay-serial": "serial" });
  const publicKey = pair.publicKey.export({ type: "spki", format: "pem" }).toString();
  verifyPaymentSignature(headers, body, publicKey, "serial");
  assert.throws(() => verifyPaymentSignature(headers, body + " ", publicKey, "serial"));
  assert.throws(() => verifyPaymentSignature(headers, body, publicKey, "other"));
  headers.set("wechatpay-timestamp", "1"); assert.throws(() => verifyPaymentSignature(headers, body, publicKey, "serial"));
});
test("price publication preserves prior request snapshot and never changes wallet balances", () => {
  const db = fixture();
  publishPricing(db, "m", "u", { referenceInput: 10, referenceOutput: 20, multiplier: 0.8, costInput: 2, costOutput: 4 });
  const first = effectiveModel(db.models[0]); assert.equal(first.inputPowerPerMillion, 8);
  publishPricing(db, "m", "u", { referenceInput: 10, referenceOutput: 20, multiplier: 1.2, costInput: 10, costOutput: 20 });
  assert.equal(first.pricing?.version, 1); assert.equal(first.inputPowerPerMillion, 8);
  assert.equal(effectiveModel(db.models[0]).inputPowerPerMillion, 12); assert.equal(db.models[0].pricing?.label, "含 20% 服务费");
  assert.equal(db.powerAccounts[0].balanceMicros, 0); assert.equal(db.auditLogs.length, 2);
  assert.throws(() => publishPricing(db, "m", "v", {}), /超管/);
});

test("reopening a membership resolves the same live offer before the limit, scoped by workspace and owner",()=>{
  const db=fixture(),scope={userId:'u',workspaceId:'w'},config={appId:'app',mchId:'merchant'};
  db.settings.membershipBilling={...trialCatalog,enabled:true};
  db.workspaceMembers.push({...db.workspaceMembers[0],workspaceId:'x'},{...db.workspaceMembers[1],workspaceId:'w'});
  const prepare=(n:number,productId='standard-monthly',target=scope)=>preparePayment(db,target,'membership-reopen-'+n,{productId},config);
  const first=prepare(1);
  assert.equal(first.created,true);
  assert.equal(prepare(2).created,false);
  assert.equal(prepare(3).order.id,first.order.id);
  assert.equal(db.rechargeOrders.length,1);
  assert.notEqual(prepare(4,'standard-monthly',{...scope,workspaceId:'x'}).order.id,first.order.id);
  assert.notEqual(prepare(5,'standard-monthly',{...scope,userId:'v'}).order.id,first.order.id);
  prepare(6,'premium-monthly');prepare(7,'standard-annual');
  assert.equal(prepare(8).order.id,first.order.id);
  assert.throws(()=>prepare(9,'premium-annual'),/请先完成已有订单/);
  const saved=db.rechargeOrders[0];
  assert.equal(publicPayment(saved).checkout,'unconfirmed');
  saved.payment!.codeUrl='weixin://wxpay/mock';
  assert.equal(publicPayment(saved).checkout,'ready');
  saved.payment!.expiresAt=new Date(Date.now()-1000).toISOString();
  assert.equal(publicPayment(saved).checkout,'expired');
  assert.equal(saved.status,'pending');
  assert.notEqual(prepare(10).order.id,first.order.id);
  assert.throws(()=>preparePayment(db,scope,'membership-old-catalog',{productId:'standard-monthly',version:0},config),OfferChanged);
});

test('an accepted resume operation survives settlement and storage reload without another purchase',()=>{
  const db=fixture(),scope={userId:'u',workspaceId:'w'},config={appId:'app',mchId:'merchant'};
  const operation=(n:number)=>'replay-after-close-'+n;
  const first=preparePayment(db,scope,operation(0),5,config).order;
  for(let i=1;i<=16;i++)assert.equal(preparePayment(db,scope,operation(i),5,config).order.id,first.id);
  assert.throws(()=>preparePayment(db,scope,operation(17),5,config),ResumeOnly);
  assert.equal(db.rechargeOrders[0].payment!.resumeDigests?.length,16);
  assert.throws(()=>preparePayment(db,scope,operation(1),6,config),/不一致/);
  settlePayment(db,{out_trade_no:first.id,appid:'app',mchid:'merchant',trade_state:'SUCCESS',amount:{total:3500,currency:'CNY'},transaction_id:'fixture-replay'});
  const restored:Database=JSON.parse(JSON.stringify(db));
  for(const n of [0,1,16]){
    const replay=preparePayment(restored,scope,operation(n),5,config);
    assert.equal(replay.created,false);assert.equal(replay.order.id,first.id);assert.equal(replay.order.status,'paid');
  }
  assert.equal(restored.rechargeOrders.length,1);assert.equal(restored.powerLedger.length,1);
});

test('the pending offer must match the complete product snapshot',()=>{
  for(const change of [{tier:'premium'},{kind:'key'},{amountFen:500},{version:2},{months:3},{monthlyMicros:1}] as const){
    const db=fixture(),scope={userId:'u',workspaceId:'w'},config={appId:'app',mchId:'merchant'};
    db.settings.membershipBilling={...trialCatalog,enabled:true};
    const intent={productId:'standard-monthly',version:1};
    preparePayment(db,scope,'initial-order-snapshot',intent,config);
    Object.assign(db.rechargeOrders[0].product!,change);
    assert.equal(preparePayment(db,scope,'next-order-snapshot',intent,config).created,true);
  }
});

test('public and admin receipts omit merchant secrets, internal digests and the original payment URL',()=>{
  const db=fixture(),scope={userId:'u',workspaceId:'w'},config={appId:'private-app',mchId:'private-merchant'};
  const order=preparePayment(db,scope,'projection-order-initial',1,config).order;
  const payment=order.payment!;
  Object.assign(payment,{codeUrl:'weixin://wxpay/fake',resumeDigests:['digest'],transactionId:'private-transaction'});
  const admin=adminPendingPayment(order);
  assert.deepEqual(admin.payment,{channel:'wechat',expiresAt:payment.expiresAt});
  assert.equal(admin.userId,scope.userId);assert.equal(admin.workspaceId,scope.workspaceId);
  assert.equal(adminPendingPayment({...order,payment:undefined}).payment,undefined);
  assert.equal('payment' in publicPayment(order),false);
  for(const view of [admin,publicPayment(order)])assert.doesNotMatch(JSON.stringify(view),/private-|digest|codeUrl|wxpay|resumeDigests|transactionId|mchId|appId/);
});
