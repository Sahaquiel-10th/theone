import type { Database, PowerAccount, RechargeOrder } from './types.js';
import { companyWorkspace } from './enterprisePolicy.js';
import { uid } from './security.js';
import { TOP_UP_CNY_PER_POWER } from './permanentTopUp.js';

export type MembershipTier = 'standard' | 'premium';
export type MembershipProduct = { id: string; label: string; kind: 'membership' | 'key'; tier: MembershipTier; months: number; amountFen: number; monthlyMicros: number; version: number };
export type MembershipCatalog = { enabled: boolean; version: number; standardMonthlyFen: number; premiumMonthlyFen: number; standardMonthlyMicros: number; premiumMonthlyMicros: number; annualDiscountBps: number; standardKeyFen: number; premiumKeyFen: number; includedMonths: number };
export type MembershipPeriod = { id: string; orderId: string; tier: MembershipTier; startsAt: string; endsAt: string; grantedMicros: number; remainingMicros: number; version: number };
export type PowerHold = { id: string; walletMicros: number; periods: { id: string; amountMicros: number }[] };
export const trialCatalog: MembershipCatalog = { enabled: false, version: 1, standardMonthlyFen: 9900, premiumMonthlyFen: 29900, standardMonthlyMicros: 20e6, premiumMonthlyMicros: 70e6, annualDiscountBps: 2000, standardKeyFen: 99900, premiumKeyFen: 129900, includedMonths: 3 };
/** Explicitly authorized launch; durable marker prevents restarts undoing later admin choices.
 * Legacy wallet balances, principal, holds, and payment snapshots are deliberately untouched. */
