/**
 * Monthly owner report: pure HTML renderer (no DB). Layout from the approved Claude Design file
 * mrg-owner-report.html. Every money figure comes from the owner statement (statementMath), and
 * reportTieOut() proves the money page adds up to the statement's own net before anything is sent.
 *
 * Pages built here: 1 Summary, 2 The money line by line, 3 Every stay, 4 Expenses.
 * Reviews and the area comparison are added in a later step.
 */
import type { OwnerStatement, OwnerStatementUnit } from "./ownerStatement.js";
import { REPORT_CSS } from "./monthlyReportCss.js";

export type MonthlyReportHistoryPoint = {
  year_month: string;
  /** Accommodation revenue for the month; null when the month could not be built. */
  accommodation_cents: number | null;
};

export type MonthlyReportReceipt = { url: string; image: boolean };

export type MonthlyReportData = {
  statement: OwnerStatement;
  /** Oldest first, 12 points, the last one is the report month. */
  history: MonthlyReportHistoryPoint[];
  /** Net to the owner after invoice HST, same basis as the hero number. */
  prior_month: { title: string; net_cents: number } | null;
  last_year: { title: string; net_cents: number } | null;
  /** Keyed by expense id. Missing = no receipt on file. */
  receipts: Record<string, MonthlyReportReceipt>;
  logo: string;
  phone_display: string;
  /** From buildMonthEndInvoice(); doc number and due date are known once the invoice exists in QuickBooks. */
  invoice: { kind: "invoice" | "report_only"; total_cents: number; doc_number?: string | null; due?: string | null; problems: string[] };
};

export type TieOut = { ok: boolean; problems: string[]; warnings: string[] };

type Unit = OwnerStatementUnit;
type UnitStatement = Unit["statement"];

const PLAN_LABEL: Record<string, string> = {
  standard: "Standard",
  full_service: "Full Service",
  aligned_growth: "Aligned Growth",
  confidence_partner: "Confidence Partner",
  managed_essentials: "Managed Essentials",
  custom: "Custom plan",
};

const isGrowth = (plan: string) => plan === "aligned_growth" || plan === "confidence_partner";
const isEssentials = (plan: string) => plan === "managed_essentials";

