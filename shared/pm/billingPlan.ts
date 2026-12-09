/**
 * Plan-aware billing terms (Growth Partnership Agreement): plan + rates (versioned in pm_commission_terms),
 * agreement, payment method, cleaning, Launch Package (pm_properties) and monthly benchmarks
 * (pm_property_benchmarks). Rates are stored as charged: Launch option C's +2 points are already included.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { changePmCommission, getPmPropertyDetail } from "./propertyStore.js";
import type { PmPropertyDetail } from "./types.js";
import { buildMonthStatement } from "./statementMath.js";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

export const BILLING_PLANS = ["standard", "full_service", "aligned_growth", "confidence_partner", "managed_essentials", "custom"] as const;
export type BillingPlan = (typeof BILLING_PLANS)[number];
export const LAUNCH_PAYMENTS = ["at_signing", "first_invoice", "no_upfront", "installments"] as const;
export type LaunchPayment = (typeof LAUNCH_PAYMENTS)[number];
export type BenchmarkSource = "last_year" | "market" | "edited";

export type BenchmarkRow = {
  year: number;
  month: number;
  amount_cents: number | null;
  source: BenchmarkSource;
  blocked_nights: number;
};

export function isGrowthPlan(plan: string | null | undefined): boolean {
  return plan === "aligned_growth" || plan === "confidence_partner";
}

export { ESSENTIALS_TIER_CENTS, essentialsFeeCents, FIP_MRG_CAP_CENTS, fipBuyoutCents } from "./billingRules.js";

const isDate = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const intIn = (v: unknown, lo: number, hi: number, what: string): number => {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < lo || n > hi) throw new Error(`${what} must be between ${lo} and ${hi}.`);
  return n;
};

export async function listBenchmarks(propertyId: string): Promise<BenchmarkRow[]> {
  const { data, error } = await db()
    .from("pm_property_benchmarks")
    .select("year, month, amount_cents, source, blocked_nights")
    .eq("property_id", propertyId)
    .order("year")
    .order("month");
  if (error) throw error;
  return (data ?? []) as BenchmarkRow[];
}

export type SaveBillingInput = {
  property_id: string;
  /** Only when the plan or rates change: closes the current term and starts this one. */
  term?: { plan: BillingPlan; rate_bps: number; above_bps: number | null; effective_from: string } | null;
  commission_base_mode: "nightly" | "nightly_minus_host_fee";
  cleaning_fee_keeper: "mrg" | "host";
  cleaning_paid_by: "mrg" | "host";
  cleaning_rate_cents: number;
  /** Only sent when changed, so saving works before the SQL has run. */
  cleaning_hst?: boolean;
  hst_mode: "cohost" | "invoice";
  hst_bps: number;
  cohost_payout_bps: number | null;
  payment_method: "auto_deduction" | "invoice";
  agreement_start: string | null;
  agreement_term_months: number;
  launch_package_cents: number | null;
  launch_extra_rooms: number;
  launch_payment: LaunchPayment | null;
  launch_paid_on: string | null;
  /** Rows to upsert (only the years the card changed). */
  benchmarks?: BenchmarkRow[];
  ess_tier?: "book" | "optimize" | null;
  ess_commitment?: "monthly" | "12" | null;
  ess_pay_by?: "pad" | "card" | null;
  fip_on?: boolean;
  fip_furniture_cost_cents?: number | null;
  fip_design_package?: "essential" | "signature" | null;
  fip_floor_plan?: boolean;
  fip_design_paid_on?: string | null;
  fip_start?: string | null;
  /** "Confirm and save": the terms match the signed contract. Recorded with who confirmed. */
  confirm_contract?: boolean;
  /** Set by the server from the session, never by the client. */
  confirmed_by?: string;
  /** Contract fill (server only): which signed contract these terms came from. Clears any earlier confirmation. */
  contract_source?: { id: string; label: string; signed_on: string | null } | null;
};

