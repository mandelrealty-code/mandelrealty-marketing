/**
 * Month end confirmed Send, for one client and month. Only runs after a partner pressed Send on the confirm sheet.
 *
 * Invoice clients:  QuickBooks invoice → report PDF → PDF attached to the invoice → QuickBooks emails it.
 * Nothing owed:     report-only email from MRG (Resend) with the PDF attached. No QuickBooks invoice.
 *
 * Safe to retry: the row is locked as "sending" first (a second click is refused), and a retry reuses the QuickBooks
 * invoice it already made instead of creating another.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { buildMonthEnd, type MonthEndRow } from "./monthEnd.js";
import { buildMonthlyReport } from "./monthlyReport.js";
import { htmlToPdf } from "./htmlToPdf.js";
import { readConnection, qboGet, qboPost, qboAttachPdf, qboSendInvoice, lastIntuitTid, QboError, type InvoiceLineKey } from "../qbo/client.js";
import { sendResendEmail } from "../auditEmails.js";

function db() {
  const sb = getSupabaseAdmin();
  if (!sb) throw new Error("Supabase is not configured.");
  return sb;
}

function monthName(ym: string): string {
  const [y, m] = ym.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}
const dollars = (c: number) => (Math.round(c) / 100).toFixed(2);
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export type SendResult = { kind: "invoice" | "report_only"; doc_number: string | null; total_cents: number };

export async function sendMonthEnd(input: {
  clientId: string;
  yearMonth: string;
  by: string;
  /** What the partner saw on the confirm sheet. If the numbers moved since, we refuse. */
  expectTotalCents: number;
}): Promise<SendResult> {
  const { clientId, yearMonth, by } = input;
  const month = await buildMonthEnd(yearMonth);
  const row: MonthEndRow | undefined = month.rows.find((r) => r.client_id === clientId);
  if (!row) throw new Error("That client isn’t on this month.");
  if (month.month_open) throw new Error("This month isn’t over yet.");
  if (row.send?.status === "sent") throw new Error("Already sent for this month.");
  if (row.send?.status === "sending") throw new Error("A send is already in progress for this client.");
  if (row.problems.length) throw new Error(`Fix first: ${row.problems[0]}`);
  if (row.checks.length && row.send?.status !== "approved" && row.send?.status !== "failed") throw new Error("Approve the checks first.");
  if (row.total_cents !== input.expectTotalCents) throw new Error("The numbers changed since you opened this. Reopen the client and check them again.");

  const prior = row.send;
  const to = (prior?.email_to || row.email).trim();
  if (!to) throw new Error("No email address to send to.");
  const subject = prior?.email_subject?.trim() || `Your ${monthName(yearMonth)} report${row.kind === "invoice" ? " and invoice" : ""} · Mandel Realty Group`;
  const message = prior?.email_message?.trim() || "";

  // Lock first. The unique (client, month) row means two clicks can't both get past this.
  const now = new Date().toISOString();
  if (prior) {
    const { data, error } = await db()
      .from("pm_month_end_sends")
      .update({ status: "sending", error: null, updated_at: now })
      .eq("client_id", clientId)
      .eq("year_month", yearMonth)
      .in("status", ["draft", "approved", "failed"])
      .select("client_id");
    if (error) throw new Error("Couldn’t start the send.");
    if (!data?.length) throw new Error("A send is already in progress or done for this client.");
  } else {
    const { error } = await db().from("pm_month_end_sends").insert({ client_id: clientId, year_month: yearMonth, status: "sending", updated_at: now });
    if (error) throw new Error("A send is already in progress or done for this client.");
  }

  let invoiceId = prior?.qbo_invoice_id || null;
  let docNumber = prior?.qbo_doc_number || null;
  try {
    if (row.kind === "invoice") {
      const conn = await readConnection();
      if (!conn) throw new Error("QuickBooks isn’t connected.");
      if (!row.qbo.customer_id) throw new Error("No QuickBooks customer linked.");
      const defaults = (conn.defaults ?? {}) as { items?: Partial<Record<InvoiceLineKey, string>>; tax_code?: string; tax_code_exempt?: string; term?: string };

      if (!invoiceId) {
        const lines = row.lines.map((l) => {
          const item = defaults.items?.[l.key as InvoiceLineKey];
          if (!item) throw new Error(`No QuickBooks product picked for “${l.key}”.`);
          const code = l.taxable ? defaults.tax_code : defaults.tax_code_exempt;
          return {
            DetailType: "SalesItemLineDetail",
            Amount: Number(dollars(l.amount_cents)),
            Description: l.description,
            SalesItemLineDetail: { ItemRef: { value: item }, Qty: 1, UnitPrice: Number(dollars(l.amount_cents)), ...(code ? { TaxCodeRef: { value: code } } : {}) },
          };
        });
        const created = await qboPost<{ Invoice: { Id: string; DocNumber?: string; TotalAmt?: number } }>("/invoice", {
          CustomerRef: { value: row.qbo.customer_id },
          TxnDate: new Date().toISOString().slice(0, 10),
          BillEmail: { Address: to },
          ...(defaults.term ? { SalesTermRef: { value: defaults.term } } : {}),
          ...(row.hst_cents && defaults.tax_code ? { TxnTaxDetail: { TxnTaxCodeRef: { value: defaults.tax_code } } } : {}),
          PrivateNote: `Month end ${yearMonth}, created by ${by} from MRG admin.`,
          Line: lines,
        });
        invoiceId = created.Invoice.Id;
        docNumber = created.Invoice.DocNumber ?? null;
        // Remember it right away so a retry never makes a second invoice.
        await db()
          .from("pm_month_end_sends")
          .update({ qbo_invoice_id: invoiceId, qbo_doc_number: docNumber, qbo_realm_id: conn.realm_id, intuit_tid: lastIntuitTid() || null })
          .eq("client_id", clientId)
          .eq("year_month", yearMonth);
        const totalCents = Math.round((created.Invoice.TotalAmt ?? 0) * 100);
        if (totalCents !== row.total_cents) {
          throw new QboError(
            `QuickBooks made invoice ${docNumber ?? invoiceId} for $${dollars(totalCents)} but the report says $${dollars(row.total_cents)}. Nothing was emailed. Check the invoice in QuickBooks.`,
            lastIntuitTid(),
            200,
          );
        }
      } else {
        const got = await qboGet<{ Invoice: { TotalAmt?: number } }>(`/invoice/${encodeURIComponent(invoiceId)}`);
        if (Math.round((got.Invoice.TotalAmt ?? 0) * 100) !== row.total_cents) {
          throw new Error(`QuickBooks invoice ${docNumber ?? invoiceId} doesn’t match the report any more. Nothing was emailed. Check it in QuickBooks.`);
        }
      }
    }

    const report = await buildMonthlyReport(clientId, yearMonth, { doc_number: docNumber });
    const pdf = await htmlToPdf(report.html);
    const filename = `${row.name.replace(/[^\w]+/g, "-")}-${yearMonth}-MRG-report.pdf`;

    if (row.kind === "invoice" && invoiceId) {
      await qboAttachPdf(invoiceId, filename, pdf);
      await qboSendInvoice(invoiceId, to);
    } else {
      const apiKey = process.env.RESEND_API_KEY?.trim();
      if (!apiKey) throw new Error("RESEND_API_KEY isn’t set, so the email couldn’t go out.");
      const first = row.name.split(/\s+/)[0] || row.name;
      const body = message || `Hi ${first},\n\nYour ${monthName(yearMonth)} report is attached. Nothing is owed this month.\n\nThank you,\nMandel Realty Group`;
      const out = await sendResendEmail({
        apiKey,
        from: process.env.RESEND_FROM?.trim() || "Mandel Realty Group <host@mandelrealtygroup.com>",
        to: [to],
        subject,
        html: `<div style="font-family:Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#18181b">${esc(body).split("\n").join("<br>")}</div>`,
        text: body,
        replyTo: process.env.RESEND_REPLY_TO?.trim() || "host@mandelrealtygroup.com",
        attachments: [{ filename, content: pdf.toString("base64") }],
      });
      if (!out.ok) throw new Error(out.message || "The email didn’t send.");
    }

    await db()
      .from("pm_month_end_sends")
      .update({
        status: "sent",
        kind: row.kind,
        email_to: to,
        email_subject: subject,
        sent_by: by || null,
        sent_at: new Date().toISOString(),
        invoice_total_cents: row.total_cents,
        report_net_cents: row.net_cents,
        intuit_tid: row.kind === "invoice" ? lastIntuitTid() || null : null,
        error: null,
        updated_at: new Date().toISOString(),
      })
      .eq("client_id", clientId)
      .eq("year_month", yearMonth);
    return { kind: row.kind, doc_number: docNumber, total_cents: row.total_cents };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The send failed.";
    await db()
      .from("pm_month_end_sends")
      .update({ status: "failed", error: msg.slice(0, 500), intuit_tid: (e instanceof QboError ? e.tid : lastIntuitTid()) || null, updated_at: new Date().toISOString() })
      .eq("client_id", clientId)
      .eq("year_month", yearMonth);
    throw new Error(msg);
  }
}
