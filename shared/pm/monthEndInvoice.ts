/**
 * Month-end invoice for one client: pure math from the owner statement (no DB, no QuickBooks calls).
 * Rules decided by the partners on 2026-12-08:
 * - Auto-deduction: invoice only what Airbnb didn't withhold (growth fee, Essentials, billed cleaning, expenses,
 *   plus HST that wasn't withheld). Nothing owed → report-only email from MRG.
 * - Invoice clients: every MRG fee + HST + billed cleaning + expenses.
 * - Expenses at the receipt amount, no HST. Fees and cleaning carry 13% HST.
 * The invoice must equal what the report says the owner owes; checkInvoice() proves it.
 */
import type { OwnerStatement, OwnerStatementUnit } from "./ownerStatement.js";

export type InvoiceLineKey =
  | "management"
  | "base"
  | "growth"
  | "essentials"
  | "cleaning"
  | "expenses"
  | "withheld";

export type InvoiceLine = {
  key: InvoiceLineKey;
  description: string;
  amount_cents: number;
  taxable: boolean;
  property_name: string;
};

export type MonthEndInvoice = {
  kind: "invoice" | "report_only";
  lines: InvoiceLine[];
  taxable_cents: number;
  /** HST the way QuickBooks computes it: 13% of the taxable lines, rounded once. */
  hst_cents: number;
  subtotal_cents: number;
  total_cents: number;
  /** What the report says the owner owes MRG this month. Must equal total_cents. */
  expected_cents: number;
  problems: string[];
};

const HST_BPS = 1300;
const isGrowth = (plan: string) => plan === "aligned_growth" || plan === "confidence_partner";
const isEssentials = (plan: string) => plan === "managed_essentials";

function money(c: number): string {
  const n = Math.round(c);
  return `${n < 0 ? "−" : ""}$${(Math.abs(n) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
function shortDate(iso: string): string {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** What this unit owes MRG on the invoice, from the statement alone. */
function unitOwed(u: OwnerStatementUnit): number {
  const s = u.statement;
  const growth = isEssentials(s.plan) ? 0 : s.growth_fee_cents || 0;
  const cleaning = (s.cleaning_bill_cents || 0) + (s.cleaning_missed_billed_cents || 0);
  const invoiceHst = s.hst_mode === "invoice" ? s.hst_cents : 0;
  const billedHst = s.billed_hst_cents || 0;
  if (s.payment_method === "invoice") {
    return s.mrg_commission_cents + cleaning + s.expense_cents + invoiceHst + billedHst;
  }
  const essentials = isEssentials(s.plan) ? s.mrg_commission_cents : 0;
  return growth + essentials + cleaning + s.expense_cents + invoiceHst + billedHst;
}

/** Only what the invoice needs, so Month end can build it without the full owner report. */
export type InvoiceSource = Pick<OwnerStatement, "units" | "month_title">;

export function buildMonthEndInvoice(st: InvoiceSource): MonthEndInvoice {
  const problems: string[] = [];
  const lines: InvoiceLine[] = [];
  const multi = st.units.length > 1;
  const tag = (u: OwnerStatementUnit, text: string) => (multi ? `${text} · ${u.property_name}` : text);
  const month = st.month_title;

  for (const u of st.units) {
    const s = u.statement;
    const essentials = isEssentials(s.plan) ? s.mrg_commission_cents : 0;
    const growth = isEssentials(s.plan) ? 0 : s.growth_fee_cents || 0;
    const management = s.mrg_commission_cents - essentials - growth;
    const auto = s.payment_method !== "invoice";
    const rate = s.rate_bps_used != null ? `${Number((s.rate_bps_used / 100).toFixed(2))}%` : "";

    if (!auto && s.hst_mode === "cohost") {
      problems.push(`${u.property_name}: paid by invoice but HST is set to co-host. Set HST to “invoice” on the property’s Billing card.`);
    }

    // Management / base fee: on the invoice for invoice clients. For auto-deduction it's only shown when HST is
    // billed on the invoice (Airbnb withheld the fee but not its HST): fee line + equal "Paid through Airbnb" credit.
    const showMgmt = management > 0 && (!auto || s.hst_mode === "invoice");
    if (showMgmt) {
      lines.push({
        key: isGrowth(s.plan) ? "base" : "management",
        description: tag(u, `${isGrowth(s.plan) ? "Base fee" : "Management fee"} · ${month}${rate ? ` · ${rate} of ${money(s.commission_base_cents)}` : ""}`),
        amount_cents: management,
        taxable: true,
        property_name: u.property_name,
      });
      if (auto) {
        lines.push({
          key: "withheld",
          description: tag(u, `Paid through your Airbnb co-host payout · ${month}`),
          amount_cents: -management,
          taxable: false,
          property_name: u.property_name,
        });
      }
    }
    if (growth > 0) {
      lines.push({
        key: "growth",
        description: tag(u, `Growth fee · ${month} · on ${money(s.growth_excess_cents)} above your ${money(s.benchmark_cents ?? 0)} benchmark`),
        amount_cents: growth,
        taxable: true,
        property_name: u.property_name,
      });
    }
    if (essentials > 0) {
      lines.push({ key: "essentials", description: tag(u, `Managed Essentials · ${month}`), amount_cents: essentials, taxable: true, property_name: u.property_name });
    }
    if ((s.cleaning_bill_cents || 0) > 0) {
      lines.push({
        key: "cleaning",
        description: tag(u, `Cleaning · ${s.cleaning_turnovers} turnover${s.cleaning_turnovers === 1 ? "" : "s"} × ${money(s.cleaning_rate_cents)}`),
        amount_cents: s.cleaning_bill_cents,
        taxable: s.cleaning_hst !== false,
        property_name: u.property_name,
      });
    }
    if ((s.cleaning_missed_billed_cents || 0) > 0) {
      lines.push({
        key: "cleaning",
        description: tag(u, `Cleaning not charged to guest · ${s.cleaning_missed_count} stay${s.cleaning_missed_count === 1 ? "" : "s"}`),
        amount_cents: s.cleaning_missed_billed_cents,
        taxable: s.cleaning_hst !== false,
        property_name: u.property_name,
      });
    }
    for (const e of s.expenses ?? []) {
      const amt = Number(e.amount_cents) || 0;
      if (!amt) continue;
      lines.push({
        key: "expenses",
        description: tag(u, `${e.label || e.category || "Expense"} · ${shortDate(e.expense_date)}`),
        amount_cents: amt,
        taxable: false,
        property_name: u.property_name,
      });
    }
  }

  const taxable = lines.filter((l) => l.taxable).reduce((n, l) => n + l.amount_cents, 0);
  const subtotal = lines.reduce((n, l) => n + l.amount_cents, 0);
  const hst = Math.round((taxable * HST_BPS) / 10000);
  const total = subtotal + hst;
  const expected = st.units.reduce((n, u) => n + unitOwed(u), 0);

  if (total !== expected) {
    problems.push(
      `Invoice adds up to ${money(total)} but the report says ${money(expected)} is owed${
        Math.abs(total - expected) <= 2 * st.units.length ? " (HST rounding across properties)" : ""
      }.`,
    );
  }
  if (total < 0) problems.push(`Invoice total is negative (${money(total)}).`);

  return {
    kind: total > 0 ? "invoice" : "report_only",
    lines,
    taxable_cents: taxable,
    hst_cents: hst,
    subtotal_cents: subtotal,
    total_cents: total,
    expected_cents: expected,
    problems,
  };
}
