import { companyWorkspace } from "./enterprisePolicy.js";
import crypto from "node:crypto";
import type { Database, RechargeOrder } from "./types.js";
import { catalog, products, grantMembership, membershipAccount } from "./memberships.js";
import { TOP_UP_CNY_PER_POWER, topUpMicros } from "./permanentTopUp.js";
import { creditPower } from "./powerBilling.js";
import { uid } from "./security.js";

export class PendingOrderLimit extends Error {}
export class ResumeOnly extends Error {}
export class OfferChanged extends Error {}

export function paymentWindowOpen(order: RechargeOrder) {
  return order.status === "pending" && order.payment?.channel === "wechat" && Date.parse(order.payment.expiresAt) > Date.now();
}

export function preparePayment(db: Database, scope: { workspaceId: string; userId: string }, operationId: string, intent: number | { amountFen: number } | { topUpFen: number } | { productId: string; version?: number }, config: { appId: string; mchId: string }) {
  if (!/^[a-zA-Z0-9-]{16,80}$/.test(operationId)) throw new Error("订单编号无效");
  const productId=typeof intent==='object'&&intent!==null&&'productId' in intent?intent.productId:undefined;
  const custom = typeof intent === "object" && intent !== null;
  const power = typeof intent === "number" ? intent : 0;
  const topUp = custom && 'topUpFen' in intent;
  const amountMode = topUp ? 'permanent' : custom ? 'cny' : 'power';
  const fen = topUp ? intent.topUpFen : custom && 'amountFen' in intent ? intent.amountFen : 0;
  if (topUp) membershipAccount(db,scope);
  if (companyWorkspace(db,scope.workspaceId)) throw new Error("企业费用通过协议及对公打款入账，请联系公司管理员");
  if (!db.users.some(u => u.id === scope.userId && u.enabled) || !db.workspaceMembers.some(m => m.status !== "disabled" && m.userId === scope.userId && m.workspaceId === scope.workspaceId)
    || !db.workspaces.some(w => w.id === scope.workspaceId && w.status === "active")) throw new Error("电力账户不可用");
  const digest = crypto.createHash("sha256").update(JSON.stringify([scope.workspaceId, scope.userId, operationId])).digest("hex");
  // WeChat merchant order numbers share a namespace across our applications.
  // Keep old ONE retries valid, but issue all new orders in ONE's own namespace.
  const id = `ONE${digest.slice(0, 29)}`;
  const existing = db.rechargeOrders.find(o => (o.id === id || o.id === digest.slice(0, 32) || o.payment?.resumeDigests?.includes(digest))
    && o.workspaceId === scope.workspaceId && o.userId === scope.userId);
  if (existing) {
    if (custom && 'productId' in intent && intent.version !== undefined && intent.version !== existing.product?.version) throw new OfferChanged();
    const matches = productId ? existing.product?.id === productId : !existing.product && (custom
      ? existing.payment?.amountMode === amountMode && existing.payment.amountFen === fen
      : (existing.payment?.amountMode ?? 'power') === 'power' && existing.requestedMicros === power * 1e6);
    if (!matches) throw new Error("订单重试金额不一致");
    return { order: structuredClone(existing), created: false };
  }
  if(db.settings.membershipOnlyRollout&&!productId&&!topUp)throw new Error("旧充值方式已停用，请在会员与额度页面充值");
  const product=productId?products(catalog(db)).find(p=>p.id===productId):undefined;
  if(productId && (!catalog(db).enabled||!product))throw new Error('会员套餐未开放');
  if (product && custom && 'productId' in intent && intent.version !== undefined && intent.version !== product.version) throw new OfferChanged();
  const requestedFen = product ? product.amountFen : fen;
  if (custom ? !Number.isSafeInteger(requestedFen) || requestedFen < 1 || requestedFen > 1000000 : !Number.isInteger(power) || power < 1 || power > 10000) throw new Error("请输入 ¥0.01 至 ¥10000，或选择 1 至 10000 整数电力");
  const rate = topUp || catalog(db).enabled ? TOP_UP_CNY_PER_POWER : db.settings.rechargeCnyPerPower, amountFen = custom ? requestedFen : Math.round(power * rate * 100);
  if (!Number.isFinite(rate) || rate <= 0 || !Number.isSafeInteger(amountFen) || amountFen < 1) throw new Error("充值汇率无效");
  // Round down to the ledger's micro-power precision; never credit more than purchased.
  const requestedMicros = product ? 0 : topUp ? topUpMicros(amountFen) : custom ? Math.floor(amountFen * 10000 / rate) : power * 1e6;
  if (!Number.isSafeInteger(requestedMicros) || (!product && requestedMicros < 1)) throw new Error("充值金额过小或汇率无效");
  // A new tab or a reopened checkout has a new operation id. Match the actual
  // offer inside the same serialized mutation, even while the first QR is being created.
  const pending = db.rechargeOrders.filter(o => o.workspaceId === scope.workspaceId && o.userId === scope.userId && paymentWindowOpen(o));
  const sameOffer = pending.filter(o => o.payment!.appId === config.appId && o.payment!.mchId === config.mchId
    && o.payment!.amountFen === amountFen && o.payment!.amountMode === amountMode
    && o.requestedMicros === requestedMicros && o.cnyPerPowerSnapshot === rate
    && o.amountCny === amountFen/100 && o.product?.id === product?.id && o.product?.kind === product?.kind && o.product?.tier === product?.tier
    && o.product?.amountFen === product?.amountFen && o.product?.version === product?.version
    && o.product?.months === product?.months && o.product?.monthlyMicros === product?.monthlyMicros);
  const resume = sameOffer.find(o => o.payment?.codeUrl) ?? sameOffer[0];
  if (resume) {
    // Remember accepted aliases after settlement, too. Never evict an earlier
    // receipt to make room. Ordinary “continue” requests use the order id.
    const aliases = resume.payment!.resumeDigests ??= [];
    if (aliases.length >= 16) throw new ResumeOnly();
    aliases.push(digest);
    return {order: structuredClone(resume), created:false};
  }
  if (pending.length >= 3) throw new PendingOrderLimit("请先完成已有订单");
  const order: RechargeOrder = { product:product?structuredClone(product):undefined, id, ...scope, requestedMicros, amountCny: amountFen / 100, cnyPerPowerSnapshot: rate, status: "pending", createdAt: new Date().toISOString(),
    payment: { channel: "wechat", amountMode, appId: config.appId, mchId: config.mchId, amountFen, expiresAt: new Date(Date.now() + 15 * 60000).toISOString(), state: "creating" } };
  db.rechargeOrders.push(order); return { order: structuredClone(order), created: true };
}