export function activateMembershipTrial(db: Database) {
  const rollout = '2026-10-membership-v1';
  if (db.settings.membershipTrialRollout === rollout) return false;
  db.settings.membershipBilling = { ...trialCatalog, enabled: true, version: catalog(db).version + 1 };
  db.settings.rechargeCnyPerPower = 7;
  db.settings.membershipTrialRollout = rollout;
  db.auditLogs.push({ id: uid('aud'), action: 'membership.trial.launched', targetType: 'settings',
    details: { rollout, config: db.settings.membershipBilling, legacyBalancesPreserved: true }, createdAt: new Date().toISOString() });
  return true;
}
/** Public offer contains no account data, procurement prices or payment credentials. */
export function publicMembershipPlans(db: Database) {
  const config = catalog(db);
  return { billingMode: 'membership-and-topup', topUpCnyPerPower: TOP_UP_CNY_PER_POWER, welcomeCampaign: db.settings.membershipOnlyRollout ? {months:3,activatedAt:db.settings.membershipOnlyRollout.activatedAt} : null, enabled: config.enabled, version: config.version, annualDiscountPercent: config.annualDiscountBps / 100,
    products: config.enabled ? products(config).map(({ id, label, kind, tier, months, amountFen }) => ({ id, label, kind, tier, months, amountFen })) : [] };
}
export function catalog(db: Database): MembershipCatalog { return db.settings.membershipBilling ?? { ...trialCatalog }; }
export function products(config: MembershipCatalog): MembershipProduct[] {
  return (['standard', 'premium'] as const).flatMap(tier => {
    const label = tier === 'standard' ? '普通会员' : '高级会员';
    const amountFen = tier === 'standard' ? config.standardMonthlyFen : config.premiumMonthlyFen;
    const monthlyMicros = tier === 'standard' ? config.standardMonthlyMicros : config.premiumMonthlyMicros;
    return [
      { id: `${tier}-monthly`, label: `${label} · 月付`, kind: 'membership' as const, tier, months: 1, amountFen, monthlyMicros, version: config.version },
      { id: `${tier}-annual`, label: `${label} · 年付`, kind: 'membership' as const, tier, months: 12, amountFen: Math.round(amountFen * 12 * (10000-config.annualDiscountBps)/10000), monthlyMicros, version: config.version },
      { id: `${tier}-key`, label: `ONE Key + ${config.includedMonths} 个月${label}`, kind: 'key' as const, tier, months: config.includedMonths, amountFen: tier === 'standard' ? config.standardKeyFen : config.premiumKeyFen, monthlyMicros, version: config.version }
    ];
  });
}
export function publishCatalog(db: Database, actorUserId: string, input: unknown) {
  if (!db.users.some(u=>u.id===actorUserId && u.role==='admin' && u.enabled)) throw new Error('需要管理员权限');
  const next = { ...catalog(db), ...(input as Partial<MembershipCatalog>), version: catalog(db).version+1 };
  if (typeof next.enabled !== 'boolean') throw new Error('启用状态无效');
  for (const key of ['standardMonthlyFen','premiumMonthlyFen','standardKeyFen','premiumKeyFen','standardMonthlyMicros','premiumMonthlyMicros'] as const) {
    if (!Number.isSafeInteger(next[key]) || next[key]<=0 || next[key]>1e10) throw new Error('价格和额度必须是有效正整数');
  }
  if (!Number.isSafeInteger(next.annualDiscountBps)||next.annualDiscountBps<0||next.annualDiscountBps>5000||!Number.isSafeInteger(next.includedMonths)||next.includedMonths<1||next.includedMonths>3) throw new Error('折扣或赠送时长无效');
  if(next.premiumMonthlyFen<next.standardMonthlyFen||next.premiumMonthlyMicros<next.standardMonthlyMicros||products(next).some(p=>p.amountFen>1000000))throw new Error('套餐等级或支付金额超出范围');
  // Whitelist fields: no unreviewed configuration may enter persisted settings.
  const config: MembershipCatalog = Object.fromEntries(Object.keys(trialCatalog).map(k=>[k,next[k as keyof MembershipCatalog]])) as MembershipCatalog;
  db.settings.membershipBilling=config;
  if(config.enabled)db.settings.rechargeCnyPerPower=7;
  db.auditLogs.push({ id:uid('aud'), actorUserId, action:'membership.catalog.published', targetType:'settings', details:{ config }, createdAt:new Date().toISOString() });
  return config;
}
export function membershipAccount(db: Database, scope: {workspaceId:string;userId:string}) {
  if(companyWorkspace(db,scope.workspaceId)) throw new Error('企业账户不使用个人会员');
  if(!db.users.some(u=>u.id===scope.userId&&u.enabled)||!db.workspaceMembers.some(m=>m.workspaceId===scope.workspaceId&&m.userId===scope.userId&&m.status!=='disabled')||!db.workspaces.some(w=>w.id===scope.workspaceId&&w.status==='active')) throw new Error('账号或空间不可用');
  const account=db.powerAccounts.find(a=>a.workspaceId===scope.workspaceId&&a.userId===scope.userId);
  if(!account)throw new Error('账户不存在');return account;
}
export function activePeriod(account: PowerAccount, at=Date.now()) {
  return account.membershipPeriods?.find(p=>Date.parse(p.startsAt)<=at&&Date.parse(p.endsAt)>at);
}
/** Calendar anniversaries use the original anchor, including Jan 31 -> Feb 28 -> Mar 31. */
export function monthAnniversary(anchor: number, months: number) {
  const offset=8*3600000; // Business calendar: Asia/Shanghai.
  const date=new Date(anchor+offset), day=date.getUTCDate();date.setUTCDate(1);date.setUTCMonth(date.getUTCMonth()+months);
  const last=new Date(Date.UTC(date.getUTCFullYear(),date.getUTCMonth()+1,0)).getUTCDate();date.setUTCDate(Math.min(day,last));return date.getTime()-offset;
}
function appendMembershipPeriods(account: PowerAccount, product: MembershipProduct, sourceId: string, at: number) {
  if(account.membershipPeriods?.some(p=>p.orderId===sourceId))return;
  const periods=account.membershipPeriods??=[];
  // Renewals queue behind the same tier; lower tiers queue behind already purchased premium.
  const starts=Math.max(at,...periods.filter(p=>product.tier==='standard'||p.tier==='premium').map(p=>Date.parse(p.endsAt)));
  const duration=monthAnniversary(starts,product.months)-starts;
  if(product.tier==='premium') {
    for(const p of periods.filter(p=>p.tier==='standard'&&Date.parse(p.endsAt)>starts)) {
      const start=Date.parse(p.startsAt), end=Date.parse(p.endsAt);
      p.startsAt=new Date(Math.max(start,starts)+duration).toISOString();
      p.endsAt=new Date(end+duration).toISOString();
    }
  }
  for(let i=0;i<product.months;i++) periods.push({id:`${sourceId}:${i}`,orderId:sourceId,tier:product.tier,startsAt:new Date(monthAnniversary(starts,i)).toISOString(),endsAt:new Date(monthAnniversary(starts,i+1)).toISOString(),grantedMicros:product.monthlyMicros,remainingMicros:product.monthlyMicros,version:product.version});
  account.updatedAt=new Date(at).toISOString();
  return starts;
}
export function grantMembership(db: Database, order: RechargeOrder, at=Date.now()) {
  const product=order.product;if(!product)throw new Error('订单不包含会员');
  const account=membershipAccount(db,order);
  const starts=appendMembershipPeriods(account,product,order.id,at);
  if(starts===undefined)return;
  order.membershipActivatedAt=account.updatedAt;
  db.auditLogs.push({id:uid('aud'),workspaceId:order.workspaceId,action:'membership.activated',targetType:'recharge_order',targetId:order.id,details:{productId:product.id,startsAt:new Date(starts).toISOString(),months:product.months},createdAt:account.updatedAt});
}
const keyGiftPrefix = 'one-key-gift:';
/** Called in the first activation transaction. The station owns the issue record;
 * the activated Key's personal owner receives the membership. No sale or credit. */
