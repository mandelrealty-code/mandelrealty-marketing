/**
 * Procurement tab (Step 2B) server side. Reads and writes the owner report lines in the CLEANER Supabase with the
 * service key (same pattern as Waive in ownerReview.ts); nothing goes to the browser but the shaped payload.
 * Schema: property-cleaner-hub/supabase/owner_report_v3_procurement.sql. Nothing here emails anyone.
 *
 * Lines: every "Buy it" line of an authorized report is put into the flow (procure_status 'authorized') the first
 * time the tab loads. Ordering is locked on the server until the deposit is marked received.
 */
import { torontoToday } from "../copilot/time.js";
import { getUnitIntakeLink } from "./intakeProgress.js";
import { CLEANER_REST, cleaner, cleanerKey } from "./ownerReview.js";
import {
  atLeast,
  estimateTotal,
  invoiceBlocked,
  invoiceMath,
  isOver,
  orderingBlocked,
  paidTotal,
  round2,
  type ProcLine,
  type ProcReport,
  type ProcurementPayload,
  type ProcureStatus,
} from "./procurementParts.js";

const BUCKET = "procurement-media";
const PROC_SQL = "Run property-cleaner-hub/supabase/owner_report_v3_procurement.sql in the cleaner Supabase first.";

const s = (v: unknown) => (v == null || v === "" ? null : String(v));
const n = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));

function setupErr(e: unknown): string | null {
  const m = e instanceof Error ? e.message : String(e);
  return /procure_status|deposit_|invoice_|over_budget|return_status|PGRST204|42703/i.test(m) ? PROC_SQL : null;
}

/* ---------------------------------------------------------------- storage (private bucket, service key) */

async function signMany(paths: string[]): Promise<Record<string, string>> {
  const uniq = [...new Set(paths.filter(Boolean))];
  if (!uniq.length) return {};
  try {
    const key = cleanerKey();
    const res = await fetch(`${CLEANER_REST}/storage/v1/object/sign/${BUCKET}`, {
      method: "POST",
      headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({ expiresIn: 3600, paths: uniq }),
    });
    if (!res.ok) return {};
    const rows = (await res.json()) as { path: string | null; signedURL?: string | null; error?: string | null }[];
    const out: Record<string, string> = {};
    for (const r of rows) if (r.path && r.signedURL) out[r.path] = `${CLEANER_REST}/storage/v1${r.signedURL}`;
    return out;
  } catch {
    return {};
  }
}

async function upload(path: string, base64: string, contentType: string): Promise<void> {
  let buf: Buffer;
  try {
    buf = Buffer.from(base64, "base64");
  } catch {
    throw new Error("That file didn't upload. Try again.");
  }
  if (!buf.length) throw new Error("That file is empty.");
  if (buf.length > 4_000_000) throw new Error("That file is too big (4 MB max). Take a smaller photo or a PDF.");
  const key = cleanerKey();
  const res = await fetch(`${CLEANER_REST}/storage/v1/object/${BUCKET}/${path}`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": contentType, "x-upsert": "true" },
    body: new Uint8Array(buf),
  });
  if (!res.ok) throw new Error(`Receipt upload failed: ${(await res.text().catch(() => res.statusText)).slice(0, 160)}`);
}

/* ---------------------------------------------------------------- shaping */

function toReport(r: Record<string, unknown>): ProcReport {
  return {
    id: String(r.id),
    ccAuthorized: r.cc_authorized === true,
    depositAmount: n(r.deposit_amount),
    depositRequestedOn: s(r.deposit_requested_on),
    depositReceivedOn: s(r.deposit_received_on),
    approvedTotal: n(r.approved_total),
    invoiceReceiptsTotal: n(r.invoice_receipts_total),
    invoiceHst: n(r.invoice_hst),
    invoiceDeposit: n(r.invoice_deposit),
    invoiceBalance: n(r.invoice_balance),
    invoiceCreatedAt: s(r.invoice_created_at),
    invoiceSentAt: s(r.invoice_sent_at),
    installCompletedAt: s(r.install_completed_at),
  };
}

