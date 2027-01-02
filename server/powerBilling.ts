import { CachePrices, CacheUsage, Database, ModelConfig } from "./types.js";
import { activePeriod } from "./memberships.js";
import { uid } from "./security.js";
import { billingAccountUserId, companyWorkspace } from "./enterprisePolicy.js";

export const MICROS_PER_POWER = 1_000_000;
export class PowerAvailabilityError extends Error {
  constructor(message:string,readonly code:'POWER_INSUFFICIENT'|'POWER_ACCOUNT_MISSING'){super(message);}
}
function insufficientPower(db:Database,workspaceId:string){
  return new PowerAvailabilityError(companyWorkspace(db,workspaceId)
    ? '公司电力不足，请联系公司管理员。'
    : '电力不足，请到「设置 → 会员与额度」充值电力，或等待会员额度更新。','POWER_INSUFFICIENT');
}

function micros(value: number) {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.max(1, Math.ceil(value * MICROS_PER_POWER - 1e-7));
}

export function calculateModelPower(model: ModelConfig, inputTokens: number, outputTokens: number, cache?: CacheUsage) {
  model = contextPricedModel(model, inputTokens, cache);
  const cachePower = (prices?: CachePrices) => {
    if (!cache || cache.read + cache.write === 0) return 0;
    const buckets = [[cache.read, prices?.read], [cache.write - cache.write1h, prices?.write], [cache.write1h, prices?.write1h]];
    return buckets.reduce((sum, [tokens, price]) => {
      if (!tokens) return sum;
      if (price === undefined || !Number.isFinite(price) || price < 0) throw new Error("缓存价格未配置");
      return sum + tokens / 1_000_000 * price;
    }, 0);
  };
  const chargedPower = inputTokens / 1_000_000 * model.inputPowerPerMillion
    + outputTokens / 1_000_000 * model.outputPowerPerMillion + cachePower(model.cachePrices);
  const costPower = inputTokens / 1_000_000 * model.costInputPowerPerMillion
    + outputTokens / 1_000_000 * model.costOutputPowerPerMillion + cachePower(model.cacheCostPrices);
  return { chargedMicros: micros(chargedPower), costMicros: micros(costPower) };
}

/** The full request uses one tier; cache buckets are input, output is not. */
export function contextPricedModel(model: ModelConfig, inputTokens: number, cache?: CacheUsage): ModelConfig {
  const tier = model.pricing?.longContext;
  if (!tier || inputTokens + (cache?.read ?? 0) + (cache?.write ?? 0) <= tier.thresholdInputTokens) return model;
  const costs = model.longContextCostPrices;
  if (!costs) throw new Error("长上下文采购价格未配置");
  const factor = model.pricing!.multiplier;
  return { ...model, inputPowerPerMillion: tier.referenceInput * factor, outputPowerPerMillion: tier.referenceOutput * factor,
    cachePrices: tier.referenceCache ? { read: tier.referenceCache.read * factor, write: tier.referenceCache.write * factor, write1h: tier.referenceCache.write1h * factor } : undefined,
    costInputPowerPerMillion: costs.input, costOutputPowerPerMillion: costs.output, cacheCostPrices: costs.cache };
}

export function powerAccount(db: Database, workspaceId: string, userId: string) {
  const payer = billingAccountUserId(db, workspaceId, userId);
  return db.powerAccounts.find((item) => item.workspaceId === workspaceId && item.userId === payer);
}

export function availablePowerMicros(db: Database, workspaceId: string, userId: string, at=Date.now()) {
  const account = powerAccount(db, workspaceId, userId);
  if (!account) return 0;
  const current=activePeriod(account,at);
  // Holds against expired/paused periods cannot reduce the newly issued allowance.
  const holds=account.powerHolds??[];
  const walletHeld=holds.reduce((n,h)=>n+h.walletMicros,0);
  const tracked=holds.reduce((n,h)=>n+h.walletMicros+h.periods.reduce((sum,p)=>sum+p.amountMicros,0),0);
  const legacyHeld=Math.max(0,(account.reservedMicros??0)-tracked);
  const periodHeld=current?holds.flatMap(h=>h.periods).filter(p=>p.id===current.id).reduce((n,p)=>n+p.amountMicros,0):0;
  return Math.max(0,account.balanceMicros-walletHeld-legacyHeld)+Math.max(0,(current?.remainingMicros??0)-periodHeld);
}

