/**
 * Monthly owner report: gathers real data for one client + month and renders it.
 * Read-only. Nothing here sends, emails or invoices anything.
 */
import { getSupabaseAdmin } from "../supabase.js";
import { buildOwnerStatement, memoPortfolio, type PortfolioMemo } from "./ownerStatement.js";
import { REPORT_LOGO } from "./reportLogo.js";
import { buildMonthEndInvoice, type MonthEndInvoice } from "./monthEndInvoice.js";
import {
  renderMonthlyReportHtml,
  type MonthlyReportData,
  type MonthlyReportHistoryPoint,
  type MonthlyReportReceipt,
  type TieOut,
} from "./monthlyReportHtml.js";

const PHONE_DISPLAY = "(647) 381-7325";

function shiftYearMonth(yearMonth: string, delta: number): string {
  const [y, m] = yearMonth.split("-").map(Number);
  const d = new Date(Date.UTC(y!, m! - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
function monthTitle(yearMonth: string): string {
  const [y, m] = yearMonth.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 1)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** Accommodation + owner net (after invoice HST) for one past month, same basis as the report. */
async function pastMonth(memo: PortfolioMemo, clientId: string, ym: string): Promise<{ accommodation: number; net: number; stays: number } | null> {
  try {
    const p = await memoPortfolio(memo, clientId, ym);
    const linked = p.units.filter((u) => u.linked && u.active !== false);
    if (!linked.length) return null;
    return {
      accommodation: linked.reduce((n, u) => n + (u.nightly_total_cents ?? 0), 0),
      net: p.net_to_host_cents - (p.hst_invoice_cents || 0),
      stays: p.reservation_count,
    };
  } catch {
    return null;
  }
}

async function receiptLinks(ids: Array<{ id: string; path?: string | null; mime?: string | null }>): Promise<Record<string, MonthlyReportReceipt>> {
  const out: Record<string, MonthlyReportReceipt> = {};
  const sb = getSupabaseAdmin();
  if (!sb) return out;
  await Promise.all(
    ids.map(async ({ id, path, mime }) => {
      if (!path) return;
      const { data } = await sb.storage.from("pm-contracts").createSignedUrl(path, 60 * 60);
      if (!data?.signedUrl) return;
      const image = /^image\//i.test(mime || "") || /\.(png|jpe?g|webp|gif|heic)$/i.test(path);
      out[id] = { url: data.signedUrl, image };
    }),
  );
  return out;
}

export async function buildMonthlyReport(
  clientId: string,
  yearMonth: string,
  opts?: { doc_number?: string | null; due?: string | null },
): Promise<{ html: string; tie: TieOut; pages: number; data: MonthlyReportData; invoice: MonthEndInvoice }> {
  // One set of month builds shared by the statement (prior month, YTD) and the chart.
  const memo: PortfolioMemo = new Map();
  // 11 prior months for the chart, plus the same month last year for the comparison.
  const pastKeys = Array.from({ length: 11 }, (_, i) => shiftYearMonth(yearMonth, i - 11));
  const lastYearKey = shiftYearMonth(yearMonth, -12);
  const [statement, past, lastYear] = await Promise.all([
    buildOwnerStatement(clientId, yearMonth, { memo }),
    Promise.all(pastKeys.map((k) => pastMonth(memo, clientId, k))),
    pastMonth(memo, clientId, lastYearKey),
  ]);
  const history: MonthlyReportHistoryPoint[] = [
    ...pastKeys.map((k, i) => ({ year_month: k, accommodation_cents: past[i]?.accommodation ?? null })),
    { year_month: yearMonth, accommodation_cents: statement.accommodation_cents },
  ];
  const prior = past[past.length - 1];
  const priorKey = pastKeys[pastKeys.length - 1]!;

  const expenseRows = statement.units.flatMap((u) => u.statement.expenses ?? []) as Array<{
    id: string;
    receipt_storage_path?: string | null;
    receipt_mime?: string | null;
  }>;
  const receipts = await receiptLinks(
    expenseRows.map((e) => ({ id: e.id, path: e.receipt_storage_path, mime: e.receipt_mime })),
  );

  const invoice = buildMonthEndInvoice(statement);
  const data: MonthlyReportData = {
    statement,
    history,
    // A month with no stays and no net is not a fair comparison: show “no … to compare”.
    prior_month: prior && (prior.stays > 0 || prior.net !== 0) ? { title: monthTitle(priorKey), net_cents: prior.net } : null,
    last_year: lastYear && (lastYear.stays > 0 || lastYear.net !== 0) ? { title: monthTitle(lastYearKey), net_cents: lastYear.net } : null,
    receipts,
    logo: REPORT_LOGO,
    phone_display: PHONE_DISPLAY,
    invoice: { kind: invoice.kind, total_cents: invoice.total_cents, doc_number: opts?.doc_number ?? null, due: opts?.due ?? null, problems: invoice.problems },
  };
  const out = renderMonthlyReportHtml(data);
  return { ...out, data, invoice };
}