export function grantFactoryMembership(db: Database, deviceId: string, at: number) {
  const device = db.oneKeyDevices.find(d=>d.id===deviceId && d.status==='active' && d.accessScope==='personal');
  const book = db.factoryBook;
  if (!device?.volumeUUID || !book) throw new Error('请核对激活设备');
  const entry = book.entries.find(e=>e.serial===device.serialNumber && e.volumeUUID===device.volumeUUID && e.readyAt);
  if (!entry) throw new Error('制盘记录未确认');
  if (entry.gift!=='standard-monthly' || entry.giftGrantedAt || entry.giftAlreadyGranted) return false;
  if (entry.replaces) {
    const previous=book.entries.find(e=>e.serial===entry.replaces && e.reissue?.replacedBy===entry.serial &&
      e.hardwareHash===entry.hardwareHash && e.volumeUUID===entry.sourceVolumeUUID &&
      e.workspaceId===entry.workspaceId && e.userId===entry.userId);
    const old=db.oneKeyDevices.find(d=>d.id===previous?.reissue?.oldDeviceId && d.serialNumber===entry.replaces &&
      d.volumeUUID===previous?.volumeUUID && d.status==='revoked');
    if (!previous || !old) throw new Error('返工记录未确认');
    // A new owner has an independent entitlement. A tester activating the
    // same physical unit twice must not receive two months for one Key.
    if (previous.giftGrantedAt && old.userId===device.userId) {
      entry.giftAlreadyGranted=true;
      book.revision++;
      return false;
    }
  }
  const account = membershipAccount(db,device);
  const product = products(catalog(db)).find(p=>p.id==='standard-monthly')!;
  const source = keyGiftPrefix + device.id;
  const starts = appendMembershipPeriods(account,product,source,at);
  if (starts===undefined) throw new Error('会员赠送记录不一致');
  entry.giftGrantedAt = new Date(at).toISOString();
  entry.giftStartsAt = new Date(starts).toISOString();
  entry.giftEndsAt = new Date(monthAnniversary(starts,product.months)).toISOString();
  book.revision++;
  db.auditLogs.push({id:uid('aud'),workspaceId:account.workspaceId,actorUserId:account.userId,
    action:'membership.key.gift.granted',targetType:'device',targetId:device.id,createdAt:entry.giftGrantedAt,
    details:{productId:product.id,months:product.months,startsAt:entry.giftStartsAt,endsAt:entry.giftEndsAt}});
  return true;
}
/** One gift per existing person, in one owned personal wallet. No fake purchase or wallet credit. */
export function activateMembershipOnly(db: Database, at=Date.now()) {
  const campaignId='2026-10-membership-only-welcome';
  if(db.settings.membershipOnlyRollout)return false;
  let giftedUsers=0;
  for(const user of db.users) {
    const eligible=db.powerAccounts.filter(a=>a.userId===user.id && !companyWorkspace(db,a.workspaceId)
      && db.workspaces.some(w=>w.id===a.workspaceId&&w.status==='active')
      && db.workspaceMembers.some(m=>m.userId===user.id&&m.workspaceId===a.workspaceId&&m.status!=='disabled'));
    const account=eligible.find(a=>a.workspaceId===user.defaultWorkspaceId)??eligible[0];
    if(!account||account.membershipWelcomeGift?.campaignId===campaignId)continue;
    const product:MembershipProduct={...products(catalog(db)).find(p=>p.id==='standard-monthly')!,id:campaignId,label:'老用户赠送 · 3个月普通会员',months:3,amountFen:0};
    const starts=appendMembershipPeriods(account,product,`${campaignId}:${user.id}`,at)!;
    account.membershipWelcomeGift={campaignId,months:3,startsAt:new Date(starts).toISOString()};
    giftedUsers++;
    db.auditLogs.push({id:uid('aud'),workspaceId:account.workspaceId,action:'membership.welcome.granted',targetType:'power_account',targetId:account.id,
      details:{userId:user.id,campaignId,months:3,startsAt:account.membershipWelcomeGift.startsAt},createdAt:new Date(at).toISOString()});
  }
  db.settings.membershipOnlyRollout={id:campaignId,activatedAt:new Date(at).toISOString(),giftedUsers};
  db.auditLogs.push({id:uid('aud'),action:'membership.only.launched',targetType:'settings',details:{...db.settings.membershipOnlyRollout,legacyBalancesPreserved:true},createdAt:new Date(at).toISOString()});
  return true;
}
export function activateKeyMembership(db:Database, scope:{workspaceId:string;userId:string}, orderId:string, at=Date.now()) {
  const order=db.rechargeOrders.find(o=>o.id===orderId&&o.workspaceId===scope.workspaceId&&o.userId===scope.userId);
  if(!order||order.status!=='paid'||order.product?.kind!=='key'||!order.fulfilledDeviceId) throw new Error('启动器套餐尚未交付');
  if(!db.oneKeyDevices.some(d=>d.id===order.fulfilledDeviceId&&d.workspaceId===scope.workspaceId&&d.userId===scope.userId&&d.status==='active'))throw new Error('启动器未绑定当前账号');
  grantMembership(db,order,at);return order;
}
export function membershipSummary(db:Database, scope:{workspaceId:string;userId:string}, at=Date.now()) {
  const account=membershipAccount(db,scope),current=activePeriod(account,at);
  // A later upgrade can postpone gift dates. Show the actual personal schedule.
  const keyGifts=(account.membershipPeriods??[]).filter(p=>p.orderId?.startsWith(keyGiftPrefix) && Date.parse(p.endsAt)>at)
    .map(p=>({startsAt:p.startsAt,endsAt:p.endsAt}));
  const reserved=current ? (account.powerHolds??[]).flatMap(h=>h.periods).filter(p=>p.id===current.id).reduce((n,p)=>n+p.amountMicros,0):0;
  const remaining=current?Math.max(0,current.remainingMicros-reserved):0;
  const config=catalog(db);
  return {welcomeGift:account.membershipWelcomeGift??null,enabled:config.enabled,products:config.enabled?products(config):[],annualDiscountPercent:config.annualDiscountBps/100,active:current?{tier:current.tier,remainingPercent:Math.round(remaining/current.grantedMicros*1000)/10,resetsAt:current.endsAt}:null,
    keyGifts,
    permanentPowerMicros:account.balanceMicros,
    withdrawablePowerMicros:Math.max(0,Math.min(account.balanceMicros-(account.paidBalanceMicros??0),account.withdrawableBalanceMicros??0)),
    withdrawalsEnabled:false,
    purchasedBalanceCny:Math.floor(account.balanceMicros*7/1e4)/100,
    scheduled:account.membershipPeriods?.filter(p=>Date.parse(p.startsAt)>at).map(p=>({tier:p.tier,startsAt:p.startsAt,endsAt:p.endsAt}))??[],
    pendingKeys:db.rechargeOrders.filter(o=>o.workspaceId===scope.workspaceId&&o.userId===scope.userId&&o.product?.kind==='key'&&o.status==='paid'&&!o.membershipActivatedAt).map(o=>({id:o.id,label:o.product!.label,ready:!!o.fulfilledDeviceId}))};
}

