// Pure money conversion shared by checkout and the server. Always settle the
// order's stored integer amount, never an amount computed by the browser.
export const TOP_UP_CNY_PER_POWER = 7;
export function topUpMicros(fen: number): number {
  if (!Number.isSafeInteger(fen) || fen < 1 || fen > 1_000_000) throw new Error('金额需在 0.01 至 10,000 元之间');
  return Math.floor(fen * 10_000 / TOP_UP_CNY_PER_POWER);
}
