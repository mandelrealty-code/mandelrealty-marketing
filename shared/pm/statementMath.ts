import { opsActive } from "../copilot/parity/opsState.js";
import { getSupabaseAdmin } from "../supabase.js";
import {
  breakdownFromFinancials,
  isExcludedReservationStatus,
  normalizeCommissionBaseMode,
  type CommissionBaseMode,
} from "./financialBreakdown.js";
import { getPmPropertyDetail, listPmProperties } from "./propertyStore.js";
import {
  listReservationsForPropertyMonth,
  monthBounds,
  SYNC_STALE_MS,
  type PmReservationRow,
} from "./reservationStore.js";
import type { PmCommissionTerm } from "./types.js";
import { essentialsFeeCents } from "./billingRules.js";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

export type ManualExpense = {
  id: string;
  property_id: string;
  expense_date: string;
  category: string;
  label: string;
  amount_cents: number;
  note: string;
  created_at: string;
  receipt_filename?: string;
  receipt_mime?: string;
  receipt_storage_path?: string;
};

export type StayStatementLine = {
  kind: "stay";
  label: string;
  check_in: string | null;
  check_out: string | null;
  nights: number;
  platform: string;
  platform_id: string;
  hospitable_reservation_id?: string;
  status: string;
  /** Airbnb accommodation fare (after discounts). */
  accommodation_cents: number;
  host_fees_cents: number;
  /** Airbnb “You earned” for this reservation. */
  airbnb_payout_cents: number;
  base_cents: number;
  mrg_cents: number;
  hst_cents: number;
  cleaning_cents: number;
  /** MRG keeps the guest cleaning fee and pays the cleaner, but this guest wasn't charged one. */
  cleaning_missed?: boolean;
  /** Net to host for this stay before monthly expenses */
  net_cents: number;
  meta: string;
};

export type StatementLine =
  | StayStatementLine
  | { kind: "expense"; label: string; amount_cents: number; meta?: string }
  | { kind: "commission"; label: string; amount_cents: number; meta?: string };

export type MonthStatement = {
  year_month: string;
  property_id: string;
  currency: string;
  reservation_count: number;
  nights_total: number;
  commission_base_cents: number;
  commission_base_mode: CommissionBaseMode;
  /** Sum of nightly/accommodation (reference; invoice HST is on MRG fee). */
  nightly_total_cents: number;
  gross_cents: number;
  host_payout_cents: number;
  /** Sum of Airbnb host payouts (host.revenue) for included stays. */
  airbnb_payout_cents: number;
  /** Sum of Airbnb accommodation fares for included stays. */
  airbnb_accommodation_cents: number;
  /** Sum of Airbnb host service fees for included stays. */
  airbnb_host_fees_cents: number;
  expense_cents: number;
  expense_count: number;
  mrg_commission_cents: number;
  hst_cents: number;
  hst_mode: "cohost" | "invoice";
  cleaning_fee_cents: number;
  cleaning_fee_keeper: "mrg" | "host";
  mrg_cleaning_cents: number;
  cleaning_turnovers: number;
  /** Net from stays + expenses (cohost HST already deducted if mode=cohost). */
  net_to_host_cents: number;
  /** When invoice mode: net after subtracting QB HST. Same as net_to_host when cohost. */
  net_after_hst_invoice_cents: number;
  /** MRG management + cohost HST (invoice HST excluded — billed separately). */
  mrg_take_cents: number;
  rate_bps_used: number | null;
  hst_bps_used: number;
  /** Billing plan in effect at month end (standard, full_service, aligned_growth, confidence_partner, custom). */
  plan: string;
  /** Growth plans: the above-benchmark rate in effect at month end. */
  above_bps_used: number | null;
  /** Growth plans: this month's benchmark after the blocked-nights proration; null = not set. */
  benchmark_cents: number | null;
  benchmark_blocked_nights: number;
  /** Growth plans: fee base above the benchmark. */
  growth_excess_cents: number;
  /**
   * Growth plans: the extra fee on revenue above the benchmark, (above − lower rate) × excess.
   * The lower rate is already in each stay's fee, so total fee = lower × all + above × excess.
   * Included in mrg_commission_cents.
   */
  growth_fee_cents: number;
  /** MRG pays the cleaner and the host keeps the guest cleaning fee: rate × turnovers, billed to the host. */
  cleaning_bill_cents: number;
  /** Who pays the cleaner and who keeps the guest cleaning fee: mrg (MRG keeps fee, pays cleaner), host (host keeps fee, MRG cleans and bills), owner (owner handles cleaning). */
  cleaning_mode: "mrg" | "host" | "owner";
  cleaning_rate_cents: number;
  /** HST is added to cleaning billed to the owner (false = flat fee, no HST). */
  cleaning_hst: boolean;
  /** MRG keeps the fee: stays where the guest wasn't charged a cleaning fee (MRG paid the cleaner). */
  cleaning_missed_count: number;
  cleaning_missed_cents: number;
  /** Billing card switch: add the missed cleans to this month's owner statement. */
  bill_missed_cleaning: boolean;
  /** Missed cleans billed to the owner this month (switch on, MRG cleaning only). Taken off net_to_host. */
  cleaning_missed_billed_cents: number;
  /** HST billed on the month-end invoice beyond hst_cents: growth fee (co-host HST mode) + billed cleaning. Taken off net. */
  billed_hst_cents: number;
  /** auto_deduction: Airbnb pays MRG its co-host share; invoice: owner gets the full payout and MRG invoices. */
  payment_method: "auto_deduction" | "invoice";
  /** Reservation codes ticked as matching Airbnb on the Billing card. */
  checked_codes: string[];
  last_synced_at: string | null;
  reservations: PmReservationRow[];
  expenses: ManualExpense[];
  stays: StayStatementLine[];
  lines: StatementLine[];
};

