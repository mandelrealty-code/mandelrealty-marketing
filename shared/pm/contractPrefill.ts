/**
 * Fill a new property's billing terms from the client's signed CRM contract.
 * The CRM send form saves the contract details on the lead (crm_contract_details_v1.sql, pm_billing_plans_v2.sql);
 * the rules each agreement sets (fee base, co-host split, who pays the cleaner) come from the contract PDFs.
 * The card shows "Filled from signed contract" until Ryan/Shane press "Confirm and save" (Go-live check e13).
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
  /** v2 CRM fields (null on contracts sent before them). */
  owner_payment?: string | null;
  property_size?: string | null;
  extra_rooms?: number | null;
  furniture_cost_cents?: number | null;
  floor_plan?: boolean | null;
};

export type ContractKind = "management" | "growth" | "essentials" | "furniture";
export const CONTRACT_LABEL: Record<ContractKind, string> = {
  management: "Property Management Agreement",
  growth: "Growth Partnership Agreement",
  essentials: "Managed Essentials Agreement",
  furniture: "Furniture Investment Program Agreement",
};

export type ContractBilling = {
  kind: ContractKind;
  plan: BillingPlan;
  rate_bps: number;
  above_bps: number | null;
  term_months: number;
  launch_payment: LaunchPayment | null;
  /** Launch Package total as charged (30% off on a 24-month term). null = size not on the contract. */
  launch_package_cents: number | null;
  launch_extra_rooms: number;
  commission_base_mode: "nightly" | "nightly_minus_host_fee";
  /** Owner keeps and pays their own cleaner. null = leave as is. */
  cleaner: "host" | null;
  payment_method: "auto_deduction" | "invoice";
  hst_mode: "cohost" | "invoice";
  hst_bps: number;
  cohost_payout_bps: number;
  /** Dollars by month key (jan … dec), growth plans only. */
  benchmarks: Record<string, number> | null;
  ess: { tier: "book" | "optimize"; commitment: "monthly" | "12" } | null;
  fip: { cost_cents: number | null; design: "essential" | "signature" | null; floor_plan: boolean } | null;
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
const ESS_TIER: Record<string, "book" | "optimize"> = { message_book: "book", message_optimize: "optimize" };
const LAUNCH: Record<string, LaunchPayment> = { A: "at_signing", B: "first_invoice", C: "no_upfront", D: "installments" };
/** Schedule L, by property size key 1–5. */
export const LAUNCH_SIZE_DOLLARS: Record<string, number> = { "1": 349, "2": 399, "3": 499, "4": 549, "5": 799 };
const SIZE_ALIASES: Record<string, string> = { studio: "1", "1br": "1", "2br": "2", "3br": "3", "4br": "4", "5br": "5" };
export const BM_KEYS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** Airbnb's co-host split takes whole numbers and adds no HST: fee + 13% HST, rounded up (20% → 23%, 25% → 29%). */
export function cohostSplitBps(rateBps: number): number {
  return Math.ceil((rateBps * 113) / 10000) * 100;
}

/** Launch Package as charged: size + $20 per extra furnished room, 30% off on a 24-month term. */
export function launchPackageCents(size: string, extraRooms: number, termMonths: number): number | null {
  const key = SIZE_ALIASES[size.trim().toLowerCase()] ?? size.trim();
  const price = LAUNCH_SIZE_DOLLARS[key];
  if (price == null) return null;
  const sub = (price + 20 * Math.max(0, extraRooms || 0)) * 100;
  return Math.round(termMonths === 24 ? sub * 0.7 : sub);
}

/** Pure mapping from the lead's contract fields to billing terms. null = nothing billing can use. */
export function billingFromContract(c: SignedContractFields): ContractBilling | null {
  const tier = c.plan_tier.trim().toLowerCase();
  const invoice = c.owner_payment === "invoice";
  const extra = Math.max(0, Math.round(Number(c.extra_rooms) || 0));

  const essTier = ESS_TIER[tier];
  if (essTier) {
    // Flat monthly fee billed in advance by pre-authorized payment or card, + 13% HST. No Launch Package.
    const commitment = c.term.trim() === "12" ? "12" : "monthly";
    return {
      kind: "essentials",
      plan: "managed_essentials",
      rate_bps: 0,
      above_bps: null,
      term_months: commitment === "12" ? 12 : 1,
      launch_payment: null,
      launch_package_cents: null,
      launch_extra_rooms: 0,
      commission_base_mode: "nightly",
      cleaner: "host",
      payment_method: "invoice",
      hst_mode: "invoice",
      hst_bps: 1300,
      cohost_payout_bps: 0,
      benchmarks: null,
      ess: { tier: essTier, commitment },
      fip: null,
    };
  }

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
  const termMonths = furnitureOnly ? 24 : c.term.trim() === "24" ? 24 : 12;
  const split = cohostSplitBps(rate);
  const design = c.design_package.trim().toLowerCase();
  return {
    kind: furnitureOnly ? "furniture" : growth ? "growth" : "management",
    plan,
    rate_bps: rate,
    above_bps: above,
    term_months: termMonths,
    launch_payment: launch,
    launch_package_cents: c.property_size ? launchPackageCents(c.property_size, extra, termMonths) : null,
    launch_extra_rooms: extra,
    // Management Agreement: fee on nightly rate + guest-paid add-ons, platform fee not deducted.
    // Growth Partnership: Net Booking Revenue (nightly + upsells − platform host fee).
    commission_base_mode: growth ? "nightly_minus_host_fee" : "nightly",
    cleaner: growth ? null : "host",
    payment_method: invoice ? "invoice" : "auto_deduction",
    // Invoice: 13% HST on MRG's fees. Automatic deduction: the co-host split carries the fee + HST.
    hst_mode: invoice ? "invoice" : "cohost",
    hst_bps: invoice ? 1300 : split - rate,
    cohost_payout_bps: invoice ? 0 : split,
    benchmarks: growth && c.benchmarks ? c.benchmarks : null,
    ess: null,
    fip:
      furnitureOnly || design
        ? {
            cost_cents: c.furniture_cost_cents ?? null,
            design: design === "signature" ? "signature" : design === "essential" ? "essential" : null,
            floor_plan: Boolean(c.floor_plan),
          }
        : null,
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
  contract_owner_payment: string | null;
  contract_start_date: string | null;
  contract_property_size: string | null;
  contract_extra_rooms: number | null;
  contract_furniture_cost_cents: number | null;
  contract_floor_plan: boolean | null;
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
    .select(
      "contract_id, contract_plan_tier, contract_term, contract_launch_payment, contract_benchmarks, contract_design_package, contract_owner_payment, contract_start_date, contract_property_size, contract_extra_rooms, contract_furniture_cost_cents, contract_floor_plan",
    )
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
    owner_payment: lead.contract_owner_payment,
    property_size: lead.contract_property_size,
    extra_rooms: lead.contract_extra_rooms,
    furniture_cost_cents: lead.contract_furniture_cost_cents,
    floor_plan: lead.contract_floor_plan,
  });
  if (!terms) return { applied: false, reason: "The signed contract has no plan billing can use.", property: p };

  const signedOn = contract?.signed_on || (contract?.signed_at ? String(contract.signed_at).slice(0, 10) : null);
  const start = lead.contract_start_date || signedOn || new Date().toISOString().slice(0, 10);
  const input: SaveBillingInput = {
    property_id: propertyId,
    term: { plan: terms.plan, rate_bps: terms.rate_bps, above_bps: terms.above_bps, effective_from: start },
    commission_base_mode: terms.commission_base_mode,
    cleaning_fee_keeper: terms.cleaner ?? p.cleaning_fee_keeper,
    cleaning_paid_by: terms.cleaner ?? p.cleaning_paid_by ?? "mrg",
    cleaning_rate_cents: p.cleaning_rate_cents ?? 0,
    hst_mode: terms.hst_mode,
    hst_bps: terms.hst_bps,
    cohost_payout_bps: terms.cohost_payout_bps,
    payment_method: terms.payment_method,
    agreement_start: start,
    agreement_term_months: terms.term_months,
    launch_package_cents: terms.launch_package_cents ?? p.launch_package_cents ?? null,
    launch_extra_rooms: terms.launch_package_cents != null ? terms.launch_extra_rooms : (p.launch_extra_rooms ?? 0),
    launch_payment: terms.launch_payment,
    launch_paid_on: null,
    benchmarks: terms.benchmarks ? benchmarkRowsForTerm(terms.benchmarks, start, terms.term_months) : [],
    ...(terms.ess ? { ess_tier: terms.ess.tier, ess_commitment: terms.ess.commitment, ess_pay_by: "pad" as const } : {}),
    ...(terms.fip
      ? {
          fip_on: true,
          fip_furniture_cost_cents: terms.fip.cost_cents,
          fip_design_package: terms.fip.design,
          fip_floor_plan: terms.fip.floor_plan,
          fip_start: start,
        }
      : {}),
    contract_source: { id: String(contract?.id || lead.contract_id || "crm"), label: CONTRACT_LABEL[terms.kind], signed_on: signedOn },
  };
  const property = await savePropertyBilling(input);
  return { applied: true, reason: `Filled from the ${CONTRACT_LABEL[terms.kind]}${signedOn ? ` signed ${signedOn}` : ""}.`, property };
}