export function estimateTokenCeiling(value: unknown) {
  // Conservative text-only reservation estimate, not a promise about provider billing.
  // Vision/hidden-token overruns are handled by the durable settlement's retail cap.
  return Math.max(1, Buffer.byteLength(typeof value === "string" ? value : JSON.stringify(value), "utf8"));
}

export function reservePower(db: Database, params: {
  workspaceId: string; userId: string; amountMicros: number; holdId?: string;
}) {
  const account = powerAccount(db, params.workspaceId, params.userId);
  if (!account) throw new PowerAvailabilityError("电力账户不存在",'POWER_ACCOUNT_MISSING');
  if (!Number.isSafeInteger(params.amountMicros) || params.amountMicros < 0) throw new Error("预占电力必须是非负整数");
  if (availablePowerMicros(db, params.workspaceId, params.userId) < params.amountMicros) throw insufficientPower(db,params.workspaceId);
  if(params.holdId) {
    const holds=account.powerHolds??=[];
    if(holds.some(h=>h.id===params.holdId))throw new Error("请求已预占");
    const period=activePeriod(account);
    const periodHeld=period?holds.flatMap(h=>h.periods).filter(p=>p.id===period.id).reduce((n,p)=>n+p.amountMicros,0):0;
    const monthly=Math.min(params.amountMicros,Math.max(0,(period?.remainingMicros??0)-periodHeld));
    holds.push({id:params.holdId,walletMicros:params.amountMicros-monthly,periods:monthly&&period?[{id:period.id,amountMicros:monthly}]:[]});
  }
  account.reservedMicros = (account.reservedMicros ?? 0) + params.amountMicros;
  account.updatedAt = new Date().toISOString();
  return params.amountMicros;
}

export function releasePower(db: Database, params: {
  workspaceId: string; userId: string; amountMicros: number; holdId?: string;
}) {
  const account = powerAccount(db, params.workspaceId, params.userId);
  if (!account) throw new Error("电力账户不存在");
  const hold=params.holdId?account.powerHolds?.find(h=>h.id===params.holdId):undefined;
  const released=hold?hold.walletMicros+hold.periods.reduce((n,p)=>n+p.amountMicros,0):params.amountMicros;
  if(hold)account.powerHolds=account.powerHolds!.filter(h=>h.id!==hold.id);
  account.reservedMicros = Math.max(0, (account.reservedMicros ?? 0) - Math.max(0, released));
  account.updatedAt = new Date().toISOString();
}

export function creditPower(db: Database, params: {
  workspaceId: string; userId: string; amountMicros: number; type: "gift" | "recharge" | "adjustment" | "refund";
  title: string; createdByUserId?: string; batchId?: string;
}) {
  const account = powerAccount(db, params.workspaceId, params.userId);
  if (!account) throw new Error("电力账户不存在");
  if (!Number.isSafeInteger(params.amountMicros) || params.amountMicros <= 0 || !Number.isSafeInteger(account.balanceMicros + params.amountMicros)) throw new Error("电力数量必须为有效正数");
  if (account.userId !== params.userId) throw new Error("企业额度请通过公司对公到账入口入账");
  const before = account.balanceMicros;
  const paidBefore=Math.max(0,Math.min(before,account.paidBalanceMicros??0));
  account.balanceMicros += params.amountMicros;
  account.paidBalanceMicros=paidBefore+(params.type==='recharge'?params.amountMicros:0);
  account.updatedAt = new Date().toISOString();
  const entry = { id: uid("pwl"), workspaceId: params.workspaceId, userId: params.userId, type: params.type, amountMicros: params.amountMicros,paidPrincipalMicros:params.type==='recharge'?params.amountMicros:0,bonusMicros:params.type==='recharge'?0:params.amountMicros, balanceBeforeMicros: before, balanceAfterMicros: account.balanceMicros, title: params.title, batchId: params.batchId, createdByUserId: params.createdByUserId, createdAt: account.updatedAt } as const;
  db.powerLedger.push(entry);
  return entry;
}