export async function savePropertyBilling(input: SaveBillingInput): Promise<PmPropertyDetail> {
  const id = input.property_id;
  const one = <T extends string>(v: unknown, allowed: readonly T[], what: string): T => {
    if (!allowed.includes(v as T)) throw new Error(`${what} is not valid.`);
    return v as T;
  };
  const updates: Record<string, unknown> = {
    updated_at: new Date().toISOString(),
    commission_base_mode: one(input.commission_base_mode, ["nightly", "nightly_minus_host_fee"] as const, "Fee base"),
    cleaning_fee_keeper: one(input.cleaning_fee_keeper, ["mrg", "host"] as const, "Cleaning fee"),
    cleaning_paid_by: one(input.cleaning_paid_by, ["mrg", "host"] as const, "Cleaner payer"),
    cleaning_rate_cents: intIn(input.cleaning_rate_cents, 0, 10_000_00, "Rate per turnover (cents)"),
    hst_mode: one(input.hst_mode, ["cohost", "invoice"] as const, "HST mode"),
    hst_bps: intIn(input.hst_bps, 0, 2000, "HST (bps)"),
    cohost_payout_bps: input.cohost_payout_bps == null ? null : intIn(input.cohost_payout_bps, 0, 10000, "Co-host payout (bps)"),
    payment_method: one(input.payment_method, ["auto_deduction", "invoice"] as const, "Payment method"),
    agreement_start: input.agreement_start ? (isDate(input.agreement_start) ? input.agreement_start : (() => { throw new Error("Start date must be YYYY-MM-DD."); })()) : null,
    agreement_term_months: intIn(input.agreement_term_months, 1, 120, "Term (months)"),
    launch_package_cents: input.launch_package_cents == null ? null : intIn(input.launch_package_cents, 0, 100_000_00, "Launch package (cents)"),
    launch_extra_rooms: intIn(input.launch_extra_rooms, 0, 50, "Extra furnished rooms"),
    launch_payment: input.launch_payment == null ? null : one(input.launch_payment, LAUNCH_PAYMENTS, "Launch payment"),
    launch_paid_on: input.launch_paid_on ? (isDate(input.launch_paid_on) ? input.launch_paid_on : (() => { throw new Error("Paid on must be YYYY-MM-DD."); })()) : null,
  };
  if (typeof input.cleaning_hst === "boolean") updates.cleaning_hst = input.cleaning_hst;
  const optDate = (v: unknown, what: string) => (v ? (isDate(v) ? v : (() => { throw new Error(`${what} must be YYYY-MM-DD.`); })()) : null);
  if (input.ess_tier !== undefined) updates.ess_tier = input.ess_tier == null ? null : one(input.ess_tier, ["book", "optimize"] as const, "Essentials tier");
  if (input.ess_commitment !== undefined)
    updates.ess_commitment = input.ess_commitment == null ? null : one(input.ess_commitment, ["monthly", "12"] as const, "Essentials commitment");
  if (input.ess_pay_by !== undefined) updates.ess_pay_by = input.ess_pay_by == null ? null : one(input.ess_pay_by, ["pad", "card"] as const, "Essentials payment");
  if (input.fip_on !== undefined) updates.fip_on = Boolean(input.fip_on);
  if (input.fip_furniture_cost_cents !== undefined)
    updates.fip_furniture_cost_cents = input.fip_furniture_cost_cents == null ? null : intIn(input.fip_furniture_cost_cents, 0, 1_000_000_00, "Furniture cost (cents)");
  if (input.fip_design_package !== undefined)
    updates.fip_design_package = input.fip_design_package == null ? null : one(input.fip_design_package, ["essential", "signature"] as const, "Design package");
  if (input.fip_floor_plan !== undefined) updates.fip_floor_plan = Boolean(input.fip_floor_plan);
  if (input.fip_design_paid_on !== undefined) updates.fip_design_paid_on = optDate(input.fip_design_paid_on, "Design package paid on");
  if (input.fip_start !== undefined) updates.fip_start = optDate(input.fip_start, "Program start date");
  if (input.contract_source !== undefined) {
    updates.billing_contract_id = input.contract_source?.id ?? null;
    updates.billing_contract_label = input.contract_source?.label ?? null;
    updates.billing_contract_signed_on = input.contract_source?.signed_on ?? null;
    updates.billing_confirmed_at = null;
    updates.billing_confirmed_by = null;
  } else if (input.confirm_contract) {
    updates.billing_confirmed_at = new Date().toISOString();
    updates.billing_confirmed_by = (input.confirmed_by || "Admin").slice(0, 60);
  }

  // Validate everything before writing anything.
  let term: SaveBillingInput["term"] = null;
  if (input.term) {
    const plan = one(input.term.plan, BILLING_PLANS, "Plan");
    const rate = intIn(input.term.rate_bps, 0, 10000, "Rate (bps)");
    const above = isGrowthPlan(plan) ? intIn(input.term.above_bps, 0, 10000, "Above benchmark rate (bps)") : null;
    if (plan === "managed_essentials" && rate !== 0) throw new Error("Managed Essentials is a flat fee: rate must be 0.");
    if (!isDate(input.term.effective_from)) throw new Error("Effective from must be a date.");
    term = { plan, rate_bps: rate, above_bps: above, effective_from: input.term.effective_from };
  }
  const rows = (input.benchmarks ?? []).map((b) => ({
    property_id: id,
    year: intIn(b.year, 2020, 2100, "Year"),
    month: intIn(b.month, 1, 12, "Month"),
    amount_cents: b.amount_cents == null ? null : intIn(b.amount_cents, 0, 100_000_000, "Benchmark (cents)"),
    source: one(b.source, ["last_year", "market", "edited"] as const, "Benchmark source"),
    blocked_nights: intIn(b.blocked_nights ?? 0, 0, 31, "Blocked nights"),
    updated_at: new Date().toISOString(),
  }));

  const { error } = await db().from("pm_properties").update(updates).eq("id", id);
  if (error) throw error;
  if (rows.length) {
    const { error: bErr } = await db().from("pm_property_benchmarks").upsert(rows, { onConflict: "property_id,year,month" });
    if (bErr) throw bErr;
  }
  if (term) {
    await changePmCommission({
      property_id: id,
      rate_bps: term.rate_bps,
      effective_from: term.effective_from,
      note: "Billing terms",
      plan: term.plan,
      above_bps: term.above_bps,
    });
  }
  const detail = await getPmPropertyDetail(id);
  if (!detail) throw new Error("Could not reload property.");
  return detail;
}