export function termOnDate(terms: PmCommissionTerm[], onDate: string): PmCommissionTerm | null {
  const open = terms.filter((t) => {
    if (t.effective_from > onDate) return false;
    if (t.effective_to && t.effective_to < onDate) return false;
    return true;
  });
  open.sort((a, b) => b.effective_from.localeCompare(a.effective_from));
  return open[0] ?? null;
}

export function rateOnDate(terms: PmCommissionTerm[], onDate: string): number | null {
  return termOnDate(terms, onDate)?.rate_bps ?? null;
}

export function isGrowthTerm(t: PmCommissionTerm | null | undefined): boolean {
  return (t?.plan === "aligned_growth" || t?.plan === "confidence_partner") && t.above_bps != null;
}

/** Benchmark prorated down for owner-blocked nights: amount × (days − blocked) / days. */
export function proratedBenchmarkCents(amountCents: number, daysInMonth: number, blockedNights: number): number {
  const blocked = Math.min(Math.max(0, blockedNights || 0), daysInMonth);
  return Math.round((amountCents * (daysInMonth - blocked)) / daysInMonth);
}

/**
 * Growth fee on top of the lower rate already charged per stay:
 * total fee = lower × min(REV, B) + above × max(0, REV − B) = lower × REV + (above − lower) × max(0, REV − B).
 */
export function growthTopUpCents(revCents: number, benchmarkCents: number | null, lowerBps: number, aboveBps: number): { excess: number; fee: number } {
  if (benchmarkCents == null) return { excess: 0, fee: 0 };
  const excess = Math.max(0, revCents - benchmarkCents);
  return { excess, fee: Math.round((excess * Math.max(0, aboveBps - lowerBps)) / 10000) };
}

async function benchmarkFor(propertyId: string, yearMonth: string): Promise<{ amount_cents: number | null; blocked_nights: number } | null> {
  const [y, m] = yearMonth.split("-").map(Number);
  const { data, error } = await db()
    .from("pm_property_benchmarks")
    .select("amount_cents, blocked_nights")
    .eq("property_id", propertyId)
    .eq("year", y)
    .eq("month", m)
    .maybeSingle();
  if (error) throw error;
  return (data as { amount_cents: number | null; blocked_nights: number } | null) ?? null;
}

function moneyLabel(cents: number): string {
  return `$${(cents / 100).toFixed(2)}`;
}

function shortStayRange(checkIn: string | null, checkOut: string | null): string {
  const fmt = (iso: string | null) => {
    if (!iso) return "?";
    const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
    if (Number.isNaN(d.getTime())) return iso.slice(5);
    return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };
  return `${fmt(checkIn)} – ${fmt(checkOut)}`;
}

export type StayTermSplit = {
  base: number;
  nightly: number;
  mrg: number;
  hst: number;
  cleaning: number;
  net: number;
  airbnbPayout: number;
  guestPaid: number;
  hostFees: number;
  /** Commission plus cohost HST. Invoice HST is billed separately and is not included. */
  mrgTake: number;
  currency: string;
};

