/**
 * Month end: one row per client for a month: what goes out (invoice + report, or report only), whether it's
 * ready, and what needs a look. Read-only. Sending happens elsewhere, only after a partner confirms.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { listPmClients } from "./clientStore.js";
import { listPmProperties } from "./propertyStore.js";
import { buildMonthStatement } from "./statementMath.js";
import type { OwnerStatementUnit } from "./ownerStatement.js";
import { buildMonthEndInvoice, type InvoiceLine } from "./monthEndInvoice.js";
import { reportTieOut } from "./monthlyReportHtml.js";
import { readConnection, qboQuery, type InvoiceLineKey as QboLineKey } from "../qbo/client.js";
import { clientLinks } from "../qbo/customers.js";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

export type MonthEndSend = {
  status: "draft" | "approved" | "sending" | "sent" | "failed";
  kind: "invoice" | "report_only" | null;
  email_to: string | null;
  email_subject: string | null;
  email_message: string | null;
  approved_by: string | null;
  approved_at: string | null;
  sent_by: string | null;
  sent_at: string | null;
  qbo_invoice_id: string | null;
  qbo_doc_number: string | null;
  invoice_total_cents: number | null;
  error: string | null;
};

export type PayState = "paid" | "unpaid" | "overdue" | "partial" | "unknown";
/** Read from QuickBooks every time the page loads (nothing is stored). "unknown" if QuickBooks can't be reached. */
export type MonthEndPay = { state: PayState; balance_cents: number; due_date: string | null; days_overdue: number };

export type MonthEndStatus = "not_prepared" | "ready" | "look" | "sending" | "sent" | "failed";

export type MonthEndRow = {
  client_id: string;
  name: string;
  email: string;
  properties: string[];
  plans: string[];
  payment: "invoice" | "auto_deduction" | "mixed";
  kind: "invoice" | "report_only";
  total_cents: number;
  lines: InvoiceLine[];
  hst_cents: number;
  net_cents: number;
  qbo: { needed: boolean; linked: boolean; customer_id: string | null; customer_name: string | null };
  /** Block sending until fixed. */
  problems: string[];
  /** Fine once a partner has looked and pressed Approve. */
  checks: string[];
  status: MonthEndStatus;
  send: MonthEndSend | null;
  /** Only for sent invoices. */
  pay: MonthEndPay | null;
};

export type MonthEnd = {
  year_month: string;
  month_open: boolean;
  qbo_connected: boolean;
  rows: MonthEndRow[];
};

function torontoYearMonth(d = new Date()): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto", year: "numeric", month: "2-digit" }).formatToParts(d);
  return `${p.find((x) => x.type === "year")!.value}-${p.find((x) => x.type === "month")!.value}`;
}
function monthTitle(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

const PLAN: Record<string, string> = {
  standard: "Standard",
  full_service: "Full Service",
  aligned_growth: "Aligned Growth",
  confidence_partner: "Confidence Partner",
  managed_essentials: "Managed Essentials",
  custom: "Custom",
};

/** Small pool so a big month doesn't open dozens of DB connections at once. */
async function pool<T, R>(items: T[], size: number, fn: (t: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const k = i++;
        out[k] = await fn(items[k]!);
      }
    }),
  );
  return out;
}

export async function loadSends(yearMonth: string, clientId?: string): Promise<Map<string, MonthEndSend>> {
  let q = db().from("pm_month_end_sends").select("*").eq("year_month", yearMonth);
  if (clientId) q = q.eq("client_id", clientId);
  const { data, error } = await q;
  if (error) throw error;
  return new Map(((data ?? []) as Array<MonthEndSend & { client_id: string }>).map((r) => [r.client_id, r]));
}