function toLine(r: Record<string, unknown>, urls: Record<string, string>): ProcLine {
  const ob = s(r.over_budget_status);
  const rs = s(r.return_status);
  const to = s(r.delivered_to);
  return {
    id: String(r.id),
    itemId: String(r.item_id || ""),
    name: String(r.item_name || r.item_id || "Item").replace(/:\s*has \d+, needs \d+$/i, ""),
    room: String(r.section_name || r.section_id || "Other"),
    qty: Math.max(1, n(r.suggested_qty) ?? 1),
    status: (s(r.procure_status) || "authorized") as ProcureStatus,
    estimate: n(r.estimate),
    store: s(r.store),
    orderNumber: s(r.order_number),
    orderedAt: s(r.ordered_at),
    substituteReason: s(r.substitute_reason),
    deliveredTo: to === "unit" || to === "office" ? to : null,
    deliveredOn: s(r.delivered_on),
    onboarderToBuy: r.onboarder_to_buy === true,
    pricePaid: n(r.price_paid),
    hasReceipt: !!s(r.receipt_path),
    receiptUrl: urls[String(r.receipt_path || "")] ?? null,
    boughtAt: s(r.bought_at),
    boughtBy: s(r.bought_by),
    overBudget: ob === "pending" || ob === "approved" || ob === "rejected" ? ob : "none",
    overBudgetBy: s(r.over_budget_by),
    needsLabel: r.needs_label === true,
    installedAt: s(r.installed_at),
    labelledAt: s(r.labelled_at),
    returnStatus: rs === "open" || rs === "closed" ? rs : null,
    returnReason: s(r.return_reason),
    returnPhotoUrl: urls[String(r.return_photo_path || "")] ?? null,
    returnOpenedAt: s(r.return_opened_at),
    returnOpenedBy: s(r.return_opened_by),
    returnClosedAt: s(r.return_closed_at),
    returnClosedBy: s(r.return_closed_by),
  };
}

type Ctx = { propertyId: string; raw: Record<string, unknown>; report: ProcReport; rows: Record<string, unknown>[]; lines: ProcLine[] };

async function context(unitId: string, sign = false): Promise<Ctx | null> {
  const link = await getUnitIntakeLink(unitId);
  if (!link.cleanerPropertyId) return null;
  const reps = await cleaner<Record<string, unknown>[]>(
    `owner_reports?property_id=eq.${encodeURIComponent(link.cleanerPropertyId)}&select=*&limit=1`,
  );
  const raw = reps[0];
  if (!raw) return null;
  const report = toReport(raw);
  /* Put every "Buy it" line of an authorized report into the flow (once; reopened lines answered "Buy" later too). */
  if (report.ccAuthorized) {
    await cleaner(
      `owner_report_items?report_id=eq.${report.id}&client_decision=eq.buy&procure_status=is.null&or=(status.is.null,status.neq.waived)`,
      { method: "PATCH", body: { procure_status: "authorized" } },
    );
  }
  const rows = await cleaner<Record<string, unknown>[]>(
    `owner_report_items?report_id=eq.${report.id}&procure_status=not.is.null&select=*&order=sort_order.asc,item_name.asc`,
  );
  const urls = sign ? await signMany(rows.flatMap((r) => [String(r.receipt_path || ""), String(r.return_photo_path || "")])) : {};
  return { propertyId: link.cleanerPropertyId, raw, report, rows, lines: rows.map((r) => toLine(r, urls)) };
}

export async function getProcurement(unitId: string): Promise<ProcurementPayload> {
  const link = await getUnitIntakeLink(unitId);
  const out: ProcurementPayload = { linked: !!link.cleanerPropertyId, report: null, lines: [], setupError: null };
  if (!out.linked) return out;
  try {
    const c = await context(unitId, true);
    if (c) {
      out.report = c.report;
      out.lines = c.lines;
    }
  } catch (e) {
    const sql = setupErr(e);
    if (sql) out.setupError = sql;
    else throw e;
  }
  return out;
}

/* ---------------------------------------------------------------- writes */

