import type { AccountScope } from './betaProfile.js';
import type { CuriousSession, CuriousSessionArchive } from './curiousOnboarding.js';
import type { Database, ModelUsageRecord, PowerLedgerEntry } from './types.js';

export const curiousActivity = '和 ONE 认识一下';
export type CuriousUsage = {
  stage?: 'context'|'habit';
  retry?: boolean;
  at: string;
} & ({status:'settled';chargedMicros:number}|{status:'not_charged'|'unconfirmed'});

/** Only the owner can see these costs. A reservation, a missing row, or a
 * failed question parser cannot tell us what the user was actually charged. */
export function curiousUsageReader(db: Database, scope: AccountScope, current?: CuriousSession) {
  if (!current) return () => ({});
  const requests = new Set([current,...(current.history ?? [])].flatMap(session =>
    session.receipts.map(receipt => session.id + '_' + receipt.id)));
  const records = new Map<string, ModelUsageRecord[]>();
  const charges = new Map<string, PowerLedgerEntry[]>();
  const usageIds = new Set<string>();
  for (const row of db.modelUsageRecords ?? []) {
    if (row.workspaceId !== scope.workspaceId || row.userId !== scope.userId ||
      !row.requestId || !requests.has(row.requestId) || row.activity !== curiousActivity || row.sponsorship || row.commercial) continue;
    usageIds.add(row.id);
    records.set(row.requestId, [...(records.get(row.requestId) ?? []), row]);
  }
  if (usageIds.size) for (const entry of db.powerLedger ?? []) {
    if (entry.workspaceId !== scope.workspaceId || (entry.actorUserId ?? entry.userId) !== scope.userId ||
      entry.type !== 'usage' || !entry.usageRecordId || !usageIds.has(entry.usageRecordId)) continue;
    charges.set(entry.usageRecordId, [...(charges.get(entry.usageRecordId) ?? []), entry]);
  }
  return (session: CuriousSessionArchive) => {
    const usage: CuriousUsage[] = [];
    for (const receipt of session.receipts) {
      const matches = records.get(session.id + '_' + receipt.id);
      // Old receipts predate the stage tag. Count only exact billed matches.
      if (!receipt.followUp && !matches) continue;
      const row = matches?.length === 1 ? matches[0] : undefined;
      const entries = row ? charges.get(row.id) : undefined;
      const facts = {at: row?.createdAt ?? receipt.at, stage: receipt.followUp, retry: receipt.retry};
      if (row?.status === 'success' && row.reservedMicros === 0 && Number.isSafeInteger(row.chargedMicros)
        && row.chargedMicros! >= 0 && entries?.length === 1 && entries[0].amountMicros === -row.chargedMicros!) {
        usage.push({...facts, status:'settled', chargedMicros:row.chargedMicros!});
      } else if (row && (row.status === 'failed' || row.status === 'waived') &&
        row.chargedMicros === 0 && row.reservedMicros === 0 && !entries) {
        usage.push({...facts, status:'not_charged'});
      } else usage.push({...facts, status:'unconfirmed'});
    }
    return usage.length ? {questionUsage:usage} : {};
  };
}