/** One stay split with the same rounding the month statement uses. */
export function splitStayForTerms(
  financials: Record<string, unknown>,
  stay: { host_payout_cents: number; gross_cents: number; currency: string },
  terms: {
    commission_base_mode: CommissionBaseMode;
    rate_bps: number;
    hst_mode: "cohost" | "invoice";
    hst_bps: number;
    cleaning_fee_keeper: "mrg" | "host";
  },
): StayTermSplit {
  const baseMode = normalizeCommissionBaseMode(terms.commission_base_mode);
  const bd = breakdownFromFinancials(financials, {
    host_payout_cents: Number(stay.host_payout_cents) || 0,
    gross_cents: Number(stay.gross_cents) || 0,
    currency: stay.currency,
    commission_base_mode: baseMode,
  });
  const rate = terms.rate_bps;
  const hstBps = Number.isFinite(terms.hst_bps) ? terms.hst_bps : 300;
  const hstMode = terms.hst_mode === "invoice" ? "invoice" : "cohost";
  const keeper = terms.cleaning_fee_keeper === "host" ? "host" : "mrg";
  const base = bd.commission_base_cents;
  const nightly = bd.accommodation_cents || base;
  const mrg = Math.round((base * rate) / 10000);
  const hst =
    hstMode === "invoice"
      ? Math.round((mrg * hstBps) / 10000)
      : Math.round((base * hstBps) / 10000);
  const cleaning = bd.cleaning_fee_cents;
  const hostCleaning = keeper === "host" ? cleaning : 0;
  const cohostHst = hstMode === "cohost" ? hst : 0;
  const net = base - mrg - cohostHst + hostCleaning;
  const airbnbPayout = bd.host_revenue_cents || Number(stay.host_payout_cents) || 0;
  return {
    base,
    nightly,
    mrg,
    hst,
    cleaning,
    net,
    airbnbPayout,
    guestPaid: bd.guest_total_cents || Number(stay.gross_cents) || base + cleaning,
    hostFees: bd.host_fees_cents,
    mrgTake: mrg + cohostHst,
    currency: bd.currency || stay.currency || "CAD",
  };
}

export async function listManualExpenses(
  propertyId: string,
  yearMonth: string,
): Promise<ManualExpense[]> {
  if (opsActive()) return [];
  const { start, end } = monthBounds(yearMonth);
  const { data, error } = await db()
    .from("pm_manual_expenses")
    .select("*")
    .eq("property_id", propertyId)
    .gte("expense_date", start)
    .lte("expense_date", end)
    .order("expense_date", { ascending: true });
  if (error) throw error;
  return (data ?? []) as ManualExpense[];
}

export async function createManualExpense(input: {
  property_id: string;
  expense_date: string;
  category?: string;
  label: string;
  amount_cents: number;
  note?: string;
  receipt?: {
    filename: string;
    mime: string;
    buffer: Buffer;
  } | null;
}): Promise<ManualExpense> {
  const amount = Math.round(input.amount_cents);
  if (!Number.isFinite(amount) || amount < 0) {
    throw new Error("Amount must be a non-negative number.");
  }
  const label = input.label.trim();
  if (!label) throw new Error("Label is required.");
  const category = (input.category || "other").trim().toLowerCase();
  const allowed = new Set([
    "cleaning",
    "supplies",
    "maintenance",
    "utilities",
    "other",
  ]);
  if (!allowed.has(category)) {
    throw new Error("Invalid expense category.");
  }

  const { data, error } = await db()
    .from("pm_manual_expenses")
    .insert({
      property_id: input.property_id,
      expense_date: input.expense_date,
      category,
      label,
      amount_cents: amount,
      note: (input.note ?? "").trim(),
    })
    .select("*")
    .single();
  if (error) {
    if (/receipt_/i.test(error.message || "")) {
      throw new Error(
        "Expense receipt columns missing. Run supabase/pm_expense_receipts_v1.sql in Supabase, then retry.",
      );
    }
    throw error;
  }

  let expense = data as ManualExpense;
  const receipt = input.receipt;
  if (receipt && receipt.buffer.length) {
    if (receipt.buffer.length > 10_000_000) {
      await db().from("pm_manual_expenses").delete().eq("id", expense.id);
      throw new Error("Receipt too large (max 10MB).");
    }
    const safeName =
      receipt.filename.replace(/[^\w.-]+/g, "_") || "receipt.pdf";
    const storagePath = `expense-receipts/${expense.id}/${safeName}`;
    const { error: upErr } = await db()
      .storage.from("pm-contracts")
      .upload(storagePath, receipt.buffer, {
        contentType: receipt.mime || "application/pdf",
        upsert: true,
      });
    if (upErr) {
      await db().from("pm_manual_expenses").delete().eq("id", expense.id);
      throw new Error(`Receipt upload failed: ${upErr.message}`);
    }
    const { data: updated, error: updErr } = await db()
      .from("pm_manual_expenses")
      .update({
        receipt_filename: receipt.filename.trim() || safeName,
        receipt_mime: receipt.mime || "application/pdf",
        receipt_storage_path: storagePath,
      })
      .eq("id", expense.id)
      .select("*")
      .single();
    if (updErr) throw updErr;
    expense = updated as ManualExpense;
  }

  return expense;
}