const patchReport = (id: string, body: Record<string, unknown>) => cleaner(`owner_reports?id=eq.${id}`, { method: "PATCH", body });
const patchLine = (reportId: string, id: string, body: Record<string, unknown>, extra = "") =>
  cleaner<unknown[]>(`owner_report_items?id=eq.${id}&report_id=eq.${reportId}${extra}`, { method: "PATCH", body });

function money(v: unknown, what: string): number {
  const x = Number(String(v ?? "").replace(/[$,\s]/g, ""));
  if (!Number.isFinite(x) || x < 0) throw new Error(`Enter the ${what}.`);
  return round2(x);
}
const ymd = (v: unknown) => {
  const d = String(v ?? "").trim();
  if (!d) return torontoToday();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error("Pick a date.");
  return d;
};

export type ProcBody = Record<string, unknown>;

export async function procurementAction(unitId: string, action: string, body: ProcBody, by: string): Promise<{ ok: true; flagged?: boolean }> {
  const c = await context(unitId).catch((e) => {
    throw new Error(setupErr(e) ?? (e instanceof Error ? e.message : "Could not load the report."));
  });
  if (!c) throw new Error("No owner report yet.");
  const { report, lines } = c;
  const who = by || "Admin";
  const now = new Date().toISOString();
  const line = () => {
    const id = String(body.item_id || "");
    const l = lines.find((x) => x.id === id);
    if (!l) throw new Error("Unknown line.");
    return l;
  };

  switch (action) {
    case "deposit_request": {
      if (!report.ccAuthorized) throw new Error("The client hasn't authorized yet.");
      if (report.depositRequestedOn) return { ok: true };
      const amount = money(body.amount, "deposit amount");
      if (amount <= 0) throw new Error("Enter the deposit amount.");
      await patchReport(report.id, {
        deposit_amount: amount,
        deposit_requested_on: torontoToday(),
        approved_total: report.approvedTotal ?? estimateTotal(lines),
      });
      return { ok: true };
    }
    case "deposit_received": {
      if (!report.depositRequestedOn) throw new Error("Request the deposit first.");
      await patchReport(report.id, { deposit_received_on: ymd(body.date) });
      return { ok: true };
    }
    case "log_order": {
      const block = orderingBlocked(report, lines);
      if (block) throw new Error(block);
      const l = line();
      if (l.onboarderToBuy) throw new Error("This line is set to Onboarder to buy.");
      if (atLeast(l.status, "ordered")) throw new Error("This line is already ordered.");
      const store = String(body.store || "").trim().slice(0, 80);
      if (!store) throw new Error("Add the store");
      const no = String(body.order_number || "").trim().slice(0, 80);
      if (!no) throw new Error("Add the order number");
      const paid = money(body.price_paid, "price paid");
      const sub = body.is_substitute ? String(body.substitute_reason || "").trim() : "";
      if (body.is_substitute && !sub) throw new Error("A substitute needs a reason");
      const to = body.delivered_to === "office" ? "office" : "unit";
      let receipt: string | null = null;
      if (body.receipt_base64) {
        const ext = String(body.receipt_ext || "jpg").replace(/[^a-z0-9]/gi, "").slice(0, 5) || "jpg";
        receipt = `${c.propertyId}/${report.id}/${l.id}/receipt-${Date.now()}.${ext}`;
        await upload(receipt, String(body.receipt_base64), String(body.receipt_type || "image/jpeg"));
      }
      const flagged = isOver({ ...l, pricePaid: paid });
      const rows = await patchLine(
        report.id,
        l.id,
        {
          procure_status: "ordered",
          store,
          order_number: no,
          ordered_at: now,
          price_paid: paid,
          substitute_reason: sub ? sub.slice(0, 500) : null,
          delivered_to: to,
          ...(receipt ? { receipt_path: receipt } : {}),
          over_budget_status: flagged ? "pending" : "none",
          over_budget_by: null,
          over_budget_at: null,
        },
        "&procure_status=eq.authorized&onboarder_to_buy=is.false",
      );
      if (!rows.length) throw new Error("This line changed. Reload and try again.");
      return { ok: true, flagged };
    }
    case "receipt": {
      const l = line();
      if (!body.receipt_base64) throw new Error("Choose the receipt file.");
      const ext = String(body.receipt_ext || "jpg").replace(/[^a-z0-9]/gi, "").slice(0, 5) || "jpg";
      const path = `${c.propertyId}/${report.id}/${l.id}/receipt-${Date.now()}.${ext}`;
      await upload(path, String(body.receipt_base64), String(body.receipt_type || "image/jpeg"));
      await patchLine(report.id, l.id, { receipt_path: path });
      return { ok: true };
    }
    case "delivered": {
      const l = line();
      if (l.status !== "ordered") throw new Error("Only an ordered line can be marked delivered.");
      const to = body.delivered_to === "office" ? "office" : body.delivered_to === "unit" ? "unit" : l.deliveredTo ?? "unit";
      await patchLine(report.id, l.id, { procure_status: "delivered", delivered_to: to, delivered_on: ymd(body.date) }, "&procure_status=eq.ordered");
      return { ok: true };
    }
    case "otb": {
      const l = line();
      const on = body.on === true || body.on === "true";
      if (on) {
        const block = orderingBlocked(report, lines);
        if (block) throw new Error(block);
        if (l.status !== "authorized") throw new Error("This line is already ordered.");
        await patchLine(report.id, l.id, { onboarder_to_buy: true }, "&procure_status=eq.authorized");
      } else {
        if (l.boughtAt) throw new Error("The onboarder already bought it.");
        await patchLine(report.id, l.id, { onboarder_to_buy: false }, "&bought_at=is.null");
      }
      return { ok: true };
    }
    case "flag": {
      const l = line();
      const d = String(body.decision || "");
      if (d !== "approve" && d !== "reject") throw new Error("Approve or Reject.");
      if (!isOver(l)) throw new Error("This line isn't over budget.");
      if (d === "approve") {
        await patchLine(report.id, l.id, { over_budget_status: "approved", over_budget_by: who, over_budget_at: now });
      } else {
        if (l.onboarderToBuy) {
          /* Bought on site: the purchase stands; Reject records the decision (it stays off the invoice gate). */
          await patchLine(report.id, l.id, { over_budget_status: "rejected", over_budget_by: who, over_budget_at: now });
        } else {
          /* Order rejected: back to "not ordered" so a new order can be logged after it's cancelled or returned. */
          await patchLine(report.id, l.id, {
            procure_status: "authorized",
            over_budget_status: "rejected",
            over_budget_by: who,
            over_budget_at: now,
            store: null,
            order_number: null,
            ordered_at: null,
            price_paid: null,
            receipt_path: null,
            substitute_reason: null,
            delivered_to: null,
            delivered_on: null,
          }, "&procure_status=eq.ordered");
        }
      }
      return { ok: true };
    }
    case "approve_total": {
      /* Raise the approved amount to what's paid plus the estimates of the lines still to buy. */
      const rest = round2(lines.filter((l) => l.pricePaid == null).reduce((x, l) => x + (l.estimate ?? 0), 0));
      await patchReport(report.id, { approved_total: round2(paidTotal(lines) + rest) });
      return { ok: true };
    }
    case "return_close": {
      const l = line();
      if (l.returnStatus !== "open") return { ok: true };
      await patchLine(report.id, l.id, { return_status: "closed", return_closed_at: now, return_closed_by: who }, "&return_status=eq.open");
      return { ok: true };
    }
    case "invoice_draft": {
      const block = invoiceBlocked(report, lines);
      if (block) throw new Error(block);
      const m = invoiceMath(report, lines);
      await patchReport(report.id, {
        invoice_receipts_total: m.receipts,
        invoice_hst: m.hst,
        invoice_deposit: m.deposit,
        invoice_balance: m.balance,
        invoice_created_at: now,
        invoice_sent_at: null,
      });
      return { ok: true };
    }
    case "invoice_sent": {
      if (!report.invoiceCreatedAt) throw new Error("Create the invoice draft first.");
      await patchReport(report.id, { invoice_sent_at: now });
      return { ok: true };
    }
    default:
      throw new Error("Unknown procurement action.");
  }
}