// Both verified callbacks and signed active reconciliation use this one idempotent transaction.
export function settlePayment(db: Database, remote: any) {
  const order = db.rechargeOrders.find(o => o.id === remote?.out_trade_no), p = order?.payment;
  if (!order || !p || remote.trade_state !== "SUCCESS" || remote.appid !== p.appId || remote.mchid !== p.mchId
    || remote.amount?.total !== p.amountFen || remote.amount?.currency !== "CNY" || typeof remote.transaction_id !== "string" || !remote.transaction_id) throw new Error("支付通知与订单不匹配");
  if (order.status === "paid") { if (p.transactionId !== remote.transaction_id) throw new Error("交易号不匹配"); return; }
  if (db.rechargeOrders.some(o => o.id !== order.id && o.payment?.transactionId === remote.transaction_id)) throw new Error("交易号已入账");
  if(order.product) {
    // Validate the exact owner again before granting, including callbacks received after disabling an account.
    if(order.product.kind==='membership')grantMembership(db,order);
    order.status='paid';order.paidAt=new Date().toISOString();p.state='paid';p.transactionId=remote.transaction_id;
    db.auditLogs.push({id:uid('aud'),workspaceId:order.workspaceId,action:'membership.payment.paid',targetType:'recharge_order',targetId:order.id,details:{productId:order.product.id,amountFen:p.amountFen,awaitingDelivery:order.product.kind==='key'},createdAt:order.paidAt});return;
  }
  if (p.amountMode === 'permanent') membershipAccount(db, order);
  const entry = creditPower(db, { workspaceId: order.workspaceId, userId: order.userId, amountMicros: order.requestedMicros, type: "recharge", title: p.amountMode === 'permanent' ? '微信充值永久电力' : '微信充值', batchId: order.id });
  order.status = "paid"; order.paidAt = entry.createdAt; p.state = "paid"; p.transactionId = remote.transaction_id;
  db.auditLogs.push({ id: uid("aud"), workspaceId: order.workspaceId, action: "payment.credited", targetType: "recharge_order", targetId: order.id,
    details: { ledgerId: entry.id, amountFen: p.amountFen, amountMicros: entry.amountMicros }, createdAt: entry.createdAt });
}

export function publicPayment(order: RechargeOrder) {
  // This is a view of the payment window. A late, verified receipt can still settle.
  const checkout = order.status === "pending" && order.payment ?
    !paymentWindowOpen(order) ? "expired" : order.payment.codeUrl?.startsWith("weixin://wxpay/") ? "ready" : "unconfirmed"
    : undefined;
  return { id: order.id, checkout, product:order.product?{id:order.product.id,label:order.product.label,kind:order.product.kind,tier:order.product.tier,months:order.product.months}:undefined, membershipActivatedAt:order.membershipActivatedAt, fulfilled:!!order.fulfilledDeviceId, requestedMicros: order.requestedMicros, amountCny: order.amountCny, status: order.status,
    ...(order.payment?.amountMode === 'permanent' ? {permanentTopUp:true} : {}),
    cnyPerPowerSnapshot: order.cnyPerPowerSnapshot, createdAt: order.createdAt, paidAt: order.paidAt, expiresAt: order.payment?.expiresAt };
}

// Keep the admin check/approve distinction without exposing an order's private payment record.
export function adminPendingPayment(order:RechargeOrder){
  return {...publicPayment(order),workspaceId:order.workspaceId,userId:order.userId,
    payment:order.payment?{channel:order.payment.channel,expiresAt:order.payment.expiresAt}:undefined};
}