export async function getExpenseReceiptUrl(id: string): Promise<string> {
  const { data, error } = await db()
    .from("pm_manual_expenses")
    .select("receipt_storage_path")
    .eq("id", id)
    .maybeSingle();
  if (error) throw error;
  const path = data?.receipt_storage_path;
  if (!path) throw new Error("No receipt attached.");
  const { data: signed, error: signErr } = await db()
    .storage.from("pm-contracts")
    .createSignedUrl(path, 60 * 30);
  if (signErr || !signed?.signedUrl) {
    throw new Error(signErr?.message || "Could not sign receipt URL.");
  }
  return signed.signedUrl;
}

export async function deleteManualExpense(id: string): Promise<void> {
  const { data } = await db()
    .from("pm_manual_expenses")
    .select("receipt_storage_path")
    .eq("id", id)
    .maybeSingle();
  const path = data?.receipt_storage_path;
  if (path) {
    await db().storage.from("pm-contracts").remove([path]).catch(() => undefined);
  }
  const { error } = await db().from("pm_manual_expenses").delete().eq("id", id);
  if (error) throw error;
}

export type BillingMonthCheck = { bill_missed_cleaning: boolean; checked_codes: string[] };

export async function getBillingMonthCheck(propertyId: string, yearMonth: string): Promise<BillingMonthCheck> {
  const none = { bill_missed_cleaning: false, checked_codes: [] as string[] };
  if (opsActive()) return none;
  const { data, error } = await db()
    .from("pm_billing_month_checks")
    .select("bill_missed_cleaning, checked_codes")
    .eq("property_id", propertyId)
    .eq("year_month", yearMonth)
    .maybeSingle();
  // Table missing (SQL not run yet) behaves like "nothing ticked".
  if (error || !data) return none;
  const row = data as { bill_missed_cleaning?: boolean; checked_codes?: string[] | null };
  return { bill_missed_cleaning: Boolean(row.bill_missed_cleaning), checked_codes: row.checked_codes ?? [] };
}

export async function setBillingMonthCheck(
  propertyId: string,
  yearMonth: string,
  patch: { bill_missed_cleaning?: boolean; checked_codes?: string[] },
  by: string,
): Promise<BillingMonthCheck> {
  const cur = await getBillingMonthCheck(propertyId, yearMonth);
  const next = {
    bill_missed_cleaning: patch.bill_missed_cleaning ?? cur.bill_missed_cleaning,
    checked_codes: (patch.checked_codes ?? cur.checked_codes).map((c) => String(c).slice(0, 80)).slice(0, 200),
  };
  const { error } = await db()
    .from("pm_billing_month_checks")
    .upsert(
      { property_id: propertyId, year_month: yearMonth, ...next, updated_at: new Date().toISOString(), updated_by: by || null },
      { onConflict: "property_id,year_month" },
    );
  if (error) throw error;
  return next;
}

/** Ontario HST on what MRG invoices (fees, cleaning). */
export const INVOICE_HST_BPS = 1300;

