/**
 * Fill a new property's billing terms from the client's signed CRM contract.
 * The CRM send form saves plan, term, launch payment and benchmarks on the lead (crm_contract_details_v1.sql);
 * the rules each agreement sets (fee base, co-host split, who pays the cleaner) come from the contract PDFs.
 * Go-live check row e13 is where Ryan/Shane confirm the result.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { listSignedContractsForClient } from "./contractStore.js";
import { getPmPropertyDetail } from "./propertyStore.js";
import type { PmPropertyDetail } from "./types.js";
import { savePropertyBilling, type BenchmarkRow, type BillingPlan, type LaunchPayment, type SaveBillingInput } from "./billingPlan.js";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

export type SignedContractFields = {
  plan_tier: string;
  term: string;
  launch_payment: string;
  benchmarks: Record<string, number> | null;
  design_package: string;
};

export type ContractBilling = {
  plan: BillingPlan;
  rate_bps: number;
  above_bps: number | null;
  term_months: number;
  launch_payment: LaunchPayment | null;
  commission_base_mode: "nightly" | "nightly_minus_host_fee";
  /** Management Agreement: the owner keeps and pays their own cleaner. null = leave as is. */
  cleaner: "host" | null;
  hst_bps: number;
  cohost_payout_bps: number;
  /** Dollars by month key (jan … dec), growth plans only. */
  benchmarks: Record<string, number> | null;
};

const BASE: Record<string, [BillingPlan, number, number | null]> = {
  standard: ["standard", 2000, null],
  full_service: ["full_service", 2500, null],
  full: ["full_service", 2500, null],
  aligned_growth: ["aligned_growth", 1000, 3500],
  ag: ["aligned_growth", 1000, 3500],
  confidence_partner: ["confidence_partner", 500, 4500],
  cp: ["confidence_partner", 500, 4500],
};
const LAUNCH: Record<string, LaunchPayment> = { A: "at_signing", B: "first_invoice", C: "no_upfront", D: "installments" };
export const BM_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Airbnb's co-host split takes whole numbers and adds no HST: fee + 13% HST, rounded up (20% → 23%, 25% → 29%). */
export function cohostSplitBps(rateBps: number): number {
  return Math.ceil((rateBps * 113) / 10000) * 100;
}

/** Pure mapping from the lead's contract fields to billing terms. null = nothing billing can use (e.g. Managed Essentials). */
export function billingFromContract(c: SignedContractFields): ContractBilling | null {
  const tier = c.plan_tier.trim().toLowerCase();
  const furnitureOnly = !tier && !!c.design_package.trim();
  // The Furniture Investment Program requires Full Service on the 24-month term.
  const hit = furnitureOnly ? BASE.full_service : BASE[tier];
  if (!hit) return null;
  const [plan, rate0, above0] = hit;
  const growth = above0 != null;
  const launch = LAUNCH[c.launch_payment.trim().toUpperCase()] ?? null;
  // Launch option C: +2 points on each fee rate for the whole agreement (rates are stored as charged).
  const bump = launch === "no_upfront" ? 200 : 0;
  const rate = rate0 + bump;
  const above = above0 == null ? null : above0 + bump;
  const split = cohostSplitBps(rate);
  return {
    plan,
    rate_bps: rate,
    above_bps: above,
    term_months: furnitureOnly ? 24 : growth ? 12 : c.term.trim() === "24" ? 24 : 12,
    launch_payment: launch,
    // Management Agreement: fee on nightly rate + guest-paid add-ons, platform fee not deducted.
    // Growth Partnership: Net Booking Revenue (nightly + upsells − platform host fee).
    commission_base_mode: growth ? "nightly_minus_host_fee" : "nightly",
    cleaner: growth ? null : "host",
    hst_bps: split - rate,
    cohost_payout_bps: split,
    benchmarks: growth && c.benchmarks ? c.benchmarks : null,
  };
}