/** Net Booking Revenue for one month: nightly rates minus the platform host fee (cleaning and taxes excluded). */
function netBookingCents(s: { nightly_total_cents: number; airbnb_host_fees_cents: number }): number {
  return Math.max(0, (s.nightly_total_cents || 0) - (s.airbnb_host_fees_cents || 0));
}

/**
 * Benchmarks to fill the card's grid for `year` (not saved here: the card saves them).
 * last_year: average of the same month across the two previous years that have bookings (Hospitable, net of fees).
 * market: the latest Report 1 for this client with AirROI monthly market data.
 */
export async function seedBenchmarks(
  propertyId: string,
  year: number,
  source: "last_year" | "market",
): Promise<{ amounts: (number | null)[]; note: string }> {
  const detail = await getPmPropertyDetail(propertyId);
  if (!detail) throw new Error("Property not found.");
  if (source === "last_year") {
    if (!detail.hospitable_property_id) throw new Error("Link Hospitable first: there’s no booking history to use.");
    const years = [year - 1, year - 2];
    const months = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
    const stmts = await Promise.all(
      years.flatMap((y) => months.map((m) => buildMonthStatement(propertyId, `${y}-${m}`).catch(() => null))),
    );
    const amounts = months.map((_, i) => {
      const vals = years
        .map((_, yi) => stmts[yi * 12 + i])
        .filter((s): s is NonNullable<typeof s> => !!s && s.reservation_count > 0)
        .map(netBookingCents);
      return vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length / 100) * 100 : null;
    });
    if (amounts.every((a) => a == null)) {
      throw new Error(`No synced Hospitable bookings in ${year - 2} or ${year - 1}. Refresh earnings for those months, or use the Report 1 market.`);
    }
    return { amounts, note: `Average of ${year - 2} and ${year - 1} where there were bookings, net of platform fees.` };
  }
  const { data, error } = await db()
    .from("client_reports")
    .select("id, created_at, inputs, airroi_results")
    .eq("client_id", detail.client_id)
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  const street = norm(String(detail.address || "").split(",")[0]);
  const withSeason = (data ?? []).filter((r) => {
    const s = (r.airroi_results as { season?: unknown } | null)?.season;
    return Array.isArray(s) && s.length === 12;
  });
  if (!withSeason.length) throw new Error("No Report 1 with market seasonality for this client. Run a report first, or enter the benchmarks.");
  const match =
    (street && withSeason.find((r) => norm(JSON.stringify(r.inputs ?? {})).includes(street) || norm(JSON.stringify((r.airroi_results as Record<string, unknown>)?.address ?? "")).includes(street))) ||
    withSeason[0];
  const season = (match.airroi_results as { season: number[] }).season;
  return {
    amounts: season.map((v) => (Number(v) > 0 ? Math.round(Number(v)) * 100 : null)),
    note: "From the Report 1 market (AirROI monthly revenue for similar homes).",
  };
}