function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** $1,234.56 with a real minus sign for deductions. */
function money(cents: number): string {
  const n = Math.round(cents);
  const abs = Math.abs(n) / 100;
  return `${n < 0 ? "−" : ""}$${abs.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
const minus = (cents: number) => money(-Math.abs(cents));
function money0(cents: number): string {
  return `$${Math.round(cents / 100).toLocaleString("en-US")}`;
}
const pctBps = (bps: number) => `${Math.round(bps / 100)}%`;
const rateLabel = (bps: number) => `${Number((bps / 100).toFixed(2))}%`;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function shortDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function longDate(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Toronto" });
}
function monthShort(ym: string): string {
  const d = new Date(Date.UTC(Number(ym.slice(0, 4)), Number(ym.slice(5, 7)) - 1, 1));
  return d.toLocaleDateString("en-US", { month: "long", timeZone: "UTC" });
}

function channel(platform: string): string {
  const p = (platform || "").trim().toLowerCase();
  if (!p) return "Other";
  if (p.includes("airbnb")) return "Airbnb";
  if (p.includes("vrbo") || p.includes("homeaway")) return "Vrbo";
  if (p.includes("booking")) return "Booking.com";
  if (p.includes("direct") || p === "manual") return "Direct";
  return platform.trim()[0]!.toUpperCase() + platform.trim().slice(1);
}

const ICO = {
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  dn: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  rc: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6"/></svg>',
};

/* ------------------------------------------------------------------ money */

/** The parts of one unit's month, from its statement. */
function unitParts(s: UnitStatement) {
  const accommodation = s.airbnb_accommodation_cents ?? s.nightly_total_cents;
  const cleaning = s.cleaning_fee_cents;
  const base = s.commission_base_cents;
  const platformDeducted = accommodation - base;
  const cleaningToMrg = s.cleaning_fee_keeper === "mrg" ? cleaning : 0;
  const essentials = isEssentials(s.plan) ? s.mrg_commission_cents : 0;
  const growth = isEssentials(s.plan) ? 0 : s.growth_fee_cents || 0;
  const management = s.mrg_commission_cents - essentials - growth;
  const hstCohost = s.hst_mode === "cohost" ? s.hst_cents : 0;
  const hstInvoice = s.hst_mode === "invoice" ? s.hst_cents : 0;
  const missedBilled = s.cleaning_missed_billed_cents || 0;
  const lines =
    accommodation + cleaning - platformDeducted - cleaningToMrg - management - growth - essentials -
    hstCohost - hstInvoice - s.expense_cents - (s.cleaning_bill_cents || 0) - missedBilled - (s.billed_hst_cents || 0);
  return {
    accommodation,
    cleaning,
    base,
    platformDeducted,
    cleaningToMrg,
    management,
    growth,
    essentials,
    hstCohost,
    hstInvoice,
    expenses: s.expense_cents,
    cleaningBill: s.cleaning_bill_cents || 0,
    missedBilled,
    hstBilled: s.billed_hst_cents || 0,
    net: s.net_after_hst_invoice_cents,
    lines,
  };
}
type Parts = ReturnType<typeof unitParts>;

function sumParts(units: Unit[]): Parts {
  const out = unitParts(units[0]?.statement ?? ({} as UnitStatement));
  if (!units.length) {
    for (const k of Object.keys(out) as (keyof Parts)[]) out[k] = 0;
    return out;
  }
  for (const u of units.slice(1)) {
    const p = unitParts(u.statement);
    for (const k of Object.keys(out) as (keyof Parts)[]) out[k] += p[k];
  }
  return out;
}

/**
 * Proves the report adds up before it can be sent. Problems block sending; warnings are shown
 * to the partners only.
 */
export function reportTieOut(st: Pick<OwnerStatement, "units" | "net_after_hst_invoice_cents">): TieOut {
  const problems: string[] = [];
  const warnings: string[] = [];
  let net = 0;
  for (const u of st.units) {
    const s = u.statement;
    const p = unitParts(s);
    net += p.net;
    if (p.lines !== p.net) {
      problems.push(`${u.property_name}: the money lines add up to ${money(p.lines)} but the statement net is ${money(p.net)}.`);
    }
    const stays = s.stays ?? [];
    const accom = stays.reduce((n, x) => n + x.accommodation_cents, 0);
    if (accom !== p.accommodation) {
      problems.push(`${u.property_name}: stays add up to ${money(accom)} accommodation, the statement says ${money(p.accommodation)}.`);
    }
    const clean = stays.reduce((n, x) => n + x.cleaning_cents, 0);
    if (clean !== p.cleaning) {
      problems.push(`${u.property_name}: stays add up to ${money(clean)} cleaning, the statement says ${money(p.cleaning)}.`);
    }
    const fees = stays.reduce((n, x) => n + x.mrg_cents, 0);
    if (!isEssentials(s.plan) && fees !== p.management) {
      problems.push(`${u.property_name}: per-stay MRG fees add up to ${money(fees)}, the management fee is ${money(p.management)}.`);
    }
    const exp = (s.expenses ?? []).reduce((n, e) => n + (Number(e.amount_cents) || 0), 0);
    if (exp !== p.expenses) {
      problems.push(`${u.property_name}: expenses add up to ${money(exp)}, the statement says ${money(p.expenses)}.`);
    }
    if (p.platformDeducted === 0 && (s.airbnb_host_fees_cents || 0) > 0) {
      warnings.push(`${u.property_name}: MRG's fee is on the full nightly rate, so the ${money(s.airbnb_host_fees_cents)} Airbnb host fee is not taken off the net.`);
    }
    if (p.platformDeducted < 0) {
      problems.push(`${u.property_name}: fee base is higher than accommodation (${money(p.base)} vs ${money(p.accommodation)}).`);
    }
    if (isGrowth(s.plan) && s.benchmark_cents == null) {
      problems.push(`${u.property_name}: growth plan with no benchmark set for this month.`);
    }
  }
  if (net !== st.net_after_hst_invoice_cents) {
    problems.push(`Properties add up to ${money(net)}, the client total is ${money(st.net_after_hst_invoice_cents)}.`);
  }
  if (!st.units.length) problems.push("No linked properties for this client.");
  return { ok: problems.length === 0, problems, warnings };
}

/* ------------------------------------------------------------------ pages */

type Page = { title: string; toc?: string; money: boolean; html: string };

function planText(units: Unit[]): string {
  const labels = new Set<string>();
  for (const u of units) {
    const s = u.statement;
    const name = PLAN_LABEL[s.plan] || "Management";
    labels.add(
      (s.plan === "standard" || s.plan === "full_service") && s.rate_bps_used != null
        ? `${name} ${rateLabel(s.rate_bps_used)}`
        : name,
    );
  }
  return [...labels].join(" · ");
}

