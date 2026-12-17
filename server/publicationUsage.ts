import type {Database, ModelUsageRecord, PowerLedgerEntry} from './types.js';
import type {Publication, PublicRun} from './publicSharingTypes.js';

export const shareLimit = 20;
export const sessionLimit = 500;
export const questionLimit = 100;

type Owner = Pick<Publication, 'workspaceId'|'userId'>;
// Closing a share releases its slot. Expiry only stops access. Both the
// admission check and the owner's all-pages list must count the same records.
export function occupiedShares(db: Database, owner: Owner) {
  return db.publications!.filter(p => p.workspaceId === owner.workspaceId &&
    p.userId === owner.userId && !p.deletedAt && p.status === 'active');
}

type Amounts = {spent:number; held:number; publisherPaid:number; visitorPaid:number; unverified:number};
const emptyAmounts = ():Amounts => ({spent:0, held:0, publisherPaid:0, visitorPaid:0, unverified:0});

// Use the original settlement, never the current price setting. Keep payer
// identities server-side. A partial or unmatched receipt cannot establish a split.
function addUsage(total: Amounts, row: ModelUsageRecord, run: PublicRun, entries: PowerLedgerEntry[]) {
  const base = row.chargedMicros ?? 0;
  total.spent += base;
  total.held += row.reservedMicros ?? 0;
  if (!base && !entries.length && !row.commercial?.payerChargedMicros && !row.commercial?.publisherChargedMicros) {
    if (row.status === 'needs_review') total.unverified++;
    return;
  }
  const c = row.commercial, snapshot = c?.snapshot;
  const publisher = c ? c.publisherChargedMicros : base;
  const visitor = c ? c.payerChargedMicros : 0;
  const valid = (amount: number|undefined):amount is number => amount !== undefined && Number.isSafeInteger(amount) && amount >= 0;
  if (row.status !== 'success' || row.sponsorship || !valid(publisher) || !valid(visitor) ||
    (c && (c.status !== 'settled' || !snapshot || snapshot.publicationId !== run.publicationId ||
      snapshot.publisherWorkspaceId !== row.workspaceId || snapshot.publisherUserId !== row.userId ||
      snapshot.payerWorkspaceId !== run.commerce?.payerWorkspaceId || snapshot.payerUserId !== run.commerce?.payerUserId))) {
    total.unverified++;
    return;
  }
  const pending = entries.slice();
  function match(workspaceId:string,userId:string,amount:number) {
    if (!amount) return true;
    const index = pending.findIndex(entry => entry.workspaceId === workspaceId &&
      (entry.actorUserId ?? entry.userId) === userId && entry.amountMicros === -amount);
    if (index < 0) return false;
    pending.splice(index,1);
    return true;
  }
  if (!match(row.workspaceId,row.userId,publisher) ||
    (snapshot && !match(snapshot.payerWorkspaceId,snapshot.payerUserId,visitor)) || pending.length) {
    total.unverified++;
    return;
  }
  total.publisherPaid += publisher;
  total.visitorPaid += visitor;
}

// One pass per owner page, including when it contains several publications.
// All versions (including expired sessions and API grants) share one allowance.
export function ownerPublicationUsage(db:Database, owner:Owner, page:Publication[]) {
  const selected = page.filter(p => p.workspaceId===owner.workspaceId && p.userId===owner.userId);
  const summaries = new Map(selected.map(p=>[p.id,{...emptyAmounts(),sessions:0,sessionLimit,questionLimit,fullSessions:0}]));
  for (const session of db.publicSessions!) {
    const summary = summaries.get(session.publicationId);
    if (summary && session.workspaceId === owner.workspaceId) summary.sessions++;
  }
  const runs = new Map<string,PublicRun>();
  const questionCounts = new Map<string,number>();
  for (const run of db.publicRuns!) {
    const summary = summaries.get(run.publicationId);
    if (!summary || run.workspaceId !== owner.workspaceId) continue;
    runs.set(run.id,run);
    const key = run.publicationId + ':' + run.sessionId;
    const count = (questionCounts.get(key) ?? 0) + 1;
    questionCounts.set(key,count);
    if (count === questionLimit) summary.fullSessions++;
  }
  const rows = db.modelUsageRecords.filter(row => row.workspaceId===owner.workspaceId &&
    row.userId===owner.userId && runs.has(row.conversationId));
  const receipts = new Map(rows.map(row=>[row.id,[] as PowerLedgerEntry[]]));
  if (receipts.size) for (const entry of db.powerLedger ?? []) {
    if (entry.type === 'usage' && entry.usageRecordId) receipts.get(entry.usageRecordId)?.push(entry);
  }
  for (const row of rows) {
    const run = runs.get(row.conversationId)!;
    addUsage(summaries.get(run.publicationId)!,row,run,receipts.get(row.id)!);
  }
  return summaries;
}