export function chargePower(db: Database, params: {
  workspaceId: string; userId: string; amountMicros: number; modelId: string; usageRecordId: string; title: string; holdId?: string;
}) {
  const account = powerAccount(db, params.workspaceId, params.userId);
  if (!account) throw new Error("电力账户不存在");
  if (!Number.isSafeInteger(params.amountMicros) || params.amountMicros < 0) throw new Error("扣费必须是有效的非负整数");
  const hold=params.holdId?account.powerHolds?.find(h=>h.id===params.holdId):undefined;
  const held=hold?hold.walletMicros+hold.periods.reduce((n,p)=>n+p.amountMicros,0):0;
  if (hold ? held<params.amountMicros : availablePowerMicros(db,params.workspaceId,params.userId)<params.amountMicros) throw insufficientPower(db,params.workspaceId);
  // Preserve the exact periods behind a settled debit. End dates may shift
  // after upgrades, and a hold may settle after its period ends.
  const membershipDebits: {periodId:string;amountMicros:number}[]=[];
  let membershipMicros=0, left=params.amountMicros;
  if(hold) {
    for(const source of hold.periods) {
      const period=account.membershipPeriods?.find(p=>p.id===source.id);
      const take=Math.min(left,source.amountMicros);
      if(!period||period.remainingMicros<take)throw new Error("会员预占不一致");
      if(take)membershipDebits.push({periodId:period.id,amountMicros:take});
      period.remainingMicros-=take;left-=take;membershipMicros+=take;
    }
    releasePower(db,{...params,amountMicros:held});
  } else {
    const period=activePeriod(account);
    const reserved=period?(account.powerHolds??[]).flatMap(h=>h.periods).filter(p=>p.id===period.id).reduce((n,p)=>n+p.amountMicros,0):0;
    membershipMicros=period?Math.min(left,Math.max(0,period.remainingMicros-reserved)):0;
    if(period&&membershipMicros){
      membershipDebits.push({periodId:period.id,amountMicros:membershipMicros});
      period.remainingMicros-=membershipMicros;
      left-=membershipMicros;
    }
  }
  const before = account.balanceMicros;
  const paidBefore=Math.max(0,Math.min(before,account.paidBalanceMicros??0)),bonusBefore=before-paidBefore;
  const bonusMicros=Math.min(left,bonusBefore),paidPrincipalMicros=left-bonusMicros;
  const withdrawable=Math.max(0,Math.min(bonusBefore,account.withdrawableBalanceMicros??0));
  if(account.withdrawableBalanceMicros!==undefined)account.withdrawableBalanceMicros=withdrawable-Math.max(0,bonusMicros-(bonusBefore-withdrawable));
  account.balanceMicros -= left;
  account.paidBalanceMicros=paidBefore-paidPrincipalMicros;
  account.updatedAt = new Date().toISOString();
  const entry = { id: uid("pwl"), workspaceId: params.workspaceId, userId: account.userId, actorUserId: params.userId, type: "usage" as const, amountMicros: -params.amountMicros,membershipMicros,...(membershipDebits.length?{membershipDebits}:{}),paidPrincipalMicros,bonusMicros:bonusMicros+membershipMicros, balanceBeforeMicros: before, balanceAfterMicros: account.balanceMicros, title: params.title, modelId: params.modelId, usageRecordId: params.usageRecordId, createdAt: account.updatedAt };
  db.powerLedger.push(entry);
  return entry;
}
