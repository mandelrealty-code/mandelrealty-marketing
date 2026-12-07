/** Pure fee rules shared by billing terms, the month statement and the harness (no imports, no cycles). */

/** Managed Essentials Agreement: flat monthly fee, billed in advance, + HST; 12-month commitment saves 5%. */
export const ESSENTIALS_TIER_CENTS = { book: 19900, optimize: 34900 } as const;
export function essentialsFeeCents(tier: string | null | undefined, commitment: string | null | undefined): { fee: number; discount: number } {
  const fee = tier === "optimize" ? ESSENTIALS_TIER_CENTS.optimize : ESSENTIALS_TIER_CENTS.book;
  const discount = commitment === "12" ? Math.round(fee * 0.05) : 0;
  return { fee, discount };
}

/** Furniture Investment Program: MRG invests up to $5,000; buyout = MRG share × months remaining ÷ 24. */
export const FIP_MRG_CAP_CENTS = 500000;
export function fipBuyoutCents(costCents: number, start: string, onDate: string): { monthsServed: number; buyout: number } {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ty, tm, td] = onDate.split("-").map(Number);
  let m = (ty! - sy!) * 12 + (tm! - sm!);
  if (td! < sd!) m -= 1;
  const served = Math.max(0, Math.min(24, m));
  const share = Math.min(Math.max(0, costCents), FIP_MRG_CAP_CENTS);
  return { monthsServed: served, buyout: Math.round((share * (24 - served)) / 24) };
}