export async function buildMonthStatement(
  propertyId: string,
  yearMonth: string,
): Promise<MonthStatement> {
  const detail = await getPmPropertyDetail(propertyId);
  if (!detail) throw new Error("Property not found.");

  const keeper = detail.cleaning_fee_keeper === "host" ? "host" : "mrg";
  const hstMode = detail.hst_mode === "invoice" ? "invoice" : "cohost";
  const hstBps = Number.isFinite(detail.hst_bps) ? detail.hst_bps : 300;
  const baseMode = normalizeCommissionBaseMode(detail.commission_base_mode);

  const [reservations, expenses, check] = await Promise.all([
    listReservationsForPropertyMonth(propertyId, yearMonth),
    listManualExpenses(propertyId, yearMonth),
    getBillingMonthCheck(propertyId, yearMonth),
  ]);
  const cleaningMode: "mrg" | "host" | "owner" =
    detail.cleaning_paid_by === "host" ? "owner" : keeper === "host" ? "host" : "mrg";
  let missedCount = 0;

  const stays: StayStatementLine[] = [];
  const lines: StatementLine[] = [];
  let baseTotal = 0;
  let nightlyTotal = 0;
  let mrgTotal = 0;
  let hstTotal = 0;
  let cleaningTotal = 0;
  let cleaningTurnovers = 0;
  let nightsTotal = 0;
  let gross = 0;
  let airbnbPayoutTotal = 0;
  let airbnbAccomTotal = 0;
  let airbnbHostFeesTotal = 0;
  let lastRate: number | null = detail.current_term?.rate_bps ?? null;
  let lastSynced: string | null = null;

  for (const r of reservations) {
    if (isExcludedReservationStatus(r.status || "")) continue;

    const fin =
      r.financials_json && typeof r.financials_json === "object"
        ? (r.financials_json as Record<string, unknown>)
        : {};

    const on = r.check_out || r.check_in || `${yearMonth}-01`;
    const rate = rateOnDate(detail.terms, on) ?? lastRate ?? 0;
    lastRate = rate;

    const split = splitStayForTerms(
      fin,
      {
        host_payout_cents: Number(r.host_payout_cents) || 0,
        gross_cents: Number(r.gross_cents) || 0,
        currency: r.currency,
      },
      {
        commission_base_mode: baseMode,
        rate_bps: rate,
        hst_mode: hstMode,
        hst_bps: hstBps,
        cleaning_fee_keeper: keeper,
      },
    );
    const base = split.base;
    const nightly = split.nightly;
    const mrg = split.mrg;
    const hst = split.hst;
    const cleaning = split.cleaning;
    // Only stays where the guest paid a cleaning fee are billed as turnovers. A missing guest fee is MRG's cost, never the owner's.
    if (cleaning > 0) cleaningTurnovers += 1;
    const cleaningMissed = cleaningMode === "mrg" && cleaning <= 0;
    if (cleaningMissed) missedCount += 1;
    const net = split.net;
    const airbnbPayout = split.airbnbPayout;

    baseTotal += base;
    nightlyTotal += nightly;
    mrgTotal += mrg;
    hstTotal += hst;
    cleaningTotal += cleaning;
    nightsTotal += Number(r.nights) || 0;
    gross += split.guestPaid;
    airbnbPayoutTotal += airbnbPayout;
    airbnbAccomTotal += nightly;
    airbnbHostFeesTotal += split.hostFees;
    if (r.synced_at && (!lastSynced || r.synced_at > lastSynced)) {
      lastSynced = r.synced_at;
    }

    const code = r.platform_id || r.platform || "Stay";
    const label = `${shortStayRange(r.check_in, r.check_out)} · ${code}`;
    const baseHint =
      baseMode === "nightly"
        ? `Nightly ${moneyLabel(nightly)}`
        : `Base ${moneyLabel(base)} (nightly − fee)`;
    const meta = [
      `Airbnb ${moneyLabel(airbnbPayout)}`,
      `Accom ${moneyLabel(nightly)}`,
      `Fee −${moneyLabel(split.hostFees)}`,
      cleaning ? `Clean ${moneyLabel(cleaning)}` : null,
      baseHint,
      hstMode === "invoice"
        ? `MRG ${moneyLabel(mrg)} · HST inv ${moneyLabel(hst)} (${hstBps / 100}% of fee)`
        : `Take ${moneyLabel(mrg + hst)} (${rate / 100}%+${hstBps / 100}%)`,
    ]
      .filter(Boolean)
      .join(" · ");
    const stay: StayStatementLine = {
      kind: "stay",
      label,
      check_in: r.check_in,
      check_out: r.check_out,
      nights: Number(r.nights) || 0,
      platform: (r.platform || "").trim(),
      platform_id: r.platform_id || "",
      hospitable_reservation_id: r.hospitable_reservation_id || "",
      status: r.status || "",
      accommodation_cents: nightly,
      host_fees_cents: split.hostFees,
      airbnb_payout_cents: airbnbPayout,
      base_cents: base,
      mrg_cents: mrg,
      hst_cents: hst,
      cleaning_cents: cleaning,
      cleaning_missed: cleaningMissed,
      net_cents: net,
      meta,
    };
    stays.push(stay);
    lines.push(stay);
  }

  let expenseTotal = 0;
  for (const e of expenses) {
    expenseTotal += Number(e.amount_cents) || 0;
    lines.push({
      kind: "expense",
      label: e.label || e.category,
      amount_cents: -Number(e.amount_cents) || 0,
      meta: e.expense_date,
    });
  }

  // Growth plans: the term in effect at month end decides the plan, rates and benchmark.
  const { end: monthEnd } = monthBounds(yearMonth);
  const endTerm = termOnDate(detail.terms, monthEnd) ?? detail.current_term ?? null;
  const plan = endTerm?.plan || "standard";
  let benchmarkCents: number | null = null;
  let blockedNights = 0;
  let growthExcess = 0;
  let growthFee = 0;
  if (isGrowthTerm(endTerm)) {
    const days = Number(monthEnd.slice(8, 10));
    const bm = opsActive() ? null : await benchmarkFor(propertyId, yearMonth);
    blockedNights = bm?.blocked_nights ?? 0;
    benchmarkCents = bm?.amount_cents == null ? null : proratedBenchmarkCents(bm.amount_cents, days, blockedNights);
    const g = growthTopUpCents(baseTotal, benchmarkCents, endTerm!.rate_bps, endTerm!.above_bps!);
    growthExcess = g.excess;
    growthFee = g.fee;
    if (growthFee > 0) {
      mrgTotal += growthFee;
      // Invoice HST is on MRG's fees, so the growth fee carries it too. Cohost HST is on the booking base: unchanged.
      if (hstMode === "invoice") hstTotal += Math.round((growthFee * hstBps) / 10000);
      lines.push({
        kind: "commission",
        label: "Growth fee",
        amount_cents: -growthFee,
        meta: `${moneyLabel(growthExcess)} above the ${moneyLabel(benchmarkCents!)} benchmark × ${(endTerm!.above_bps! - endTerm!.rate_bps) / 100}% (${endTerm!.above_bps! / 100}% less the ${endTerm!.rate_bps / 100}% already charged)`,
      });
    }
  }

  // Managed Essentials: flat monthly fee billed in advance (12-month commitment saves 5%), HST on the fee.
  let essentialsFee = 0;
  if (plan === "managed_essentials") {
    const e = essentialsFeeCents(detail.ess_tier, detail.ess_commitment);
    essentialsFee = e.fee - e.discount;
    mrgTotal += essentialsFee;
    if (hstMode === "invoice") hstTotal += Math.round((essentialsFee * hstBps) / 10000);
    lines.push({
      kind: "commission",
      label: "Managed Essentials fee",
      amount_cents: -essentialsFee,
      meta: `${detail.ess_tier === "optimize" ? "Message & Optimize" : "Message & Book"} ${moneyLabel(e.fee)}${e.discount ? ` − ${moneyLabel(e.discount)} (12-month, 5% off)` : ""} · billed in advance`,
    });
  }

  // MRG pays the cleaner but the host keeps the guest cleaning fee: bill the host the rate per turnover.
  const cleaningRate = Number(detail.cleaning_rate_cents) || 0;
  const cleaningBill =
    detail.cleaning_paid_by !== "host" && keeper === "host" && cleaningRate > 0
      ? cleaningRate * cleaningTurnovers
      : 0;
  if (cleaningBill > 0) {
    lines.push({
      kind: "expense",
      label: "Cleaning billed",
      amount_cents: -cleaningBill,
      meta: `${cleaningTurnovers} turnover${cleaningTurnovers === 1 ? "" : "s"} × ${moneyLabel(cleaningRate)}`,
    });
  }
  // MRG keeps the guest cleaning fee, but some guests weren't charged one: MRG covers those cleans (never billed to the owner).
  const missedCents = cleaningRate * missedCount;
  // Partners chose (2026-12-08): when the Billing card switch is on, the missed cleans are billed to the owner
  // as their own line, and the net goes down by the same amount so the report and the invoice match.
  const missedBilled = check.bill_missed_cleaning && cleaningMode === "mrg" ? missedCents : 0;
  if (missedBilled > 0) {
    lines.push({
      kind: "expense",
      label: "Cleaning not charged to guest",
      amount_cents: -missedBilled,
      meta: `${missedCount} stay${missedCount === 1 ? "" : "s"} × ${moneyLabel(cleaningRate)}`,
    });
  }

  // HST on the month-end invoice (partners, 2026-12-08), rounded once per property the way QuickBooks does:
  // - invoice HST mode: 13% on all MRG fees + cleaning MRG bills (replaces the per-stay sum).
  // - co-host HST mode: Airbnb withholds HST on the base fee only, so the invoice adds 13% on the growth fee
  //   Essentials, and billed cleaning (per-turnover cleaning, missed cleans). Taken off the net so report = invoice.
  let billedHst = 0;
  const cleaningHst = detail.cleaning_hst !== false;
  const taxableCleaning = cleaningHst ? cleaningBill + missedBilled : 0;
  if (hstMode === "invoice") {
    hstTotal = Math.round(((mrgTotal + taxableCleaning) * hstBps) / 10000);
  } else {
    billedHst = Math.round(((growthFee + essentialsFee + taxableCleaning) * INVOICE_HST_BPS) / 10000);
  }
  const mrgCleaning = keeper === "mrg" ? cleaningTotal : 0;
  const hostCleaningTotal = keeper === "host" ? cleaningTotal : 0;
  const cohostHstTotal = hstMode === "cohost" ? hstTotal : 0;
  const mrgTake = mrgTotal + cohostHstTotal;
  const netToHost =
    baseTotal - mrgTotal - cohostHstTotal + hostCleaningTotal - expenseTotal - cleaningBill - missedBilled - billedHst;
  const netAfterInvoice =
    hstMode === "invoice" ? netToHost - hstTotal : netToHost;

  const currency =
    reservations.find((r) => !isExcludedReservationStatus(r.status || ""))
      ?.currency ||
    detail.currency ||
    "CAD";

  return {
    year_month: yearMonth,
    property_id: propertyId,
    currency,
    reservation_count: stays.length,
    nights_total: nightsTotal,
    commission_base_cents: baseTotal,
    commission_base_mode: baseMode,
    nightly_total_cents: nightlyTotal,
    gross_cents: gross,
    host_payout_cents: airbnbPayoutTotal || baseTotal + hostCleaningTotal,
    airbnb_payout_cents: airbnbPayoutTotal,
    airbnb_accommodation_cents: airbnbAccomTotal,
    airbnb_host_fees_cents: airbnbHostFeesTotal,
    expense_cents: expenseTotal,
    expense_count: expenses.length,
    mrg_commission_cents: mrgTotal,
    hst_cents: hstTotal,
    hst_mode: hstMode,
    cleaning_fee_cents: cleaningTotal,
    cleaning_fee_keeper: keeper,
    mrg_cleaning_cents: mrgCleaning,
    cleaning_turnovers: cleaningTurnovers,
    net_to_host_cents: netToHost,
    net_after_hst_invoice_cents: netAfterInvoice,
    mrg_take_cents: mrgTake,
    rate_bps_used: lastRate,
    hst_bps_used: hstBps,
    plan,
    above_bps_used: isGrowthTerm(endTerm) ? endTerm!.above_bps! : null,
    benchmark_cents: benchmarkCents,
    benchmark_blocked_nights: blockedNights,
    growth_excess_cents: growthExcess,
    growth_fee_cents: growthFee,
    cleaning_bill_cents: cleaningBill,
    cleaning_mode: cleaningMode,
    cleaning_rate_cents: cleaningRate,
    cleaning_hst: cleaningHst,
    cleaning_missed_count: missedCount,
    cleaning_missed_cents: missedCents,
    bill_missed_cleaning: check.bill_missed_cleaning,
    cleaning_missed_billed_cents: missedBilled,
    billed_hst_cents: billedHst,
    payment_method: detail.payment_method === "invoice" ? "invoice" : "auto_deduction",
    checked_codes: check.checked_codes,
    last_synced_at: lastSynced,
    reservations,
    expenses,
    stays,
    lines,
  };
}