/** Benchmark rows for every month of the term, starting with the agreement's start month. */
export function benchmarkRowsForTerm(benchmarks: Record<string, number>, start: string, termMonths: number): BenchmarkRow[] {
  const y0 = Number(start.slice(0, 4));
  const m0 = Number(start.slice(5, 7)) - 1;
  const rows: BenchmarkRow[] = [];
  for (let i = 0; i < termMonths; i++) {
    const idx = m0 + i;
    const year = y0 + Math.floor(idx / 12);
    const month = (idx % 12) + 1;
    const dollars = Number(benchmarks[BM_KEYS[month - 1]]);
    rows.push({
      year,
      month,
      amount_cents: Number.isFinite(dollars) && dollars > 0 ? Math.round(dollars * 100) : null,
      source: "edited",
      blocked_nights: 0,
    });
  }
  return rows;
}

type LeadContractRow = {
  contract_id: string | null;
  contract_plan_tier: string | null;
  contract_term: string | null;
  contract_launch_payment: string | null;
  contract_benchmarks: Record<string, number> | null;
  contract_design_package: string | null;
};

/**
 * Apply the client's signed contract to a property's billing terms. Never throws for "no contract":
 * returns applied=false with a reason so property creation is never blocked.
 */
export async function applyContractPrefill(
  propertyId: string,
): Promise<{ applied: boolean; reason: string; property: PmPropertyDetail | null }> {
  const p = await getPmPropertyDetail(propertyId);
  if (!p) return { applied: false, reason: "Property not found.", property: null };

  const { data, error } = await db()
    .from("leads")
    .select("contract_id, contract_plan_tier, contract_term, contract_launch_payment, contract_benchmarks, contract_design_package")
    .eq("client_id", p.client_id)
    .eq("contract_status", "signed")
    .not("contract_is_blank", "is", true);
  if (error) throw error;
  const leads = (data ?? []) as LeadContractRow[];
  if (!leads.length) return { applied: false, reason: "No signed CRM contract for this client.", property: p };

  const signed = await listSignedContractsForClient(p.client_id).catch(() => []);
  // Prefer the lead whose contract is the most recently signed one.
  const lead = leads.find((l) => signed[0] && l.contract_id === signed[0].id) ?? leads[0]!;
  const contract = signed.find((c) => c.id === lead.contract_id) ?? signed[0];

  const terms = billingFromContract({
    plan_tier: lead.contract_plan_tier ?? "",
    term: lead.contract_term ?? "",
    launch_payment: lead.contract_launch_payment ?? "",
    benchmarks: lead.contract_benchmarks,
    design_package: lead.contract_design_package ?? "",
  });
  if (!terms) {
    return { applied: false, reason: "The signed contract is a plan billing doesn't cover yet (Managed Essentials).", property: p };
  }

  const start = String(contract?.signed_on || contract?.signed_at || new Date().toISOString()).slice(0, 10);
  const input: SaveBillingInput = {
    property_id: propertyId,
    term: { plan: terms.plan, rate_bps: terms.rate_bps, above_bps: terms.above_bps, effective_from: start },
    commission_base_mode: terms.commission_base_mode,
    cleaning_fee_keeper: terms.cleaner ?? p.cleaning_fee_keeper,
    cleaning_paid_by: terms.cleaner ?? p.cleaning_paid_by ?? "mrg",
    cleaning_rate_cents: p.cleaning_rate_cents ?? 0,
    hst_mode: "cohost",
    hst_bps: terms.hst_bps,
    cohost_payout_bps: terms.cohost_payout_bps,
    payment_method: "auto_deduction",
    agreement_start: start,
    agreement_term_months: terms.term_months,
    launch_package_cents: p.launch_package_cents ?? null,
    launch_extra_rooms: p.launch_extra_rooms ?? 0,
    launch_payment: terms.launch_payment,
    launch_paid_on: null,
    benchmarks: terms.benchmarks ? benchmarkRowsForTerm(terms.benchmarks, start, terms.term_months) : [],
  };
  const property = await savePropertyBilling(input);
  return { applied: true, reason: `Filled from the contract signed ${start}.`, property };
}