export async function buildMonthEnd(yearMonth: string): Promise<MonthEnd> {
  if (!/^\d{4}-\d{2}$/.test(yearMonth)) throw new Error("month must be YYYY-MM.");
  const [clients, props, conn, sends] = await Promise.all([
    listPmClients(),
    listPmProperties(),
    readConnection().catch(() => null),
    loadSends(yearMonth),
  ]);
  const links = await clientLinks(clients.map((c) => c.id));
  const defaults = (conn?.defaults ?? {}) as { items?: Partial<Record<QboLineKey, string>>; tax_code?: string; tax_code_exempt?: string };
  const monthOpen = yearMonth >= torontoYearMonth();
  const title = monthTitle(yearMonth);

  const active = props.filter((p) => p.active !== false);
  const linked = active.filter((p) => p.hospitable_property_id);
  const built = await pool(linked, 6, async (p) => {
    try {
      const full = await buildMonthStatement(p.id, yearMonth);
      const { reservations: _r, lines: _l, ...statement } = full;
      const unit: OwnerStatementUnit = {
        property_id: p.id,
        property_name: p.name,
        address: (p.address || "").trim(),
        deal_label: "",
        cover_image_url: null,
        statement,
      };
      return { client_id: p.client_id, unit, error: null as string | null };
    } catch (e) {
      return { client_id: p.client_id, unit: null, error: `${p.name}: ${e instanceof Error ? e.message : "couldn’t build the statement"}` };
    }
  });

  const rows: MonthEndRow[] = [];
  for (const c of clients) {
    const mine = active.filter((p) => p.client_id === c.id);
    if (!mine.length) continue;
    const units = built.filter((b) => b.client_id === c.id && b.unit).map((b) => b.unit!) as OwnerStatementUnit[];
    const problems: string[] = built.filter((b) => b.client_id === c.id && b.error).map((b) => b.error!);
    const checks: string[] = [];

    for (const p of mine) if (!p.hospitable_property_id) problems.push(`${p.name} isn’t linked to Hospitable, so it would be missing from the report.`);

    const net = units.reduce((n, u) => n + u.statement.net_after_hst_invoice_cents, 0);
    const tie = reportTieOut({ units, net_after_hst_invoice_cents: net });
    if (units.length) problems.push(...tie.problems);
    checks.push(...tie.warnings);
    const inv = buildMonthEndInvoice({ units, month_title: title });
    problems.push(...inv.problems);

    const email = (c.email || "").trim();
    if (!email) problems.push("No email on this client.");

    const link = links.get(c.id) ?? { linked: false, customer_id: null, customer_name: null };
    const needsQbo = inv.kind === "invoice";
    if (needsQbo) {
      if (!conn) problems.push("QuickBooks isn’t connected.");
      else if (!link.linked) problems.push("No QuickBooks customer linked to this client.");
      const keys = new Set(inv.lines.map((l) => l.key));
      for (const k of keys) {
        if (conn && !defaults.items?.[k as QboLineKey]) problems.push(`Pick the QuickBooks product for “${k}” in Settings → Connectors.`);
      }
      if (conn && inv.taxable_cents && !defaults.tax_code) problems.push("Pick the HST tax code in Settings → Connectors.");
      if (conn && inv.lines.some((l) => !l.taxable) && !defaults.tax_code_exempt) problems.push("Pick the no-tax code in Settings → Connectors.");
    }

    // Soft checks: a partner looks, then presses Approve.
    for (const u of units) {
      const s = u.statement;
      const ticked = new Set(s.checked_codes ?? []);
      const unticked = (s.stays ?? []).filter((x) => x.platform_id && !ticked.has(x.platform_id)).length;
      if (unticked) checks.push(`${u.property_name}: ${unticked} stay${unticked === 1 ? "" : "s"} not ticked against Airbnb.`);
      if (s.cleaning_missed_count) {
        checks.push(`${u.property_name}: ${s.cleaning_missed_count} stay${s.cleaning_missed_count === 1 ? "" : "s"} had no cleaning fee.`);
      }
      const noReceipt = (s.expenses ?? []).filter((e) => !e.receipt_storage_path).length;
      if (noReceipt) checks.push(`${u.property_name}: ${noReceipt} expense${noReceipt === 1 ? "" : "s"} without a receipt.`);
    }

    const send = sends.get(c.id) ?? null;
    let status: MonthEndStatus;
    if (send?.status === "sent") status = "sent";
    else if (send?.status === "sending") status = "sending";
    else if (send?.status === "failed") status = "failed";
    else if (monthOpen) status = "not_prepared";
    else if (problems.length) status = "look";
    else if (checks.length && send?.status !== "approved") status = "look";
    else status = "ready";

    const pays = new Set(units.map((u) => u.statement.payment_method));
    rows.push({
      client_id: c.id,
      name: c.name,
      email,
      properties: mine.map((p) => p.name),
      plans: [...new Set(units.map((u) => PLAN[u.statement.plan] || "Management"))],
      payment: pays.size > 1 ? "mixed" : pays.has("invoice") ? "invoice" : "auto_deduction",
      kind: inv.kind,
      total_cents: inv.total_cents,
      lines: inv.lines,
      hst_cents: inv.hst_cents,
      net_cents: net,
      qbo: { needed: needsQbo, linked: link.linked, customer_id: link.customer_id, customer_name: link.customer_name },
      problems,
      checks,
      status,
      send,
      pay: null,
    });
  }

  await attachPayments(rows);

  const order: Record<MonthEndStatus, number> = { failed: 0, look: 1, sending: 2, ready: 3, not_prepared: 3, sent: 4 };
  rows.sort((a, b) => order[a.status] - order[b.status] || a.name.localeCompare(b.name));
  return { year_month: yearMonth, month_open: monthOpen, qbo_connected: Boolean(conn), rows };
}