export type PortfolioSyncStatus = "fresh" | "stale" | "empty" | "unlinked";

export type PortfolioUnitRow = {
  property_id: string;
  property_name: string;
  client_id: string;
  client_name: string;
  linked: boolean;
  active: boolean;
  /** Billing plan key in effect (standard, full_service, ...); null when not linked. */
  plan: string | null;
  /** Current management commission (bps). */
  rate_bps: number | null;
  commission_base_mode: "nightly" | "nightly_minus_host_fee";
  cleaning_fee_keeper: "mrg" | "host";
  hst_mode: "cohost" | "invoice";
  hst_bps: number;
  sync_status: PortfolioSyncStatus;
  sync_reason: string | null;
  last_synced_at: string | null;
  reservation_count: number;
  /** null when unlinked (excluded from totals). */
  net_to_host_cents: number | null;
  /** Management fee only (excludes cohost HST). */
  mrg_commission_cents: number | null;
  /** Management + cohost HST (what MRG takes from the booking). */
  mrg_take_cents: number | null;
  /** Nightly accommodation total for the month (reference). */
  nightly_total_cents: number | null;
  /** Invoice-mode HST only (HST on MRG fee); null when cohost or unlinked. */
  hst_invoice_cents: number | null;
  /** Cohost HST withheld in payout; null when invoice or unlinked. */
  hst_cohost_cents: number | null;
  expense_cents: number | null;
  currency: string;
};