function deltaChip(cur: number, ref: { title: string; net_cents: number } | null, label: string): string {
  if (!ref || ref.net_cents === 0) return `<span class="dc n">No ${esc(label)} to compare</span>`;
  const d = ((cur - ref.net_cents) / Math.abs(ref.net_cents)) * 100;
  return `<span class="dc ${d >= 0 ? "u" : "d"}">${d >= 0 ? ICO.up : ICO.dn}${Math.abs(Math.round(d))}% vs ${esc(label)}<em>${money0(ref.net_cents)}</em></span>`;
}

function bars(history: MonthlyReportHistoryPoint[]): string {
  const vals = history.map((h) => Math.max(0, h.accommodation_cents ?? 0));
  const mx = Math.max(...vals, 1);
  return `<div class="bars" role="img" aria-label="Accommodation revenue, last 12 months">${history
    .map((h, i) => {
      const v = vals[i]!;
      const label = monthShort(h.year_month).slice(0, 1);
      const title = `${monthShort(h.year_month)} ${h.year_month.slice(0, 4)}: ${h.accommodation_cents == null ? "not available" : money0(v)}`;
      return `<div class="bc" title="${esc(title)}"><i style="height:${Math.max(2, (v / mx) * 100)}%" class="${i === history.length - 1 ? "cur" : ""}"></i><span>${label}</span></div>`;
    })
    .join("")}</div>`;
}

function chunk<T>(rows: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < rows.length; i += size) out.push(rows.slice(i, i + size));
  return out.length ? out : [[]];
}

