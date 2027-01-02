import express, { type Express, type RequestHandler } from "express";
import QRCode from "qrcode";
import type { Store } from "./db.js";
import { OfferChanged, PendingOrderLimit, ResumeOnly, paymentWindowOpen, preparePayment, publicPayment, settlePayment } from "./payments.js";
import { decodePaymentNotification, wechatConfig, wechatReady, wechatRequest } from "./wechatPay.js";
import { publicUsageRecord } from "./serializers.js";
import type { RechargeOrder } from "./types.js";
import { companyWorkspace } from "./enterprisePolicy.js";

export function installPaymentCallback(app: Express, store: Store) {
  app.post("/api/pay/wechat/notify", express.raw({ type: "application/json", limit: "128kb" }), async (req, res) => {
    try {
      const headers = new Headers(); for (const [key, value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(key, value);
      const remote = decodePaymentNotification(headers, req.body.toString("utf8"));
      if (remote) await store.mutate(db => settlePayment(db, remote));
      res.status(204).end();
    } catch { res.status(400).json({ code: "FAIL", message: "支付通知未完成核验" }); }
  });
}
export function installAdminPaymentRoutes(app: Express, admin: readonly RequestHandler[], store: Store, request = wechatRequest) {
  app.post("/api/admin/recharge-orders/:id/check", ...admin, async (req, res) => {
    const order = (await store.read()).rechargeOrders.find(o => o.id === req.params.id);
    if (!order?.payment) return res.status(404).json({ error: "微信订单不存在" });
    try {
      let state = order.status === "paid" ? "SUCCESS" : "NOTPAY";
      if (order.status === "pending") {
        const remote = await request("GET", `/v3/pay/transactions/out-trade-no/${encodeURIComponent(order.id)}?mchid=${encodeURIComponent(order.payment.mchId)}`);
        if (remote.out_trade_no !== order.id) throw new Error("订单编号不匹配");
        state = remote.trade_state;
        if (state === "SUCCESS") await store.mutate(db => settlePayment(db, remote));
      }
      const saved = (await store.read()).rechargeOrders.find(o => o.id === order.id)!;
      res.json({ order: publicPayment(saved), message: saved.status === "paid" ? "充值已入账" : state === "CLOSED" ? "微信订单已关闭，未入账" : "微信尚未确认支付，未入账" });
    } catch { res.status(502).json({ error: "暂时无法核对微信订单，请稍后重试" }); }
  });
}
export function installPaymentRoutes(app: Express, keyAuth: readonly RequestHandler[], store: Store, prefix='/api/me', request = wechatRequest) {
  const personal = prefix === '/api/me';
  const visibleOrder = (order:RechargeOrder) => personal || order.payment?.amountMode !== 'permanent';
  app.get(`${prefix}/billing/summary`, ...keyAuth, async (req, res) => {
    const db = await store.read();
    const spentMicros = db.powerLedger.filter(row => row.workspaceId === req.workspaceId && row.userId === req.user!.id && row.type === "usage")
      .reduce((sum, row) => sum + Math.max(0, -row.amountMicros), 0);
    res.json({ spentMicros });
  });
  app.post(`${prefix}/payments/wechat`, ...keyAuth, async (req, res) => {
    try {
      if (!wechatReady()) return res.status(503).json({ error: "微信支付尚未配置" });
      const scope = { workspaceId: req.workspaceId!, userId: req.user!.id }, c = wechatConfig();
      const {amountFen,power,productId,topUpFen} = req.body;
      if ([amountFen,power,productId,topUpFen].filter(v=>v!==undefined).length!==1 || (power!==undefined && typeof power!=='number')) throw new Error("请只选择一种充值方式");
      if (topUpFen !== undefined && (!personal || companyWorkspace(await store.read(),scope.workspaceId))) {
        return res.status(403).json({error:'仅个人账号可在 ONE 中充值永久电力'});
      }
      const intent = topUpFen !== undefined ? {topUpFen} : productId !== undefined ? {productId:String(productId),version:req.body.version} : amountFen !== undefined ? {amountFen} : power;
      const prepared = await store.mutate(db => preparePayment(db, scope, String(req.body.operationId ?? ""), intent, c));
      const order = prepared.order, p = order.payment!;
      if (prepared.created) {
        try {
          const remote = await request("POST", "/v3/pay/transactions/native", { appid: p.appId, mchid: p.mchId, description: order.product?.label ?? (p.amountMode==='permanent' ? 'ONE 永久电力充值' : `ONE 充值 ¥${order.amountCny}`),
            out_trade_no: order.id, time_expire: p.expiresAt, notify_url: c.notifyUrl, amount: { total: p.amountFen, currency: "CNY" } });
          if (typeof remote.code_url !== "string" || !remote.code_url.startsWith("weixin://wxpay/")) throw new Error("无效二维码");
          await store.mutate(db => { const current = db.rechargeOrders.find(o => o.id === order.id)!; if (current.status === "pending") { current.payment!.codeUrl = remote.code_url; current.payment!.state = "pending"; } });
        } catch {
          await store.mutate(db => { const current = db.rechargeOrders.find(o => o.id === order.id)!; if (current.status === "pending") current.payment!.state = "uncertain"; });
        }
      }
      const saved = (await store.read()).rechargeOrders.find(o => o.id === order.id && o.workspaceId === scope.workspaceId && o.userId === scope.userId)!;
      const view = publicPayment(saved);
      // Returning to an existing order always uses the same signed check as history.
      res.set("Cache-Control","no-store").json({order:view, reused:!prepared.created,
        qrCode:prepared.created && view.checkout === "ready" ? await QRCode.toDataURL(saved.payment!.codeUrl!) : null});
    } catch (error) {
      if (error instanceof ResumeOnly) return res.status(409).json({error:"已有同一笔订单，请从支付记录中继续。",code:"RESUME_PAYMENT"});
      if (error instanceof PendingOrderLimit) return res.status(409).json({error:"已有 3 笔订单待确认，请在支付记录中继续付款或核对到账。",code:"OPEN_PAYMENT_LIMIT"});
      if (error instanceof OfferChanged) return res.status(409).json({error:"套餐已更新，请重新打开会员与额度，核对价格后再购买。",code:"OFFER_CHANGED"});
      res.status(400).json({ error: "未能创建支付订单，请检查金额或已有订单" });
    }
  });
  app.post(`${prefix}/payments/:id/check`, ...keyAuth, async (req, res) => {
    const ownOrder = (o: RechargeOrder) =>
      o.id === req.params.id && o.workspaceId === req.workspaceId && o.userId === req.user!.id && visibleOrder(o);
    const order = (await store.read()).rechargeOrders.find(ownOrder);
    if (!order?.payment) return res.status(404).json({ error: "订单不存在" });
    try {
      let unpaid = false;
      if (order.status === "pending") {
        const p = order.payment;
        const remote = await request("GET", `/v3/pay/transactions/out-trade-no/${encodeURIComponent(order.id)}?mchid=${encodeURIComponent(p.mchId)}`);
        if (remote.out_trade_no !== order.id) throw new Error("订单编号不匹配");
        if (remote.trade_state === "SUCCESS") await store.mutate(db => settlePayment(db, remote));
        if (remote.trade_state === "NOTPAY") {
          if (remote.appid !== p.appId || remote.mchid !== p.mchId || remote.amount?.total !== p.amountFen || remote.amount?.currency !== "CNY")
            throw new Error("订单信息不匹配");
          unpaid = true;
        }
      }
      const saved = (await store.read()).rechargeOrders.find(ownOrder)!;
      const view = publicPayment(saved);
      if (!unpaid && view.checkout === "ready") view.checkout = "unconfirmed";
      const qrCode = unpaid && req.body?.resume === true && view.checkout === "ready" ? await QRCode.toDataURL(saved.payment!.codeUrl!) : null;
      res.set("Cache-Control","no-store").json({order:view, qrCode});
    } catch { res.status(502).json({ error: "暂时无法核对微信订单，请稍后重试" }); }
  });
  app.get(`${prefix}/billing/history`, ...keyAuth, async (req, res) => {
    const db = await store.read(), kind = req.query.kind;
    const page = Math.max(1, Math.min(1000000, Math.floor(Number(req.query.page) || 1))), pageSize = 10;
    const own = (r: { workspaceId: string; userId: string }) => r.workspaceId === req.workspaceId && r.userId === req.user!.id;
    const records = kind === "orders" ? db.rechargeOrders.filter(o=>own(o)&&visibleOrder(o)).map(publicPayment)
      : kind === "usage" ? db.modelUsageRecords.filter(r=>own(r)||r.commercial?.snapshot.payerWorkspaceId===req.workspaceId&&r.commercial?.snapshot.payerUserId===req.user!.id).map(r=>r.commercial?{id:r.id,createdAt:r.createdAt,status:r.status,modelNameSnapshot:r.modelNameSnapshot,activity:'分身问答',chargedMicros:(own(r)?r.commercial.publisherChargedMicros??0:0)+(r.commercial.snapshot.payerUserId===req.user!.id&&r.commercial.snapshot.payerWorkspaceId===req.workspaceId?r.commercial.payerChargedMicros??0:0),reservedMicros:(own(r)?r.commercial.publisherReservedMicros:0)+(r.commercial.snapshot.payerUserId===req.user!.id&&r.commercial.snapshot.payerWorkspaceId===req.workspaceId?r.commercial.payerReservedMicros:0)}:publicUsageRecord(r)) : db.powerLedger.filter(own);
    records.sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    const pendingOrders = kind === "usage" && page === 1 ? db.rechargeOrders.filter(row => own(row) && visibleOrder(row) && paymentWindowOpen(row)).map(publicPayment) : undefined;
    res.set("Cache-Control","no-store").json({ pendingOrders, items: records.slice((page - 1) * pageSize, page * pageSize), page, total: records.length, pageSize });
  });
}