/** Paid / unpaid / overdue for every sent invoice, in one QuickBooks call. Read-only: never marks anything paid. */
async function attachPayments(rows: MonthEndRow[]): Promise<void> {
  const sent = rows.filter((r) => r.status === "sent" && r.kind === "invoice" && r.send?.qbo_invoice_id && /^\d+$/.test(r.send.qbo_invoice_id));
  if (!sent.length) return;
  const unknown: MonthEndPay = { state: "unknown", balance_cents: 0, due_date: null, days_overdue: 0 };
  try {
    const ids = sent.map((r) => `'${r.send!.qbo_invoice_id}'`).join(",");
    const res = await qboQuery<{ QueryResponse?: { Invoice?: Array<{ Id: string; Balance?: number; TotalAmt?: number; DueDate?: string }> } }>(
      `select Id, Balance, TotalAmt, DueDate from Invoice where Id in (${ids})`,
    );
    const byId = new Map((res.QueryResponse?.Invoice ?? []).map((i) => [i.Id, i]));
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Toronto" }).format(new Date());
    for (const r of sent) {
      const inv = byId.get(r.send!.qbo_invoice_id!);
      if (!inv) {
        r.pay = unknown;
        continue;
      }
      const balance = Math.round((inv.Balance ?? 0) * 100);
      const total = Math.round((inv.TotalAmt ?? 0) * 100);
      const due = inv.DueDate || null;
      const late = due && due < today ? Math.round((Date.parse(today) - Date.parse(due)) / 86_400_000) : 0;
      const state: PayState = balance <= 0 ? "paid" : late > 0 ? "overdue" : balance < total ? "partial" : "unpaid";
      r.pay = { state, balance_cents: Math.max(0, balance), due_date: due, days_overdue: late };
    }
  } catch {
    for (const r of sent) r.pay = unknown;
  }
}

/** Partner looked at the soft checks and says it's fine (or saves edits to the email). Never sends. */
export async function saveMonthEndDraft(
  clientId: string,
  yearMonth: string,
  patch: { approve?: boolean; email_to?: string; email_subject?: string; email_message?: string },
  by: string,
): Promise<void> {
  const cur = (await loadSends(yearMonth, clientId)).get(clientId);
  if (cur && (cur.status === "sent" || cur.status === "sending")) throw new Error("This client was already sent for this month.");
  const row: Record<string, unknown> = {
    client_id: clientId,
    year_month: yearMonth,
    updated_at: new Date().toISOString(),
  };
  if (patch.email_to !== undefined) row.email_to = patch.email_to.trim().slice(0, 300) || null;
  if (patch.email_subject !== undefined) row.email_subject = patch.email_subject.trim().slice(0, 200) || null;
  if (patch.email_message !== undefined) row.email_message = patch.email_message.slice(0, 4000) || null;
  if (patch.approve) {
    row.status = "approved";
    row.approved_by = by || null;
    row.approved_at = new Date().toISOString();
  } else if (!cur || cur.status === "failed") {
    row.status = cur?.status === "failed" ? "failed" : "draft";
  }
  const { error } = await db().from("pm_month_end_sends").upsert(row, { onConflict: "client_id,year_month" });
  if (error) throw new Error("Couldn’t save.");
}