/** Offline Key sales use the existing manual provisioning workflow, never a synthetic WeChat callback. */
export function recordKeySale(db:Database, actorUserId:string, input:{operationId:string;userId:string;workspaceId:string;productId:string;paymentReference:string}) {
  if(!db.users.some(u=>u.id===actorUserId&&u.role==='admin'&&u.enabled))throw new Error('需要管理员权限');
  membershipAccount(db,input);
  if(!/^[a-zA-Z0-9-]{16,80}$/.test(input.operationId)||typeof input.paymentReference!=='string'||input.paymentReference.trim().length<6||input.paymentReference.length>120)throw new Error('请填写已核验的收款凭据');
  const id=`KEY${input.operationId}`,existing=db.rechargeOrders.find(o=>o.id===id);
  if(existing){if(existing.userId!==input.userId||existing.workspaceId!==input.workspaceId||existing.product?.id!==input.productId||existing.externalPaymentReference!==input.paymentReference.trim())throw new Error('订单重试不一致');return existing;}
  const product=products(catalog(db)).find(p=>p.id===input.productId&&p.kind==='key');
  if(!catalog(db).enabled||!product)throw new Error('套餐尚未开放');
  if(db.rechargeOrders.some(o=>o.externalPaymentReference===input.paymentReference.trim()))throw new Error('收款凭据已入账');
  const timestamp=new Date().toISOString();
  const order:RechargeOrder={id,userId:input.userId,workspaceId:input.workspaceId,product:structuredClone(product),requestedMicros:0,amountCny:product.amountFen/100,cnyPerPowerSnapshot:7,status:'paid',createdAt:timestamp,paidAt:timestamp,externalPaymentReference:input.paymentReference.trim()};
  db.rechargeOrders.push(order);
  db.auditLogs.push({id:uid('aud'),workspaceId:input.workspaceId,actorUserId,action:'membership.key.offline_sale',targetType:'recharge_order',targetId:id,details:{productId:product.id,amountFen:product.amountFen,paymentReference:order.externalPaymentReference},createdAt:timestamp});return order;
}