export function renderMonthlyReportHtml(data: MonthlyReportData): { html: string; tie: TieOut; pages: number } {
  const st = data.statement;
  const units = st.units;
  const multi = units.length > 1;
  const tie = reportTieOut(st);
  if (data.invoice.problems.length) {
    tie.problems.push(...data.invoice.problems);
    tie.ok = false;
  }
  const T = sumParts(units);
  const month = monthShort(st.year_month);
  const asOf = longDate(
    units.reduce<string | null>((m, u) => {
      const t = u.statement.last_synced_at;
      return t && (!m || t > m) ? t : m;
    }, null) || st.prepared_at,
  );
  const prepared = longDate(st.prepared_at);
  const gross = T.accommodation + T.cleaning;
  const expenses = units.flatMap((u) => (u.statement.expenses ?? []).map((e) => ({ ...e, property_name: u.property_name })));
  const staysCount = units.reduce((n, u) => n + (u.statement.stays?.length ?? 0), 0);
  const nights = st.nights_booked;
  const growthUnits = units.filter((u) => isGrowth(u.statement.plan));
  const allEssentials = units.length > 0 && units.every((u) => isEssentials(u.statement.plan));
  const pages: Page[] = [];

  /* ---- 1 Summary */
  const inv = data.invoice;
  const allAuto = units.every((u) => u.statement.payment_method !== "invoice");
  const covers = [
    T.management && !allAuto ? "MRG’s fees" : T.growth || T.essentials ? "MRG’s fees" : "",
    T.hstInvoice + T.hstBilled > 0 ? "HST" : "",
    T.cleaningBill + T.missedBilled > 0 ? "cleaning" : "",
    T.expenses > 0 ? "the expenses on page 4" : "",
  ].filter(Boolean);
  const coversText = covers.length > 1 ? `${covers.slice(0, -1).join(", ")} and ${covers[covers.length - 1]}` : covers[0] || "";
  const oweHtml =
    inv.kind === "invoice"
      ? `<section class="owe ${allAuto ? "bal" : ""}"><h3>What you owe</h3><p class="oh">${allAuto ? "Balance owed " : ""}${money(inv.total_cents)} · invoice attached</p>${
          inv.doc_number || inv.due ? `<p class="ol">${inv.doc_number ? `Invoice #${esc(inv.doc_number)}` : "Invoice"}${inv.due ? ` · due ${esc(inv.due)}` : ""}</p>` : ""
        }<p class="os">${allAuto && T.management ? "MRG’s co-host share was taken from your Airbnb payouts. " : ""}QuickBooks sends the invoice with this report. It covers ${esc(coversText)}.</p></section>`
      : `<section class="owe ok"><h3>What you owe</h3><p class="oh">Nothing is owed.</p><p class="os">${
          T.management + T.hstCohost > 0 ? "MRG’s fees and HST were already taken from your Airbnb payouts." : `There were no MRG fees or expenses in ${esc(month)}.`
        }</p></section>`;

  let growthHtml = "";
  if (growthUnits.length) {
    const gBase = growthUnits.reduce((n, u) => n + u.statement.commission_base_cents, 0);
    const gBm = growthUnits.reduce((n, u) => n + (u.statement.benchmark_cents ?? 0), 0);
    const gExcess = growthUnits.reduce((n, u) => n + (u.statement.growth_excess_cents || 0), 0);
    const bp = gBm > 0 ? (gBase / gBm) * 100 : 0;
    growthHtml = `<section class="blk gb"><div class="gbh"><h3>Your benchmark</h3><span>${gBm > 0 ? `${Math.round(bp)}% of your ${money0(gBm)} benchmark` : "Benchmark not set"}</span></div><div class="gbar"><i style="width:${Math.min(100, bp)}%"></i></div><div class="gl"><span>Fee base this month<b>${money(gBase)}</b></span><span>Above the benchmark<b>${money(gExcess)}</b></span></div></section>`;
  }

  pages.push({
    title: "Summary",
    money: true,
    html: `<div class="cover"><p class="ey">Prepared for</p><h1>${esc(st.client_name)}</h1><p class="cv">${esc(st.month_title)} · ${units.map((u) => esc(u.property_name)).join(" · ")}</p><p class="cv sm">Prepared ${esc(prepared)} · ${esc(planText(units))}</p></div>
<section class="hero"><div><span class="lab">What you earned this month</span><div class="big">${money(st.net_after_hst_invoice_cents)}</div><span class="tie">Net to you · ties to page 2</span></div><div class="dcs">${deltaChip(st.net_after_hst_invoice_cents, data.prior_month, data.prior_month ? data.prior_month.title.replace(/ \d{4}$/, "") : "last month")}${deltaChip(st.net_after_hst_invoice_cents, data.last_year, data.last_year?.title || "last year")}</div></section>
<div class="kp">${(
      [
        [money0(gross), "Booking revenue"],
        [String(nights), "Nights booked"],
        [pctBps(st.occupancy_bps), "Occupancy"],
        [nights ? money0(st.adr_cents) : "—", "Average nightly rate"],
        [String(staysCount), "Stays"],
      ] as const
    )
      .map(([v, l]) => `<div><b>${esc(v)}</b><span>${esc(l)}</span></div>`)
      .join("")}</div>
<div class="two"><section class="blk"><h3>Accommodation revenue · last 12 months</h3>${bars(data.history)}</section>${oweHtml}</div>
${growthHtml}
${allEssentials ? `<p class="note">Managed Essentials is a flat monthly fee. There are no revenue-share fees on this report.</p>` : ""}
<!--TOC-->`,
  });

  /* ---- 2 Money */
  const L: string[] = [];
  const row = (l: string, sub: string, v: string, k = "") =>
    L.push(`<div class="mr ${k}"><span>${esc(l)}${sub ? `<small>${esc(sub)}</small>` : ""}</span><b>${v}</b></div>`);
  row("Booking revenue", "Accommodation and guest cleaning fees, all channels · page 3", money(gross), "lead");
  if (T.platformDeducted) row("Platform fees", "Airbnb and Booking.com host fees · page 3", minus(T.platformDeducted));
  const baseModes = new Set(units.map((u) => u.statement.commission_base_mode));
  row(
    "Revenue MRG’s fee is based on",
    baseModes.size === 1 && baseModes.has("nightly")
      ? "Accommodation. Cleaning is not included."
      : baseModes.size === 1
        ? "Accommodation after platform fees. Cleaning is not included."
        : "Accommodation (after platform fees where your agreement says so). Cleaning is not included.",
    money(T.base),
    "info",
  );
  if (T.management) {
    const rates = new Set(units.filter((u) => !isEssentials(u.statement.plan)).map((u) => u.statement.rate_bps_used));
    const r = rates.size === 1 ? [...rates][0] : null;
    const mgmtBase = units.filter((u) => !isEssentials(u.statement.plan)).reduce((n, u) => n + u.statement.commission_base_cents, 0);
    row("MRG management fee", r != null ? `${rateLabel(r)} of ${money0(mgmtBase)}` : "Each property’s rate, per stay · page 3", minus(T.management));
  }
  if (T.growth) {
    const g = growthUnits.length === 1 ? growthUnits[0]!.statement : null;
    row(
      "Growth fee",
      g && g.above_bps_used != null && g.rate_bps_used != null && g.benchmark_cents != null
        ? `${rateLabel(g.above_bps_used - g.rate_bps_used)} more on ${money0(g.growth_excess_cents)} above your ${money0(g.benchmark_cents)} benchmark`
        : "On revenue above each property’s benchmark",
      minus(T.growth),
    );
  }
  if (T.essentials) row("Managed Essentials fee", "Flat monthly fee", minus(T.essentials));
  if (T.cleaningToMrg) row("Guest cleaning fees", "Kept by MRG to pay the cleaning team", minus(T.cleaningToMrg));
  if (T.cleaningBill) {
    const turns = units.reduce((n, u) => n + (u.statement.cleaning_bill_cents ? u.statement.cleaning_turnovers : 0), 0);
    row("Cleaning billed", `${plural(turns, "turnover")} cleaned by MRG`, minus(T.cleaningBill));
  }
  const missed = units.reduce((n, u) => n + (u.statement.bill_missed_cleaning ? 0 : u.statement.cleaning_missed_cents || 0), 0);
  if (missed) row("Cleaning not charged to guest", `MRG covered ${money(missed)} · never billed to you`, "$0.00", "info");
  if (T.missedBilled) row("Cleaning not charged to guest", "MRG paid the cleaner · billed on your invoice", minus(T.missedBilled));
  if (T.hstCohost) row("HST on MRG fees", "Taken from your payouts with MRG’s co-host share", minus(T.hstCohost));
  if (T.hstInvoice) row("HST on MRG’s charges", "13% · billed on your invoice", minus(T.hstInvoice));
  if (T.hstBilled) {
    const on = [
      units.some((u) => u.statement.hst_mode === "cohost" && (u.statement.growth_fee_cents || 0) > 0) ? "the growth fee" : "",
      units.some((u) => u.statement.hst_mode === "cohost" && isEssentials(u.statement.plan) && u.statement.mrg_commission_cents > 0) ? "Essentials" : "",
      units.some((u) => u.statement.hst_mode === "cohost" && (u.statement.cleaning_bill_cents || 0) + (u.statement.cleaning_missed_billed_cents || 0) > 0) ? "cleaning" : "",
    ].filter(Boolean);
    row("HST billed on your invoice", `13% on ${on.length > 1 ? `${on.slice(0, -1).join(", ")} and ${on[on.length - 1]}` : on[0] || "MRG’s charges"}`, minus(T.hstBilled));
  }
  row("Expenses charged to you", `${plural(expenses.length, "item")} · page 4`, minus(T.expenses));
  row("Net to you", "Same as page 1", money(st.net_after_hst_invoice_cents), "tot");

  const byProp = multi
    ? `<h3 class="h3">By property</h3><div class="bp">${units
        .map((u) => {
          const p = unitParts(u.statement);
          return `<div><b>${esc(u.property_name)}</b><span>Booking revenue ${money(p.accommodation + p.cleaning)}</span><span>MRG fees ${money(p.management + p.growth + p.essentials)}</span><span>Net to you <strong>${money(p.net)}</strong></span></div>`;
        })
        .join("")}</div>`
    : "";
  const payouts = units.reduce((n, u) => n + (u.statement.airbnb_payout_cents ?? 0), 0);
  pages.push({
    title: "The money, line by line",
    money: true,
    html: `<p class="lede">How ${esc(month)}’s booking revenue becomes what you keep.</p><section class="money">${L.join("")}</section>${
      units.length <= 6 ? byProp : ""
    }<p class="how"><b>Platform payouts this month:</b> ${money(payouts)} from Airbnb and Booking.com, before MRG’s share. Each stay is on page 3.</p>`,
  });
  if (multi && units.length > 6) {
    for (const part of chunk(units, 14)) {
      pages.push({
        title: "By property",
        money: true,
        html: `<div class="bp">${part
          .map((u) => {
            const p = unitParts(u.statement);
            return `<div><b>${esc(u.property_name)}</b><span>Booking revenue ${money(p.accommodation + p.cleaning)}</span><span>MRG fees ${money(p.management + p.growth + p.essentials)}</span><span>Net to you <strong>${money(p.net)}</strong></span></div>`;
          })
          .join("")}</div>`,
      });
    }
  }

  /* ---- 3 Stays */
  type StayRow =
    | { k: "ph"; name: string; addr: string }
    | { k: "none"; name: string }
    | { k: "stay"; s: NonNullable<UnitStatement["stays"]>[number]; ess: boolean };
  const rows: StayRow[] = [];
  for (const u of units) {
    if (multi) rows.push({ k: "ph", name: u.property_name, addr: u.address });
    const ss = u.statement.stays ?? [];
    if (!ss.length && multi) rows.push({ k: "none", name: u.property_name });
    for (const s of ss) rows.push({ k: "stay", s, ess: isEssentials(u.statement.plan) });
  }
  const tot = {
    acc: T.accommodation,
    clean: T.cleaning,
    fee: units.reduce((n, u) => n + (u.statement.stays ?? []).reduce((m, s) => m + s.host_fees_cents, 0), 0),
    pay: payouts,
    mrg: units.reduce((n, u) => n + (isEssentials(u.statement.plan) ? 0 : (u.statement.stays ?? []).reduce((m, s) => m + s.mrg_cents, 0)), 0),
  };
  const missedRate = (name: string) => units.find((u) => u.property_name === name)?.statement.cleaning_rate_cents || 0;
  const stayTr = (r: StayRow, propName: string) => {
    if (r.k === "ph") return `<tr class="ph"><td colspan="8">${esc(r.name)}${r.addr ? ` · ${esc(r.addr)}` : ""}</td></tr>`;
    if (r.k === "none") return `<tr><td colspan="8" class="none">No stays this month</td></tr>`;
    const s = r.s;
    const miss = Boolean(s.cleaning_missed);
    const rate = missedRate(propName);
    return `<tr class="${miss ? "flg" : ""}"><td><b>${esc(shortDate(s.check_in))} – ${esc(shortDate(s.check_out))}</b><small>${plural(s.nights, "night")}</small></td><td>${esc(channel(s.platform))}</td><td class="cd">${esc(s.platform_id || "—")}</td><td class="n">${money(s.accommodation_cents)}</td><td class="n">${
      miss ? `<span class="mz">$0.00</span>${rate ? `<small>MRG covered ${money(rate)}</small>` : ""}` : money(s.cleaning_cents)
    }</td><td class="n">${s.host_fees_cents ? minus(s.host_fees_cents) : "$0.00"}</td><td class="n">${money(s.airbnb_payout_cents)}</td><td class="n">${r.ess ? "<small>Flat fee</small>" : money(s.mrg_cents)}</td></tr>`;
  };
  const stayCard = (r: StayRow, propName: string) => {
    if (r.k === "ph") return `<h4 class="h4">${esc(r.name)}</h4>`;
    if (r.k === "none") return `<p class="os">No stays this month</p>`;
    const s = r.s;
    const miss = Boolean(s.cleaning_missed);
    const rate = missedRate(propName);
    return `<div class="scard ${miss ? "flg" : ""}"><div class="sct"><b>${esc(shortDate(s.check_in))} – ${esc(shortDate(s.check_out))}</b><span>${esc(channel(s.platform))}</span></div><small>${plural(s.nights, "night")} · ${esc(s.platform_id || "—")}</small><dl><dt>Accommodation</dt><dd>${money(s.accommodation_cents)}</dd><dt>Cleaning fee</dt><dd>${
      miss ? `$0.00${rate ? ` · MRG covered ${money(rate)}` : ""}` : money(s.cleaning_cents)
    }</dd><dt>Platform fee</dt><dd>${s.host_fees_cents ? minus(s.host_fees_cents) : "$0.00"}</dd><dt>Payout</dt><dd>${money(s.airbnb_payout_cents)}</dd><dt>MRG fee</dt><dd>${r.ess ? "Flat fee" : money(s.mrg_cents)}</dd></dl></div>`;
  };
  const totCard = `<div class="stot"><span>Totals · match page 2</span><dl><dt>Booking revenue</dt><dd>${money(tot.acc + tot.clean)}</dd><dt>Platform fees</dt><dd>${tot.fee ? minus(tot.fee) : "$0.00"}</dd><dt>Payouts</dt><dd>${money(tot.pay)}</dd><dt>MRG fees</dt><dd>${allEssentials ? "Flat fee" : money(tot.mrg)}</dd></dl></div>`;
  const head = `<thead><tr><th>Dates</th><th>Channel</th><th>Code</th><th class="n">Accommodation</th><th class="n">Cleaning fee</th><th class="n">Platform fee</th><th class="n">Payout</th><th class="n">MRG fee</th></tr></thead>`;
  const foot = `<tfoot><tr><td colspan="3">Totals · accommodation + cleaning and MRG fee match page 2</td><td class="n">${money(tot.acc)}</td><td class="n">${money(tot.clean)}</td><td class="n">${tot.fee ? minus(tot.fee) : "$0.00"}</td><td class="n">${money(tot.pay)}</td><td class="n">${allEssentials ? "Flat fee" : money(tot.mrg)}</td></tr></tfoot>`;
  if (staysCount) {
    // Track which property each row belongs to across pages.
    let cur = units[0]?.property_name || "";
    const named = rows.map((r) => {
      if (r.k === "ph") cur = r.name;
      return { r, prop: r.k === "ph" ? r.name : cur };
    });
    const parts = chunk(named, 14);
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      // Repeat the property heading at the top of a continued page.
      const lead = multi && part[0] && part[0].r.k !== "ph" ? `<tr class="ph"><td colspan="8">${esc(part[0].prop)} (continued)</td></tr>` : "";
      const note =
        last && missed
          ? `<p class="note">Some guests weren’t charged a cleaning fee. MRG paid the cleaner ${money(missed)} and it is not billed to you.</p>`
          : "";
      pages.push({
        title: i ? "Every stay (continued)" : "Every stay",
        toc: i ? undefined : "Every stay",
        money: true,
        html: `${i ? "" : `<p class="lede">${plural(staysCount, "stay")} · ${plural(nights, "night")}. Check any stay against your Airbnb or Booking.com account using its confirmation code.</p>`}<table class="st">${head}<tbody>${lead}${part
          .map((x) => stayTr(x.r, x.prop))
          .join("")}</tbody>${last ? foot : ""}</table><div class="cards">${multi && part[0] && part[0].r.k !== "ph" ? `<h4 class="h4">${esc(part[0].prop)} (continued)</h4>` : ""}${part
          .map((x) => stayCard(x.r, x.prop))
          .join("")}${last ? totCard : ""}</div>${note}`,
      });
    });
  } else {
    pages.push({
      title: "Every stay",
      money: true,
      html: `<div class="emp"><b>No stays this month</b><span>Nothing was booked at ${units.map((u) => esc(u.property_name)).join(", ")} in ${esc(month)}.</span></div>`,
    });
  }

  /* ---- 4 Expenses */
  if (expenses.length) {
    const parts = chunk(expenses, 8);
    parts.forEach((part, i) => {
      const last = i === parts.length - 1;
      pages.push({
        title: i ? "Expenses (continued)" : "Expenses",
        toc: i ? undefined : "Expenses",
        money: true,
        html: `${i ? "" : `<p class="lede">Everything charged to you this month, with receipts.</p>`}<div class="exl">${part
          .map((e) => {
            const rc = data.receipts[e.id];
            const thumb = rc
              ? rc.image
                ? `<a class="rcp" href="${esc(rc.url)}" style="padding:0;overflow:hidden"><img src="${esc(rc.url)}" alt="Receipt" style="width:100%;height:100%;object-fit:cover"></a>`
                : `<a class="rcp" href="${esc(rc.url)}" style="text-decoration:none">${ICO.rc}<span>Receipt</span></a>`
              : `<div class="rcp" aria-label="No receipt">${ICO.rc}<span>No receipt</span></div>`;
            const what = e.label || e.category || "Expense";
            const cat = e.category ? e.category[0]!.toUpperCase() + e.category.slice(1) : "";
            return `<div class="exr">${thumb}<div class="ext"><b>${esc(what)}</b><span>${esc(shortDate(e.expense_date))}${cat ? ` · ${esc(cat)}` : ""}${multi ? ` · ${esc(e.property_name)}` : ""}${e.note ? ` · ${esc(e.note)}` : ""}</span></div><b class="n">${money(Number(e.amount_cents) || 0)}</b></div>`;
          })
          .join("")}</div>${last ? `<div class="extot"><span>Total expenses · matches page 2</span><b>${money(T.expenses)}</b></div>` : ""}`,
      });
    });
  } else {
    pages.push({
      title: "Expenses",
      money: true,
      html: `<div class="emp"><b>No expenses this month</b><span>We checked: nothing was charged to you in ${esc(month)}.</span></div>`,
    });
  }

  /* ---- TOC on page 1 */
  const toc: Array<[string, number]> = [];
  pages.forEach((p, i) => {
    if (i === 0) return;
    const t = p.toc ?? p.title;
    if (/\(continued\)$/.test(p.title) || (p.title === "By property" && toc.some(([x]) => x === "By property"))) return;
    toc.push([t, i + 1]);
  });
  pages[0]!.html = pages[0]!.html.replace(
    "<!--TOC-->",
    `<section class="toc"><h3>In this report</h3><ol>${toc.map(([t, n]) => `<li><span>${esc(t)}</span><b>${n}</b></li>`).join("")}</ol></section>`,
  );

  const N = pages.length;
  const header = (title: string, i: number) =>
    `<header class="rh"><div class="rl"><img src="${data.logo}" alt="Mandel Realty Group"><div><b>Mandel Realty Group</b><span>Monthly report</span></div></div><div class="rr"><b>${esc(st.client_name)}</b><span>${esc(st.month_title)}</span></div></header>${i ? `<h2 class="pt">${esc(title)}</h2>` : ""}`;
  const footer = (i: number, moneyPage: boolean) =>
    `<footer class="rf">${moneyPage ? `<p class="src">Figures from Airbnb and Booking.com payouts via Hospitable and MRG’s records as of ${esc(asOf)}.</p>` : ""}<div class="fl"><span>Questions? Reply to this email or call ${esc(data.phone_display)}.</span><span>Page ${i + 1} of ${N}</span></div></footer>`;
  const body = pages
    .map((p, i) => `<section class="pg" aria-label="Page ${i + 1}: ${esc(p.title)}">${header(p.title, i)}<div class="pb">${p.html}</div>${footer(i, p.money)}</section>`)
    .join("");

  const banner = tie.ok
    ? tie.warnings.length
      ? `<div class="adm warn"><b>Check before sending</b><ul>${tie.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul></div>`
      : ""
    : `<div class="adm bad"><b>Don’t send: the totals don’t tie out</b><ul>${tie.problems.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>${
        tie.warnings.length ? `<ul>${tie.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}</ul>` : ""
      }</div>`;

  const title = `MRG monthly report — ${st.client_name} — ${st.month_title}`;
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&display=swap" rel="stylesheet">
<style>
html,body{margin:0;background:#e9e9e5}
.bar{position:sticky;top:0;z-index:5;display:flex;justify-content:space-between;align-items:center;gap:12px;padding:10px 16px;background:#fff;border-bottom:1px solid #e6e6e3;font:500 13px 'Plus Jakarta Sans',system-ui,sans-serif;color:#3f3f46}
.bar b{color:#18181b}.bar button{height:34px;padding:0 14px;border:0;border-radius:10px;background:#18181b;color:#fff;font:600 13px 'Plus Jakarta Sans',system-ui,sans-serif;cursor:pointer}
.adm{max-width:816px;margin:16px auto 0;padding:12px 16px;border-radius:12px;font:13px/1.5 'Plus Jakarta Sans',system-ui,sans-serif}.adm ul{margin:6px 0 0;padding-left:18px}
.adm.bad{background:#fef2f2;color:#991b1b;box-shadow:inset 0 0 0 1px #fecaca}.adm.warn{background:#fffbeb;color:#92400e;box-shadow:inset 0 0 0 1px #fde68a}
.wrap{display:flex;flex-direction:column;align-items:center;gap:18px;padding:18px 0 40px}
.wrap .pg{box-shadow:0 1px 3px rgba(0,0,0,.08),0 8px 24px rgba(0,0,0,.06)}
.rep.ph .wrap{gap:0;padding:0}.rep.ph .wrap .pg{box-shadow:none}
${REPORT_CSS}
@page{size:letter portrait;margin:0}
@media print{html,body{background:#fff}.bar,.adm{display:none!important}.wrap{display:block;padding:0}.wrap .pg{box-shadow:none;break-after:page;page-break-after:always}.wrap .pg:last-child{break-after:auto;page-break-after:auto}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
</style></head><body>
<div class="bar"><span><b>${esc(st.client_name)}</b> · ${esc(st.month_title)} · ${N} pages · preview only, nothing is sent from here</span><button type="button" onclick="window.print()">Print or save PDF</button></div>
${banner}
<div class="rep" id="rep"><div class="wrap">${body}</div></div>
<div class="adm bad" id="ovf" style="display:none"><b>Don’t send: page <span></span> is cut off</b><ul><li>Some rows don’t fit on the page, so the owner wouldn’t see them. This report needs a fix before it goes out.</li></ul></div>
<script>(function(){var r=document.getElementById('rep');function chk(){if(r.classList.contains('ph'))return;var bad=[];document.querySelectorAll('.pg').forEach(function(p,i){var b=p.querySelector('.pb');if(b&&b.scrollHeight>b.clientHeight+1)bad.push(i+1)});var o=document.getElementById('ovf');o.style.display=bad.length?'block':'none';o.querySelector('span').textContent=bad.join(', ')}(document.fonts&&document.fonts.ready||Promise.resolve()).then(chk);function f(){r.classList.toggle('ph',window.innerWidth<840)}f();window.addEventListener('resize',f);window.addEventListener('beforeprint',function(){r.classList.remove('ph')});window.addEventListener('afterprint',f);})();</script>
</body></html>`;
  return { html, tie, pages: N };
}