export type MonthPortfolio = {
  year_month: string;
  currency: string;
  unit_count: number;
  linked_count: number;
  unlinked_count: number;
  net_to_host_cents: number;
  mrg_commission_cents: number;
  /** Management + cohost HST across linked units. */
  mrg_take_cents: number;
  hst_invoice_cents: number;
  /** Cohost HST withheld across linked units (not profit). */
  hst_cohost_cents: number;
  expense_cents: number;
  reservation_count: number;
  fleet_last_synced_at: string | null;
  units: PortfolioUnitRow[];
};

function syncStatusFor(input: {
  linked: boolean;
  lastSyncedAt: string | null;
  zeroFinancials: boolean;
}): { status: PortfolioSyncStatus; reason: string | null } {
  if (!input.linked) return { status: "unlinked", reason: null };
  if (input.zeroFinancials) {
    return { status: "empty", reason: "zero_financials" };
  }
  if (!input.lastSyncedAt) {
    return { status: "stale", reason: "never_synced" };
  }
  const t = new Date(input.lastSyncedAt).getTime();
  if (!Number.isFinite(t) || Date.now() - t > SYNC_STALE_MS) {
    return { status: "stale", reason: "stale" };
  }
  return { status: "fresh", reason: null };
}

/** Portfolio rollup for Month close — one statement per active property. */
export async function buildMonthPortfolio(
  yearMonth: string,
  opts?: { clientId?: string },
): Promise<MonthPortfolio> {
  const props = await listPmProperties(opts?.clientId);
  const active = props.filter((p) => p.active !== false);

  const units: PortfolioUnitRow[] = [];
  let netTotal = 0;
  let mrgTotal = 0;
  let mrgTakeTotal = 0;
  let hstInvoiceTotal = 0;
  let hstCohostTotal = 0;
  let expenseTotal = 0;
  let reservationTotal = 0;
  let linkedCount = 0;
  let fleetLast: string | null = null;
  let currency = "CAD";

  for (const p of active) {
    const linked = Boolean(p.hospitable_property_id);
    if (linked) linkedCount += 1;

    if (!linked) {
      units.push({
        property_id: p.id,
        property_name: p.name,
        client_id: p.client_id,
        client_name: p.client_name,
        linked: false,
        active: true,
        plan: null,
        rate_bps: p.current_rate_bps ?? null,
        commission_base_mode: normalizeCommissionBaseMode(p.commission_base_mode),
        cleaning_fee_keeper: p.cleaning_fee_keeper === "host" ? "host" : "mrg",
        hst_mode: p.hst_mode === "invoice" ? "invoice" : "cohost",
        hst_bps: Number.isFinite(p.hst_bps) ? p.hst_bps : 300,
        sync_status: "unlinked",
        sync_reason: null,
        last_synced_at: null,
        reservation_count: 0,
        net_to_host_cents: null,
        mrg_commission_cents: null,
        mrg_take_cents: null,
        nightly_total_cents: null,
        hst_invoice_cents: null,
        hst_cohost_cents: null,
        expense_cents: null,
        currency: p.currency || "CAD",
      });
      continue;
    }

    const statement = await buildMonthStatement(p.id, yearMonth);
    currency = statement.currency || currency;
    const lastSynced = statement.last_synced_at;
    if (lastSynced && (!fleetLast || lastSynced > fleetLast)) {
      fleetLast = lastSynced;
    }

    const invoiceHst =
      statement.hst_mode === "invoice" ? statement.hst_cents : null;
    const zeroFinancials =
      statement.reservation_count > 0 &&
      statement.commission_base_cents === 0 &&
      (statement.gross_cents === 0 || !statement.gross_cents);
    const sync = syncStatusFor({
      linked: true,
      lastSyncedAt: lastSynced,
      zeroFinancials,
    });

    netTotal += statement.net_to_host_cents;
    mrgTotal += statement.mrg_commission_cents;
    mrgTakeTotal += statement.mrg_take_cents;
    if (invoiceHst != null) hstInvoiceTotal += invoiceHst;
    const cohostHst =
      statement.hst_mode === "cohost" ? statement.hst_cents : null;
    if (cohostHst != null) hstCohostTotal += cohostHst;
    expenseTotal += statement.expense_cents;
    reservationTotal += statement.reservation_count;

    units.push({
      property_id: p.id,
      property_name: p.name,
      client_id: p.client_id,
      client_name: p.client_name,
      linked: true,
      active: true,
      plan: statement.plan,
      rate_bps: statement.rate_bps_used,
      commission_base_mode: statement.commission_base_mode,
      cleaning_fee_keeper: statement.cleaning_fee_keeper,
      hst_mode: statement.hst_mode,
      hst_bps: statement.hst_bps_used,
      sync_status: sync.status,
      sync_reason: sync.reason,
      last_synced_at: lastSynced,
      reservation_count: statement.reservation_count,
      net_to_host_cents: statement.net_to_host_cents,
      mrg_commission_cents: statement.mrg_commission_cents,
      mrg_take_cents: statement.mrg_take_cents,
      nightly_total_cents: statement.nightly_total_cents ?? null,
      hst_invoice_cents: invoiceHst,
      hst_cohost_cents: cohostHst,
      expense_cents: statement.expense_cents,
      currency: statement.currency,
    });
  }

  units.sort((a, b) => {
    const c = a.client_name.localeCompare(b.client_name);
    if (c !== 0) return c;
    return a.property_name.localeCompare(b.property_name);
  });

  return {
    year_month: yearMonth,
    currency,
    unit_count: units.length,
    linked_count: linkedCount,
    unlinked_count: units.length - linkedCount,
    net_to_host_cents: netTotal,
    mrg_commission_cents: mrgTotal,
    mrg_take_cents: mrgTakeTotal,
    hst_invoice_cents: hstInvoiceTotal,
    hst_cohost_cents: hstCohostTotal,
    expense_cents: expenseTotal,
    reservation_count: reservationTotal,
    fleet_last_synced_at: fleetLast,
    units,
  };
}
