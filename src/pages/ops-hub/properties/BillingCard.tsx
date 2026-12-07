/**
 * Billing terms card (approved design: "Billing terms card.html", Growth Partnership Agreement).
 * Agreement, plan + rates (versioned), monthly benchmarks, cleaning, Launch Package, HST and collection,
 * a live preview of this month from Hospitable, save with an effective date, and history.
 * Rates are stored as charged: Launch option C (no upfront) adds 2 points, shown with a "+2 pts" tag.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { pmGet, pmPost, type PropertyDetail } from "../../clients/api";
import type { MonthStatement } from "../../clients/EarningsPanel";
import { formatRateHistoryRange } from "../../clients/format";
import { errMsg } from "./propertyBits";
import "./billingTerms.css";

type PlanKey =
  | "standard"
  | "full_service"
  | "aligned_growth"
  | "confidence_partner"
  | "managed_essentials"
  | "custom";
const PLANS: {
  key: PlanKey;
  label: string;
  c?: number;
  up?: number;
  above?: number;
}[] = [
  { key: "standard", label: "Standard 20%", c: 20 },
  { key: "full_service", label: "Full Service 25%", c: 25 },
  { key: "aligned_growth", label: "Aligned Growth", up: 10, above: 35 },
  { key: "confidence_partner", label: "Confidence Partner", up: 5, above: 45 },
  { key: "managed_essentials", label: "Managed Essentials" },
  { key: "custom", label: "Custom" },
];
const isGrowth = (p: string) =>
  p === "aligned_growth" || p === "confidence_partner";
const ESS_TIERS: Record<"book" | "optimize", [string, number]> = {
  book: ["Message & Book", 199],
  optimize: ["Message & Optimize", 349],
};
/** MRG invests up to $5,000 in the Furniture Investment Program. */
const FIP_CAP = 5000;
const planLabel = (p: string | undefined) =>
  PLANS.find((x) => x.key === p)?.label ?? "Standard 20%";

const SIZES: [string, string, number][] = [
  ["1", "Studio/1 bed", 349],
  ["2", "2 bed", 399],
  ["3", "3 bed", 499],
  ["4", "4 bed", 549],
  ["5", "5+ bed", 799],
];
type How = "A" | "B" | "C" | "D" | "";
const HOW_DB: Record<
  Exclude<How, "">,
  NonNullable<PropertyDetail["launch_payment"]>
> = {
  A: "at_signing",
  B: "first_invoice",
  C: "no_upfront",
  D: "installments",
};
const DB_HOW: Record<string, How> = {
  at_signing: "A",
  first_invoice: "B",
  no_upfront: "C",
  installments: "D",
};

const MN = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const MLONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const SRC_LABEL: Record<string, string> = {
  last_year: "Past years",
  market: "Market",
  edited: "Edited",
};

type BenchmarkRow = {
  year: number;
  month: number;
  amount_cents: number | null;
  source: string;
  blocked_nights: number;
};
type YearGrid = { bm: (number | null)[]; src: string[]; blk: number[] };

type T = {
  start: string;
  term: string;
  pm: "auto" | "inv";
  plan: PlanKey;
  /** Base rates, before Launch option C's +2 points. */
  c: string;
  up: string;
  above: string;
  fb: "nightly" | "nightly_minus_host_fee";
  cfee: "mrg" | "host";
  cpay: "mrg" | "host";
  rate: string;
  hm: "cohost" | "invoice";
  hst: string;
  sz: string;
  extra: number;
  how: How;
  paidOn: string;
  eff: string;
  year: string;
  grid: Record<string, YearGrid>;
  /** Managed Essentials. */
  tier: "book" | "optimize";
  commit: "monthly" | "12";
  payby: "pad" | "card";
  /** Furniture Investment Program. */
  fip: boolean;
  fCost: string;
  fd: "essential" | "signature" | "";
  fPlan: boolean;
  fPaid: string;
  fStart: string;
};

const num = (v: unknown): number | null => {
  const x = parseFloat(String(v ?? "").replace(/[^0-9.]/g, ""));
  return Number.isNaN(x) ? null : x;
};
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const fmt2 = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const pctS = (n: number) => String(Math.round(n * 100) / 100);
const pd = (v: string) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || "");
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
};
const fd = (d: Date | null) =>
  d ? `${MN[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}` : "";
const dim = (y: number, i: number) => new Date(y, i + 1, 0).getDate();
const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const emptyYear = (): YearGrid => ({
  bm: Array(12).fill(null),
  src: Array(12).fill(""),
  blk: Array(12).fill(0),
});

function gridFrom(rows: BenchmarkRow[]): Record<string, YearGrid> {
  const g: Record<string, YearGrid> = {};
  for (const r of rows) {
    const y = String(r.year);
    g[y] ??= emptyYear();
    g[y].bm[r.month - 1] = r.amount_cents == null ? null : r.amount_cents / 100;
    g[y].src[r.month - 1] =
      r.amount_cents == null ? "" : (SRC_LABEL[r.source] ?? "Edited");
    g[y].blk[r.month - 1] = r.blocked_nights || 0;
  }
  return g;
}

function termsFrom(p: PropertyDetail, rows: BenchmarkRow[]): T {
  const now = new Date();
  const cur = p.current_term;
  const how: How = DB_HOW[p.launch_payment ?? ""] ?? "";
  const bump = how === "C" ? 2 : 0;
  const rate = cur ? cur.rate_bps / 100 : 20;
  const plan: PlanKey = (
    PLANS.some((x) => x.key === cur?.plan)
      ? cur?.plan
      : rate === 25
        ? "full_service"
        : rate === 20
          ? "standard"
          : "custom"
  ) as PlanKey;
  const growth = isGrowth(plan);
  const extra = p.launch_extra_rooms ?? 0;
  // Stored as charged: a 24-month term takes 30% off the Launch Package.
  const off = (p.agreement_term_months ?? 12) === 24 ? 0.7 : 1;
  const pkg =
    p.launch_package_cents != null
      ? Math.round(p.launch_package_cents / off) / 100 - 20 * extra
      : null;
  return {
    start: p.agreement_start ?? "",
    term: String(p.agreement_term_months ?? 12),
    pm: p.payment_method === "invoice" ? "inv" : "auto",
    plan,
    c: pctS(growth ? 20 : rate - bump),
    up: pctS(growth ? rate - bump : (PLANS[2].up as number)),
    above: pctS(
      growth && cur?.above_bps != null
        ? cur.above_bps / 100 - bump
        : (PLANS[2].above as number),
    ),
    fb:
      p.commission_base_mode === "nightly"
        ? "nightly"
        : "nightly_minus_host_fee",
    cfee: p.cleaning_fee_keeper === "host" ? "host" : "mrg",
    cpay: p.cleaning_paid_by === "host" ? "host" : "mrg",
    rate: p.cleaning_rate_cents ? String(p.cleaning_rate_cents / 100) : "",
    hm: p.hst_mode === "invoice" ? "invoice" : "cohost",
    hst: pctS((p.hst_bps ?? 300) / 100),
    sz: SIZES.find((s) => s[2] === pkg)?.[0] ?? "",
    extra,
    how,
    paidOn: p.launch_paid_on ?? "",
    eff: iso(new Date(now.getFullYear(), now.getMonth(), 1)),
    year: String(now.getFullYear()),
    grid: gridFrom(rows),
    tier: p.ess_tier === "optimize" ? "optimize" : "book",
    commit: p.ess_commitment === "12" ? "12" : "monthly",
    payby: p.ess_pay_by === "card" ? "card" : "pad",
    fip: Boolean(p.fip_on),
    fCost:
      p.fip_furniture_cost_cents != null
        ? String(p.fip_furniture_cost_cents / 100)
        : "",
    fd: p.fip_design_package ?? "",
    fPlan: Boolean(p.fip_floor_plan),
    fPaid: p.fip_design_paid_on ?? "",
    fStart: p.fip_start ?? "",
  };
}

/** Terms came from a signed contract and nobody has confirmed them yet. */
const contractPending = (p: PropertyDetail) =>
  Boolean(p.billing_contract_id) && !p.billing_confirmed_at;

/** Effective (charged) rates in bps for the term. */
function effRates(t: T) {
  if (t.plan === "managed_essentials")
    return { rate_bps: 0, above_bps: null as number | null };
  const bump = t.how === "C" ? 2 : 0;
  const growth = isGrowth(t.plan);
  return {
    rate_bps: Math.round(((num(growth ? t.up : t.c) ?? 0) + bump) * 100),
    above_bps: growth ? Math.round(((num(t.above) ?? 0) + bump) * 100) : null,
  };
}

function Seg<V extends string>({
  value,
  options,
  onPick,
  locked,
  cls = "bt-fit",
}: {
  value: V;
  options: [V, string][];
  onPick: (v: V) => void;
  locked: boolean;
  cls?: string;
}) {
  return (
    <div className={`bt-seg ${locked ? "bt-lk" : ""} ${cls}`} role="group">
      {options.map(([v, l]) => (
        <button
          key={v}
          type="button"
          className={value === v ? "bt-on" : ""}
          aria-pressed={value === v}
          disabled={locked}
          onClick={() => onPick(v)}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

const Warn = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
    style={{ flex: "none", marginTop: 1 }}
  >
    <path d="M12 9v4" />
    <path d="M12 17h.01" />
    <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
  </svg>
);

export function BillingCard({
  property,
  phone,
  onSaved,
  onToast,
}: {
  property: PropertyDetail;
  phone?: boolean;
  onSaved: (p: PropertyDetail) => void;
  onToast: (msg: string) => void;
}) {
  const hasTerm = property.current_term != null;
  const linked = Boolean(property.hospitable_property_id);
  const [rows, setRows] = useState<BenchmarkRow[]>([]);
  const [t, setT] = useState<T>(() => termsFrom(property, []));
  const [saved, setSaved] = useState<T>(() => termsFrom(property, []));
  const [locked, setLocked] = useState(hasTerm && !contractPending(property));
  const [upg, setUpg] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [seedNote, setSeedNote] = useState("");
  const [stmt, setStmt] = useState<MonthStatement | null>(null);
  const [stmtErr, setStmtErr] = useState("");

  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;

  const reset = useCallback((p: PropertyDetail, r: BenchmarkRow[]) => {
    const x = termsFrom(p, r);
    setT(x);
    setSaved(x);
    setLocked(p.current_term != null && !contractPending(p));
    setSeedNote("");
    setUpg(false);
  }, []);

  const syncKey = [
    property.id,
    (property as { updated_at?: string }).updated_at ?? "",
    property.current_term?.id ?? "",
    property.terms.length,
    property.payment_method ?? "",
    property.launch_payment ?? "",
    property.cleaning_paid_by ?? "",
    property.cleaning_rate_cents ?? "",
    property.hst_mode,
    property.hst_bps,
    property.commission_base_mode,
    property.cleaning_fee_keeper,
    property.agreement_start ?? "",
    property.billing_contract_id ?? "",
    property.billing_confirmed_at ?? "",
    property.ess_tier ?? "",
    property.ess_commitment ?? "",
    property.fip_on ? 1 : 0,
    property.fip_furniture_cost_cents ?? "",
    property.fip_start ?? "",
  ].join("|");

  useEffect(() => {
    let live = true;
    setErr("");
    pmGet<{ benchmarks: BenchmarkRow[] }>("properties", {
      id: property.id,
      billing: "1",
    })
      .then((d) => {
        if (!live) return;
        setRows(d.benchmarks ?? []);
        reset(property, d.benchmarks ?? []);
      })
      .catch((e) => {
        if (!live) return;
        reset(property, []);
        setErr(errMsg(e, "Could not load benchmarks."));
      });
    return () => {
      live = false;
    };
  }, [syncKey]); // eslint-disable-line react-hooks/exhaustive-deps -- reload when the saved property changes

  useEffect(() => {
    if (!linked) return;
    let live = true;
    setStmtErr("");
    pmGet<{ statement: MonthStatement }>("earnings", {
      property_id: property.id,
      month: ym,
    })
      .then((d) => live && setStmt(d.statement))
      .catch(
        (e) => live && setStmtErr(errMsg(e, "Could not load this month.")),
      );
    return () => {
      live = false;
    };
  }, [property.id, linked, ym]);

  /** Pull bookings from Hospitable now (the daily sync runs at 3 AM). */
  const [pulling, setPulling] = useState(false);
  const refreshNow = async () => {
    setPulling(true);
    setStmtErr("");
    try {
      const d = await pmPost<{ statement: MonthStatement | null }>("earnings", {
        op: "sync",
        property_id: property.id,
        month: ym,
        lookback: true,
      });
      if (d.statement && d.statement.year_month === ym) setStmt(d.statement);
      else {
        const g = await pmGet<{ statement: MonthStatement }>("earnings", {
          property_id: property.id,
          month: ym,
        });
        setStmt(g.statement);
      }
      onToast("Bookings refreshed from Hospitable");
    } catch (e) {
      setStmtErr(errMsg(e, "Refresh failed."));
    } finally {
      setPulling(false);
    }
  };

  const set = <K extends keyof T>(k: K, v: T[K]) =>
    setT((s) => ({ ...s, [k]: v }));
  const setGrid = (fn: (g: YearGrid) => YearGrid) =>
    setT((s) => ({
      ...s,
      grid: {
        ...s.grid,
        [s.year]: fn(structuredClone(s.grid[s.year] ?? emptyYear())),
      },
    }));

  const L = locked || busy;
  const growth = isGrowth(t.plan);
  const bump = t.how === "C" ? 2 : 0;
  const up = (num(t.up) ?? 0) + bump;
  const ab = (num(t.above) ?? 0) + bump;
  const c = (num(t.c) ?? 0) + bump;
  const lower = growth ? up : c;
  const auto = t.pm === "auto";
  const rate = num(t.rate) ?? 0;
  const hst = num(t.hst) ?? 0;
  const yNum = Number(t.year);
  const yg = t.grid[t.year] ?? emptyYear();
  const termNum = Math.round(num(t.term) ?? 0);
  const launchFull =
    (SIZES.find((s) => s[0] === t.sz)?.[2] ?? 0) + 20 * t.extra;
  // Schedule L: a 24-month term takes 30% off the Launch Package.
  const launch =
    termNum === 24 ? Math.round(launchFull * 70) / 100 : launchFull;
  const launchS = Number.isInteger(launch) ? fmt(launch) : fmt2(launch);
  const ess = t.plan === "managed_essentials";
  const pending = contractPending(property);
  const hasC = Boolean(property.billing_contract_id);
  const CTag = () => (hasC ? <span className="bt-ctag">Contract</span> : null);
  const Confirm = () =>
    pending ? <span className="bt-ctag bt-camb">Confirm</span> : null;

  const dirty =
    JSON.stringify(t) !== JSON.stringify({ ...saved, year: t.year });

  /* ---------- this month preview ---------- */
  const preview = useMemo(() => {
    if (!stmt) return null;
    const cents =
      stmt.commission_base_mode === t.fb
        ? stmt.commission_base_cents
        : t.fb === "nightly"
          ? (stmt.nightly_total_cents ?? stmt.commission_base_cents)
          : (stmt.nightly_total_cents ?? 0) -
            (stmt.airbnb_host_fees_cents ?? 0);
    const REV = Math.max(0, cents) / 100;
    const TURNS = stmt.cleaning_turnovers || 0;
    const mi = now.getMonth();
    const g = t.grid[String(now.getFullYear())];
    const B0 = g?.bm[mi] ?? null;
    const days = dim(now.getFullYear(), mi);
    const dB = Math.min(g?.blk[mi] ?? 0, days);
    const B = B0 == null ? null : (B0 * (days - dB)) / days;
    let base = 0;
    let gfee = 0;
    if (growth) {
      if (B != null) {
        base = (up / 100) * Math.min(REV, B);
        gfee = (ab / 100) * Math.max(0, REV - B);
      } else base = (up / 100) * REV;
    } else base = (c / 100) * REV;
    const clean = t.cpay === "mrg" && t.cfee === "host" ? rate * TURNS : 0;
    // Same HST rules as the month statement: cohost = HST % of the booking base, in the payout; invoice = HST % of MRG's fees.
    const hstA =
      t.hm === "cohost"
        ? (hst / 100) * REV
        : (hst / 100) * (base + gfee + clean);
    const wh = auto ? (lower / 100) * REV + (t.hm === "cohost" ? hstA : 0) : 0;
    const bal = base + gfee + clean + hstA - wh;
    const lines: { label: string; sub: string; val: string }[] = [
      {
        label: "Base fee",
        sub: growth
          ? B != null
            ? `${pctS(up)}% of $${fmt(Math.min(REV, B))}`
            : `${pctS(up)}% of $${fmt(REV)}`
          : `${pctS(c)}% of $${fmt(REV)}`,
        val: "$" + fmt2(base),
      },
    ];
    if (growth)
      lines.push({
        label: "Growth fee",
        sub:
          B != null
            ? `${pctS(ab)}% of $${fmt(Math.max(0, REV - B))} above benchmark`
            : "No benchmark set",
        val: "$" + fmt2(gfee),
      });
    lines.push({
      label: "Cleaning to bill",
      sub: clean
        ? `${TURNS} turnover${TURNS === 1 ? "" : "s"} × $${fmt(rate)}`
        : "Nothing to bill",
      val: "$" + fmt2(clean),
    });
    lines.push({
      label: `HST (${pctS(hst)}%)`,
      sub: t.hm === "cohost" ? "Added to co-host payout" : "Added to invoice",
      val: "$" + fmt2(hstA),
    });
    if (auto)
      lines.push({
        label: `Co-host payout at ${pctS(lower)}% (lower rate)`,
        sub:
          t.hm === "cohost"
            ? "Already withheld by Airbnb, with HST"
            : "Already withheld by Airbnb",
        val: "−$" + fmt2(wh),
      });
    const over = B != null && REV > B;
    const pct = B ? (REV / B) * 100 : 0;
    return {
      REV,
      B,
      dB,
      lines,
      bal,
      over,
      pct,
      barA: over && B ? (B / REV) * 100 : Math.min(100, pct),
      barB: over && B ? ((REV - B) / REV) * 100 : 0,
    };
  }, [stmt, t, growth, up, ab, c, lower, auto, rate, hst]); // eslint-disable-line react-hooks/exhaustive-deps

  const essPreview = useMemo(() => {
    if (!ess) return null;
    const [name, fee] = ESS_TIERS[t.tier];
    const disc = t.commit === "12" ? Math.round(fee * 5) / 100 : 0;
    const h = Math.round(hst * (fee - disc)) / 100;
    const lines = [
      { label: "Flat fee", sub: `${name} · per month`, val: "$" + fmt2(fee) },
    ];
    if (disc)
      lines.push({
        label: "12-month discount",
        sub: "5% off",
        val: "−$" + fmt2(disc),
      });
    lines.push({
      label: `HST (${pctS(hst)}%)`,
      sub: "On the fee after discount",
      val: "$" + fmt2(h),
    });
    return { lines, total: fee - disc + h };
  }, [ess, t.tier, t.commit, hst]);

  /* Furniture Investment Program: buyout = MRG share × months remaining ÷ 24. */
  const fipMonths = (() => {
    const d = pd(t.fStart);
    if (!d) return 0;
    let m =
      (now.getFullYear() - d.getFullYear()) * 12 +
      now.getMonth() -
      d.getMonth();
    if (now.getDate() < d.getDate()) m -= 1;
    return Math.max(0, Math.min(24, m));
  })();
  const fC = num(t.fCost) ?? 0;
  const fMRG = Math.min(fC, FIP_CAP);
  const fTop = Math.max(0, fC - FIP_CAP);
  const fRem = 24 - fipMonths;
  const buy = (fMRG * fRem) / 24;
  const fDes = t.fd
    ? (t.fd === "signature" ? 499 : 299) - (t.fPlan ? 50 : 0)
    : null;
  const fipBad = t.plan !== "full_service" || termNum !== 24;
  const fStartD = pd(t.fStart);
  const ownS = fStartD
    ? fd(
        new Date(
          fStartD.getFullYear(),
          fStartD.getMonth() + 24,
          fStartD.getDate(),
        ),
      )
    : "";
  const nextCycle = fd(new Date(now.getFullYear(), now.getMonth() + 1, 1));

  const viewContract = async () => {
    const id = property.billing_contract_id;
    if (!id) return;
    try {
      const d = await pmGet<{ url: string }>("contract_url", { id });
      window.open(d.url, "_blank", "noopener");
    } catch (e) {
      setErr(errMsg(e, "Could not open the contract."));
    }
  };

  /* ---------- actions ---------- */
  const pickPlan = (k: PlanKey) => {
    const p = PLANS.find((x) => x.key === k)!;
    setT((s) => ({
      ...s,
      plan: k,
      ...(p.c != null ? { c: String(p.c) } : {}),
      ...(p.up != null ? { up: String(p.up), above: String(p.above) } : {}),
      // Managed Essentials is invoiced in advance with 13% HST on the fee; nothing is withheld from payouts.
      ...(k === "managed_essentials"
        ? { pm: "inv" as const, hm: "invoice" as const, hst: "13" }
        : {}),
    }));
  };

  const seed = async (source: "last_year" | "market") => {
    setBusy(true);
    setErr("");
    try {
      const d = await pmPost<{ amounts: (number | null)[]; note: string }>(
        "properties",
        {
          op: "seed_benchmarks",
          property_id: property.id,
          year: yNum,
          source,
        },
      );
      setGrid((g) => ({
        ...g,
        bm: d.amounts.map((a) => (a == null ? null : a / 100)),
        src: d.amounts.map((a) => (a == null ? "" : SRC_LABEL[source])),
      }));
      setSeedNote(d.note);
    } catch (e) {
      setErr(errMsg(e, "Could not seed the benchmarks."));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    const term = num(t.term);
    if (!term || term < 1) return setErr("Term must be at least 1 month.");
    if (hst < 0 || hst > 20) return setErr("HST must be between 0% and 20%.");
    const r = effRates(t);
    if (
      r.rate_bps < 0 ||
      r.rate_bps > 10000 ||
      (r.above_bps != null && r.above_bps > 10000)
    )
      return setErr("Rates must be between 0% and 100%.");
    if (!pd(t.eff)) return setErr("Pick an effective date.");
    if (t.start && !pd(t.start))
      return setErr("Start date isn’t a valid date.");
    if (t.fPaid && !pd(t.fPaid))
      return setErr("Design package paid on isn’t a valid date.");
    const cur = property.current_term;
    const termChanged =
      !cur ||
      (cur.plan ?? "standard") !== t.plan ||
      cur.rate_bps !== r.rate_bps ||
      (cur.above_bps ?? null) !== r.above_bps;
    // Only send benchmark months that changed.
    const before = gridFrom(rows);
    const bench: BenchmarkRow[] = [];
    for (const [y, g] of Object.entries(t.grid)) {
      const b = before[y] ?? emptyYear();
      for (let i = 0; i < 12; i++) {
        if (
          g.bm[i] !== b.bm[i] ||
          g.blk[i] !== b.blk[i] ||
          g.src[i] !== b.src[i]
        ) {
          const src =
            Object.entries(SRC_LABEL).find(([, l]) => l === g.src[i])?.[0] ??
            "edited";
          bench.push({
            year: Number(y),
            month: i + 1,
            amount_cents: g.bm[i] == null ? null : Math.round(g.bm[i]! * 100),
            source: src,
            blocked_nights: g.blk[i] || 0,
          });
        }
      }
    }
    setBusy(true);
    setErr("");
    try {
      const d = await pmPost<{
        property: PropertyDetail;
        benchmarks: BenchmarkRow[];
      }>("properties", {
        op: "save_billing",
        property_id: property.id,
        term: termChanged
          ? { plan: t.plan, ...r, effective_from: t.eff }
          : null,
        commission_base_mode: t.fb,
        cleaning_fee_keeper: t.cfee,
        cleaning_paid_by: t.cpay,
        cleaning_rate_cents: Math.round(rate * 100),
        hst_mode: t.hm,
        hst_bps: Math.round(hst * 100),
        cohost_payout_bps: auto && !ess ? r.rate_bps : 0,
        payment_method: auto && !ess ? "auto_deduction" : "invoice",
        agreement_start: t.start || null,
        agreement_term_months: Math.round(term),
        launch_package_cents: t.sz && !ess ? Math.round(launch * 100) : null,
        launch_extra_rooms: t.extra,
        launch_payment: t.how ? HOW_DB[t.how] : null,
        launch_paid_on: t.how && t.how !== "C" && t.paidOn ? t.paidOn : null,
        benchmarks: bench,
        ess_tier: ess ? t.tier : null,
        ess_commitment: ess ? t.commit : null,
        ess_pay_by: ess ? t.payby : null,
        fip_on: t.fip,
        fip_furniture_cost_cents: t.fCost.trim()
          ? Math.round((num(t.fCost) ?? 0) * 100)
          : null,
        fip_design_package: t.fd || null,
        fip_floor_plan: t.fPlan,
        fip_design_paid_on: t.fPaid || null,
        fip_start: t.fStart || null,
        confirm_contract: pending,
      });
      setRows(d.benchmarks ?? []);
      reset(d.property, d.benchmarks ?? []);
      onSaved(d.property);
      onToast(pending ? "Billing terms confirmed" : "Billing terms saved");
    } catch (e) {
      setErr(errMsg(e, "Save failed."));
    } finally {
      setBusy(false);
    }
  };

  /* ---------- derived view values ---------- */
  const startD = pd(t.start);
  const termN = Math.round(num(t.term) ?? 0);
  const endS = startD
    ? fd(
        new Date(
          startD.getFullYear(),
          startD.getMonth() + termN,
          startD.getDate() - 1,
        ),
      )
    : "";
  const exitS = startD
    ? fd(
        new Date(
          startD.getFullYear(),
          startD.getMonth(),
          startD.getDate() + 180,
        ),
      )
    : "";
  const nsList = growth ? MN.filter((_, i) => yg.bm[i] == null) : [];
  const cnt = (w: string) =>
    yg.src.filter((s, i) => yg.bm[i] != null && s === w).length;
  const years = Array.from(
    new Set([
      now.getFullYear() - 1,
      now.getFullYear(),
      now.getFullYear() + 1,
      ...(startD ? [startD.getFullYear(), startD.getFullYear() + 1] : []),
      ...Object.keys(t.grid).map(Number),
    ]),
  ).sort();
  const hist = property.terms.map((h) => {
    const g = isGrowth(h.plan ?? "");
    const title =
      h.plan === "managed_essentials"
        ? "Managed Essentials"
        : g
          ? `${planLabel(h.plan)} · ${pctS(h.rate_bps / 100)}% / ${pctS((h.above_bps ?? 0) / 100)}%`
          : (h.plan ?? "standard") === "standard" && h.rate_bps === 2000
            ? "Standard 20%"
            : h.plan === "full_service" && h.rate_bps === 2500
              ? "Full Service 25%"
              : `${h.plan === "standard" || h.plan === "full_service" ? planLabel(h.plan) : "Custom"} · ${pctS(h.rate_bps / 100)}%`;
    return {
      id: h.id,
      t: title,
      r: formatRateHistoryRange(h.effective_from, h.effective_to),
      cur: h.id === property.current_term?.id,
    };
  });

  return (
    <div className={`btx${phone ? " ph" : ""}`}>
      <section className="bt-card" aria-labelledby="bt-h">
        <div className="bt-chead">
          <div>
            <h2 id="bt-h">Billing terms</h2>
            <p>
              How MRG earns from this property and what we may need to bill the
              owner.
            </p>
          </div>
          <div className="bt-hact">
            {locked ? (
              <>
                <span className="bt-pill">
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <rect x="4" y="11" width="16" height="10" rx="2" />
                    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
                  </svg>
                  Locked
                </span>
                <button
                  type="button"
                  className="bt-btn"
                  onClick={() => setLocked(false)}
                >
                  Change
                </button>
              </>
            ) : (
              <>
                <span className="bt-pill bt-edit">
                  <i className="bt-dot" />
                  Editing
                </span>
                {hasTerm ? (
                  <button
                    type="button"
                    className="bt-btn"
                    disabled={busy}
                    onClick={() => {
                      setT(saved);
                      setLocked(true);
                      setErr("");
                      setSeedNote("");
                    }}
                  >
                    Cancel
                  </button>
                ) : null}
              </>
            )}
          </div>
        </div>

        {hasC ? (
          <div className={`bt-cn${pending ? " bt-wn" : ""}`}>
            {pending ? (
              <Warn />
            ) : (
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                style={{ flex: "none" }}
              >
                <path d="M20 6 9 17l-5-5" />
              </svg>
            )}
            <span>
              {pending
                ? `Filled from the ${property.billing_contract_label || "signed contract"}${
                    property.billing_contract_signed_on
                      ? ` signed ${fd(pd(property.billing_contract_signed_on))}`
                      : ""
                  } · check before going live`
                : `Matches signed contract · confirmed by ${property.billing_confirmed_by || "Admin"}${
                    property.billing_confirmed_at
                      ? `, ${MN[new Date(property.billing_confirmed_at).getMonth()]} ${new Date(property.billing_confirmed_at).getDate()}`
                      : ""
                  }`}
            </span>
            {property.billing_contract_id !== "crm" ? (
              <button
                type="button"
                className="bt-lnk"
                onClick={() => void viewContract()}
              >
                View contract
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="bt-cbody">
          <div className="bt-left">
            {/* Agreement */}
            <div className="bt-sec">
              <p className="bt-k">Agreement</p>
              <div className="bt-row2">
                <div className="bt-f">
                  <label htmlFor="ag-s">
                    Start date
                    <CTag />
                  </label>
                  <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                    <input
                      id="ag-s"
                      type="date"
                      value={t.start}
                      readOnly={L}
                      onChange={(e) => set("start", e.target.value)}
                    />
                  </div>
                </div>
                {!ess ? (
                  <div className="bt-f">
                    <label htmlFor="ag-t">
                      Term
                      <CTag />
                    </label>
                    <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                      <input
                        id="ag-t"
                        inputMode="numeric"
                        value={t.term}
                        readOnly={L}
                        onChange={(e) => set("term", e.target.value)}
                      />
                      <span>months</span>
                    </div>
                  </div>
                ) : (
                  <div />
                )}
              </div>
              {ess ? (
                <div className="bt-ro">
                  <span>
                    {t.commit === "12"
                      ? `12-month commitment${startD ? ` · ends ${fd(new Date(startD.getFullYear(), startD.getMonth() + 12, startD.getDate() - 1))}` : ""}`
                      : "Monthly · cancel anytime with 30 days’ notice"}
                  </span>
                </div>
              ) : endS ? (
                <>
                  <div className="bt-ro">
                    <span>
                      Ends <b>{endS}</b> · then month-to-month
                    </span>
                  </div>
                  <div className="bt-ro" style={{ paddingTop: 4 }}>
                    <span>
                      Early exit: <b>$999</b> until {exitS}, then <b>$499</b>.
                    </span>
                  </div>
                </>
              ) : (
                <p className="bt-help">
                  Add the start date from the signed agreement.
                </p>
              )}
              {!ess ? (
                <>
                  <p className="bt-lab">
                    Payment method
                    <Confirm />
                  </p>
                  <Seg
                    value={t.pm}
                    locked={L}
                    onPick={(v) => set("pm", v)}
                    options={[
                      ["auto", "Automatic deduction"],
                      ["inv", "Monthly invoice"],
                    ]}
                  />
                  <p className="bt-help">
                    {auto
                      ? "Airbnb pays MRG the lower rate from each payout. Anything above the benchmark is invoiced at month end; overpayment is credited."
                      : "One invoice a month, due in 7 days."}
                  </p>
                </>
              ) : null}
            </div>

            {/* Plan */}
            <div className="bt-sec">
              <p className="bt-k">
                <span>
                  Plan
                  <CTag />
                </span>
              </p>
              <Seg
                value={t.plan}
                locked={L}
                onPick={pickPlan}
                cls=""
                options={PLANS.map((p) => [p.key, p.label])}
              />
              <p className="bt-sum">
                {ess
                  ? `Flat ${ESS_TIERS[t.tier][0]} fee of $${ESS_TIERS[t.tier][1]} a month, plus HST.`
                  : growth
                    ? `${pctS(up)}% of revenue up to the monthly benchmark, ${pctS(ab)}% above it.`
                    : `${pctS(c)}% of revenue every month.`}
              </p>
              {ess && hasTerm ? (
                <>
                  <div className="bt-seeds">
                    <button
                      type="button"
                      className="bt-btn bt-q"
                      disabled={busy}
                      onClick={() => {
                        setUpg(true);
                        setLocked(false);
                        set(
                          "eff",
                          iso(
                            new Date(now.getFullYear(), now.getMonth() + 1, 1),
                          ),
                        );
                      }}
                    >
                      Upgrade plan
                    </button>
                  </div>
                  <p className="bt-help" style={{ marginTop: 2 }}>
                    {upg
                      ? `Pick the new plan above. It starts next billing cycle, ${nextCycle}.`
                      : `The new plan starts next billing cycle, ${nextCycle}.`}
                  </p>
                </>
              ) : null}
            </div>

            {/* Rates */}
            <div className="bt-sec">
              <p className="bt-k">Rates</p>
              {ess ? (
                <>
                  <p className="bt-lab" style={{ marginTop: 0 }}>
                    Tier
                  </p>
                  <Seg
                    value={t.tier}
                    locked={L}
                    onPick={(v) => set("tier", v)}
                    options={[
                      ["book", "Message & Book $199/mo"],
                      ["optimize", "Message & Optimize $349/mo"],
                    ]}
                  />
                  <p className="bt-help">Per month, plus HST.</p>
                  <p className="bt-lab">Commitment</p>
                  <Seg
                    value={t.commit}
                    locked={L}
                    onPick={(v) => set("commit", v)}
                    options={[
                      ["monthly", "Monthly"],
                      ["12", "12-month"],
                    ]}
                  />
                  <p className="bt-help">
                    {t.commit === "12"
                      ? "5% off, financed via Klarna. No refunds."
                      : "Cancel anytime with 30 days’ notice."}
                  </p>
                  <p className="bt-lab">Billed monthly in advance by</p>
                  <Seg
                    value={t.payby}
                    locked={L}
                    onPick={(v) => set("payby", v)}
                    options={[
                      ["pad", "Pre-authorized payment"],
                      ["card", "Credit card"],
                    ]}
                  />
                </>
              ) : growth ? (
                <div className="bt-row2">
                  <div className="bt-f">
                    <label htmlFor="r-up">
                      Up to benchmark
                      <CTag />
                      {bump ? <span className="bt-pts">+2 pts</span> : null}
                    </label>
                    <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                      <input
                        id="r-up"
                        inputMode="decimal"
                        value={pctS(up)}
                        readOnly={L}
                        onChange={(e) =>
                          set("up", pctS((num(e.target.value) ?? 0) - bump))
                        }
                      />
                      <span>%</span>
                    </div>
                  </div>
                  <div className="bt-f">
                    <label htmlFor="r-ab">
                      Above benchmark
                      <CTag />
                      {bump ? <span className="bt-pts">+2 pts</span> : null}
                    </label>
                    <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                      <input
                        id="r-ab"
                        inputMode="decimal"
                        value={pctS(ab)}
                        readOnly={L}
                        onChange={(e) =>
                          set("above", pctS((num(e.target.value) ?? 0) - bump))
                        }
                      />
                      <span>%</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="bt-row2">
                  <div className="bt-f">
                    <label htmlFor="r-c">
                      Commission
                      <CTag />
                      {bump ? <span className="bt-pts">+2 pts</span> : null}
                    </label>
                    <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                      <input
                        id="r-c"
                        inputMode="decimal"
                        value={pctS(c)}
                        readOnly={L}
                        onChange={(e) =>
                          set("c", pctS((num(e.target.value) ?? 0) - bump))
                        }
                      />
                      <span>%</span>
                    </div>
                  </div>
                  <div />
                </div>
              )}
              {!ess ? (
                <>
                  <p className="bt-lab">Fee base</p>
                  <Seg
                    value={t.fb}
                    locked={L}
                    onPick={(v) => set("fb", v)}
                    options={[
                      ["nightly", "Nightly"],
                      ["nightly_minus_host_fee", "Nightly – fee"],
                    ]}
                  />
                  <p className="bt-help">
                    {t.fb === "nightly"
                      ? "Fees are worked out on the nightly total."
                      : "Fees are worked out on the nightly total minus platform fees."}
                  </p>
                </>
              ) : null}
            </div>

            {/* Monthly benchmarks */}
            {growth ? (
              <div className="bt-sec">
                <div className="bt-k">
                  <span>
                    Monthly benchmarks
                    <CTag />
                  </span>
                  <label
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 8,
                      textTransform: "none",
                      letterSpacing: 0,
                      fontWeight: 600,
                      fontSize: 12.5,
                      color: "#3f3f46",
                    }}
                  >
                    Year
                    <select
                      className="bt-yr"
                      disabled={busy}
                      value={t.year}
                      onChange={(e) => set("year", e.target.value)}
                    >
                      {years.map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="bt-grid12">
                  {MN.map((n, i) => {
                    const v = yg.bm[i];
                    const ns = v == null;
                    const bk = yg.blk[i] || 0;
                    const dd = dim(yNum, i);
                    const isCur =
                      i === now.getMonth() && yNum === now.getFullYear();
                    return (
                      <div
                        key={n}
                        className={`bt-m ${ns ? "bt-ns" : ""} ${isCur ? "bt-cur" : ""}`}
                      >
                        <label htmlFor={`bm${i}`}>
                          {n}
                          <em>{ns ? "Not set" : yg.src[i] || "Edited"}</em>
                        </label>
                        <div className="bt-mi">
                          <span>$</span>
                          <input
                            id={`bm${i}`}
                            inputMode="numeric"
                            placeholder="Not set"
                            value={ns ? "" : fmt(v!)}
                            readOnly={L}
                            onChange={(e) => {
                              const x = num(e.target.value);
                              setGrid((g) => {
                                g.bm[i] = x;
                                g.src[i] = x == null ? "" : "Edited";
                                return g;
                              });
                            }}
                          />
                        </div>
                        <div className="bt-bn">
                          <label htmlFor={`bk${i}`}>Blocked nights</label>
                          <input
                            id={`bk${i}`}
                            inputMode="numeric"
                            value={String(bk)}
                            readOnly={L}
                            onChange={(e) => {
                              const x = Math.min(
                                dd,
                                Math.max(
                                  0,
                                  Math.round(num(e.target.value) ?? 0),
                                ),
                              );
                              setGrid((g) => {
                                g.blk[i] = x;
                                return g;
                              });
                            }}
                          />
                        </div>
                        {bk > 0 && !ns ? (
                          <span className="bt-adj">
                            {bk} of {dd} blocked → $
                            {fmt((v! * (dd - Math.min(bk, dd))) / dd)}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
                <div className="bt-legend">
                  <span>Where values came from:</span>
                  <span>
                    <b>{cnt("Past years")}</b> Past years
                  </span>
                  <span>
                    <b>{cnt("Market")}</b> Market
                  </span>
                  <span>
                    <b>{cnt("Edited")}</b> Edited
                  </span>
                  {nsList.length ? (
                    <span style={{ color: "#92400e" }}>
                      <b style={{ color: "#92400e" }}>{nsList.length}</b> Not
                      set
                    </span>
                  ) : null}
                </div>
                {!locked ? (
                  <div className="bt-seeds">
                    <button
                      type="button"
                      className="bt-btn bt-q"
                      disabled={busy || !linked}
                      title={linked ? undefined : "Link Hospitable first"}
                      onClick={() => void seed("last_year")}
                    >
                      Seed from past years’ Hospitable revenue
                    </button>
                    <button
                      type="button"
                      className="bt-btn bt-q"
                      disabled={busy}
                      onClick={() => void seed("market")}
                    >
                      Seed from the Report 1 market
                    </button>
                  </div>
                ) : null}
                {seedNote ? <p className="bt-help">{seedNote}</p> : null}
                {nsList.length ? (
                  <div className="bt-amb">
                    <Warn />
                    <span>
                      <b>
                        {nsList.join(", ")} {t.year}: not set.
                      </b>{" "}
                      Months without a benchmark use the “up to benchmark” rate
                      on all revenue.
                    </span>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Cleaning */}
            <div className="bt-sec">
              <p className="bt-k">
                <span>
                  Cleaning
                  <CTag />
                </span>
              </p>
              {ess ? (
                <div className="bt-ro" style={{ padding: 0 }}>
                  <span>Owner handles cleaning</span>
                  <span className="bt-tag">Read only</span>
                </div>
              ) : (
                <>
                  <div className="bt-srow">
                    <span className="bt-sl">Guest cleaning fee goes to</span>
                    <Seg
                      value={t.cfee}
                      locked={L}
                      onPick={(v) => set("cfee", v)}
                      options={[
                        ["mrg", "MRG"],
                        ["host", "Host"],
                      ]}
                    />
                  </div>
                  <div className="bt-srow">
                    <span className="bt-sl">Cleaner is paid by</span>
                    <Seg
                      value={t.cpay}
                      locked={L}
                      onPick={(v) => set("cpay", v)}
                      options={[
                        ["mrg", "MRG"],
                        ["host", "Host"],
                      ]}
                    />
                  </div>
                  <div className="bt-row2" style={{ marginTop: 8 }}>
                    <div className="bt-f">
                      <label htmlFor="cl-r">Rate per turnover</label>
                      <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                        <span>$</span>
                        <input
                          id="cl-r"
                          inputMode="numeric"
                          value={t.rate}
                          placeholder="0"
                          readOnly={L}
                          onChange={(e) => set("rate", e.target.value)}
                        />
                      </div>
                    </div>
                    <div />
                  </div>
                  {t.cpay === "mrg" && t.cfee === "host" ? (
                    <div className="bt-amb">
                      <Warn />
                      <span>
                        <b>We bill the host ${t.rate || "0"} per turnover.</b>{" "}
                        MRG pays the cleaner and the host keeps the guest
                        cleaning fee.
                      </span>
                    </div>
                  ) : null}
                </>
              )}
            </div>

            {/* Launch package */}
            {!ess ? (
              <div className="bt-sec">
                <p className="bt-k">Launch package</p>
                <p className="bt-lab" style={{ marginTop: 0 }}>
                  Property size
                  <Confirm />
                </p>
                <Seg
                  value={t.sz}
                  locked={L}
                  onPick={(v) => set("sz", v)}
                  cls="bt-s5"
                  options={SIZES.map(([k, l, p]) => [k, `${l} $${p}`])}
                />
                <div className="bt-srow" style={{ marginTop: 10 }}>
                  <span className="bt-sl">
                    Extra furnished rooms{" "}
                    <span className="bt-muted" style={{ fontWeight: 500 }}>
                      · +$20 each
                    </span>
                    <Confirm />
                  </span>
                  <div
                    className="bt-stp"
                    role="group"
                    aria-label="Extra furnished rooms"
                  >
                    <button
                      type="button"
                      aria-label="One fewer room"
                      disabled={L || t.extra <= 0}
                      onClick={() => set("extra", Math.max(0, t.extra - 1))}
                    >
                      −
                    </button>
                    <output>{t.extra}</output>
                    <button
                      type="button"
                      aria-label="One more room"
                      disabled={L}
                      onClick={() => set("extra", t.extra + 1)}
                    >
                      +
                    </button>
                  </div>
                </div>
                <div className="bt-tot2">
                  <span>Total</span>
                  <b>{t.sz ? `$${launchS} + HST` : "Pick a size"}</b>
                </div>
                <p className="bt-lab">How the owner pays</p>
                <Seg
                  value={t.how}
                  locked={L}
                  onPick={(v) => set("how", v)}
                  cls=""
                  options={[
                    ["A", "A · At signing"],
                    ["B", "B · With the first invoice"],
                    ["C", "C · No upfront cost"],
                    ["D", "D · Installments (Affirm / Klarna)"],
                  ]}
                />
                {t.how === "C" ? (
                  <div className="bt-amb">
                    <Warn />
                    <span>
                      <b>
                        {growth
                          ? `Each fee rate goes up 2 points for this agreement: ${pctS(up)}% / ${pctS(ab)}%.`
                          : `The commission goes up 2 points for this agreement: ${pctS(c)}%.`}
                      </b>{" "}
                      If it ends before {termN} months, ${launchS} is added to
                      the final invoice.
                    </span>
                  </div>
                ) : (
                  <div className="bt-row2" style={{ marginTop: 14 }}>
                    <div className="bt-f">
                      <label htmlFor="lp-d">Paid on</label>
                      <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                        <input
                          id="lp-d"
                          type="date"
                          value={t.paidOn}
                          readOnly={L}
                          onChange={(e) => set("paidOn", e.target.value)}
                        />
                      </div>
                    </div>
                    <div />
                  </div>
                )}
              </div>
            ) : null}

            {/* Furniture Investment Program */}
            {t.plan === "full_service" || t.fip ? (
              <div className="bt-sec">
                <p className="bt-k">Furniture Investment Program</p>
                <div className="bt-srow">
                  <span className="bt-sl" id="fip-l">
                    On the Furniture Investment Program
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={t.fip}
                    aria-labelledby="fip-l"
                    className={`bt-sw ${t.fip ? "bt-on" : ""}`}
                    disabled={L}
                    onClick={() =>
                      setT((s) => ({
                        ...s,
                        fip: !s.fip,
                        fStart: !s.fip && !s.fStart ? s.start : s.fStart,
                      }))
                    }
                  >
                    <i />
                  </button>
                </div>
                <p className="bt-help" style={{ marginTop: 2 }}>
                  Full Service only, on a 24-month term.
                </p>
                {t.fip && fipBad ? (
                  <div className="bt-amb">
                    <Warn />
                    <span>
                      <b>
                        {t.plan !== "full_service"
                          ? "The Furniture Investment Program needs Full Service."
                          : "The Furniture Investment Program needs a 24-month term."}
                      </b>{" "}
                      Switch to Full Service on a 24-month term, or turn the
                      program off.
                    </span>
                  </div>
                ) : null}
                {t.fip ? (
                  <>
                    <div className="bt-row2" style={{ marginTop: 14 }}>
                      <div className="bt-f">
                        <label htmlFor="f-c">Furniture cost</label>
                        <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                          <span>$</span>
                          <input
                            id="f-c"
                            inputMode="numeric"
                            value={t.fCost}
                            readOnly={L}
                            onChange={(e) => set("fCost", e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="bt-f">
                        <label htmlFor="f-t">Owner top-up amount</label>
                        <div className="bt-inp bt-lk">
                          <span>$</span>
                          <input id="f-t" value={fmt(fTop)} readOnly />
                        </div>
                      </div>
                    </div>
                    <p className="bt-help">
                      MRG invests up to $5,000 + HST. The owner pays anything
                      above it directly.
                    </p>
                    <p className="bt-lab">Design package</p>
                    <Seg
                      value={t.fd}
                      locked={L}
                      onPick={(v) => set("fd", v)}
                      cls=""
                      options={[
                        ["essential", "Essential $299"],
                        ["signature", "Signature $499"],
                      ]}
                    />
                    <label className="bt-chk">
                      <input
                        type="checkbox"
                        checked={t.fPlan}
                        disabled={L}
                        onChange={(e) => set("fPlan", e.target.checked)}
                      />
                      <span>−$50, owner supplied floor plan</span>
                    </label>
                    <div className="bt-tot2" style={{ marginTop: 4 }}>
                      <span>Design package</span>
                      <b>
                        {fDes != null ? `$${fDes} + HST` : "Pick a package"}
                      </b>
                    </div>
                    <div className="bt-row2" style={{ marginTop: 14 }}>
                      <div className="bt-f">
                        <label htmlFor="f-p">Design package paid on</label>
                        <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                          <input
                            id="f-p"
                            type="date"
                            value={t.fPaid}
                            readOnly={L}
                            onChange={(e) => set("fPaid", e.target.value)}
                          />
                        </div>
                      </div>
                      <div className="bt-f">
                        <label htmlFor="f-s">Program start date</label>
                        <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                          <input
                            id="f-s"
                            type="date"
                            value={t.fStart}
                            readOnly={L}
                            onChange={(e) => set("fStart", e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="bt-ro">
                      <span>
                        Install labour billed at <b>$80/hr</b>
                      </span>
                    </div>
                    <div className="bt-bo">
                      <p className="bt-k" style={{ margin: 0 }}>
                        Buyout
                      </p>
                      <div className="bt-big" style={{ margin: "8px 0 0" }}>
                        <span style={{ color: "#3f3f46", fontWeight: 600 }}>
                          If the agreement ended today:
                        </span>
                        <b>${fmt2(buy)}</b>
                      </div>
                      <p className="bt-help" style={{ marginTop: 2 }}>
                        ${fmt(fMRG)} MRG investment × {fRem} months remaining ÷
                        24
                      </p>
                      <div className="bt-pb">
                        <div
                          className="bt-pbt"
                          role="img"
                          aria-label={`${fipMonths} of 24 months served`}
                        >
                          <i style={{ width: `${(fipMonths / 24) * 100}%` }} />
                          <span className="bt-mk" style={{ left: "25%" }} />
                          <span className="bt-mk" style={{ left: "50%" }} />
                          <span className="bt-mk" style={{ left: "75%" }} />
                          <span className="bt-mk" style={{ left: "100%" }} />
                        </div>
                        <div className="bt-pbl">
                          <span>6 mo · 75%</span>
                          <span>12 mo · 50%</span>
                          <span>18 mo · 25%</span>
                          <span>24 mo · 0%</span>
                        </div>
                      </div>
                      {ownS ? (
                        <p className="bt-sum" style={{ marginTop: 12 }}>
                          Ownership transfers to owner on <b>{ownS}</b>.
                        </p>
                      ) : (
                        <p className="bt-help">
                          Set the program start date to see when ownership
                          transfers.
                        </p>
                      )}
                    </div>
                  </>
                ) : null}
              </div>
            ) : null}

            {/* HST and collection */}
            <div className="bt-sec">
              <p className="bt-k">
                <span>
                  HST and collection
                  <CTag />
                </span>
              </p>
              <div className="bt-row3">
                {!ess ? (
                  <div className="bt-f">
                    <p className="bt-lab" style={{ marginTop: 0 }}>
                      HST mode
                    </p>
                    <Seg
                      value={t.hm}
                      locked={L}
                      onPick={(v) =>
                        setT((s) => {
                          // Same defaults as before: Invoice = 13% on the nightly total, Cohost = 3% net of the host fee.
                          const n = num(s.hst);
                          if (v === s.hm) return s;
                          if (v === "invoice")
                            return {
                              ...s,
                              hm: v,
                              hst:
                                n == null || n === 3 || n === 0 ? "13" : s.hst,
                            };
                          return {
                            ...s,
                            hm: v,
                            hst: n == null || n === 13 ? "3" : s.hst,
                          };
                        })
                      }
                      options={[
                        ["cohost", "Cohost"],
                        ["invoice", "Invoice"],
                      ]}
                    />
                  </div>
                ) : null}
                <div className="bt-f">
                  <label htmlFor="h-p">HST</label>
                  <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                    <input
                      id="h-p"
                      inputMode="decimal"
                      value={t.hst}
                      readOnly={L}
                      onChange={(e) => set("hst", e.target.value)}
                    />
                    <span>%</span>
                  </div>
                </div>
                {!ess ? (
                  <div className="bt-f">
                    <label htmlFor="h-c">Co-host payout set on Airbnb</label>
                    <div className="bt-inp bt-lk">
                      <input
                        id="h-c"
                        inputMode="decimal"
                        value={auto ? pctS(lower) : "0"}
                        readOnly
                      />
                      <span>%</span>
                    </div>
                  </div>
                ) : null}
              </div>
              <p className="bt-help">
                {ess
                  ? "HST is added to the flat fee on each invoice."
                  : auto
                    ? "Set to the lower rate and withheld automatically. Anything above it is billed; anything below is credited."
                    : "Nothing is withheld on Monthly invoice. Everything is on the invoice."}
              </p>
            </div>
          </div>

          <div className="bt-right">
            {/* This month */}
            <div className="bt-sec">
              <div className="bt-mo">
                <h3>
                  {MLONG[now.getMonth()]} {now.getFullYear()}
                </h3>
                {ess ? (
                  <span className="bt-live">Billed in advance</span>
                ) : linked ? (
                  <span className="bt-live">
                    <i className="bt-dot" />
                    {stmt?.last_synced_at
                      ? `Synced ${new Date(stmt.last_synced_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`
                      : "Live from Hospitable"}
                    <button
                      type="button"
                      className="bt-btn bt-q"
                      style={{ height: 32, padding: "0 6px" }}
                      disabled={pulling}
                      onClick={() => void refreshNow()}
                    >
                      {pulling ? "Refreshing…" : "Refresh"}
                    </button>
                  </span>
                ) : null}
              </div>
              <p className="bt-k" style={{ margin: "8px 0 0" }}>
                This month · preview
              </p>
              {ess ? (
                essPreview ? (
                  <>
                    <ul className="bt-bl">
                      {essPreview.lines.map((l) => (
                        <li key={l.label}>
                          <span>
                            {l.label}
                            <small>{l.sub}</small>
                          </span>
                          <b>{l.val}</b>
                        </li>
                      ))}
                      <li className="bt-tot">
                        <span>Total to bill</span>
                        <b>${fmt2(essPreview.total)}</b>
                      </li>
                    </ul>
                    <p className="bt-help">Billed in advance on the 1st.</p>
                  </>
                ) : null
              ) : !linked ? (
                <p className="bt-help">
                  Link Hospitable to see this month’s revenue and fees.
                </p>
              ) : stmtErr ? (
                <p className="bt-help">{stmtErr}</p>
              ) : !preview ? (
                <p className="bt-help">Loading this month…</p>
              ) : (
                <>
                  <div className="bt-big">
                    <b>${fmt(preview.REV)}</b>
                    <span>
                      {t.fb === "nightly_minus_host_fee"
                        ? "Net Booking Revenue so far"
                        : "Nightly revenue so far"}
                    </span>
                  </div>
                  {growth && preview.B != null ? (
                    <>
                      <div
                        className="bt-bar"
                        role="img"
                        aria-label={`Revenue is ${Math.round(preview.pct)}% of the benchmark`}
                      >
                        <i style={{ width: `${preview.barA}%` }} />
                        <i
                          className="bt-g"
                          style={{ width: `${preview.barB}%` }}
                        />
                      </div>
                      <div className="bt-barl">
                        <span>{Math.round(preview.pct)}% of benchmark</span>
                        <span>
                          Benchmark ${fmt(preview.B)}
                          {preview.dB > 0
                            ? ` (${preview.dB} nights blocked)`
                            : ""}
                        </span>
                      </div>
                    </>
                  ) : null}
                  <ul className="bt-bl">
                    {preview.lines.map((l) => (
                      <li key={l.label}>
                        <span>
                          {l.label}
                          <small>{l.sub}</small>
                        </span>
                        <b>{l.val}</b>
                      </li>
                    ))}
                    <li className="bt-tot">
                      <span>
                        {auto
                          ? preview.bal >= 0
                            ? "Balance to bill"
                            : "Credit to owner"
                          : `Invoice for ${MLONG[now.getMonth()]}`}
                      </span>
                      <b>${fmt2(Math.abs(preview.bal))}</b>
                    </li>
                  </ul>
                  <p className="bt-help">
                    {auto
                      ? "Preview only. Final amounts are set at month end."
                      : "Preview only. The invoice goes out at month end, due in 7 days."}
                  </p>
                </>
              )}
            </div>

            {/* Save */}
            <div className="bt-save">
              <div className="bt-srow2">
                <div className="bt-f">
                  <label htmlFor="eff">Effective from</label>
                  <div className={`bt-inp ${L ? "bt-lk" : ""}`}>
                    <input
                      id="eff"
                      type="date"
                      value={t.eff}
                      readOnly={L}
                      onChange={(e) => set("eff", e.target.value)}
                    />
                  </div>
                </div>
                <button
                  type="button"
                  className="bt-btn bt-pri"
                  disabled={(!dirty && !pending) || L}
                  onClick={() => void save()}
                >
                  {busy
                    ? "Saving…"
                    : pending
                      ? "Confirm and save"
                      : "Save changes"}
                </button>
              </div>
              <span className="bt-help" style={{ margin: 0 }}>
                {locked
                  ? "Unlock with Change to edit these terms."
                  : pending
                    ? "Saving confirms these terms match the signed contract and adds them to History."
                    : dirty
                      ? "Saving adds these terms to History from the effective date."
                      : "No changes yet."}
              </span>
              {err ? <div className="bt-err">{err}</div> : null}
            </div>

            {/* History */}
            <div className="bt-sec" style={{ paddingTop: 22 }}>
              <p className="bt-k">History</p>
              {hist.length ? (
                <ul className="bt-hist">
                  {hist.map((h) => (
                    <li key={h.id}>
                      <div>
                        <b>{h.t}</b>
                        <small>{h.r}</small>
                      </div>
                      {h.cur ? (
                        <span className="bt-tag">
                          <i className="bt-dot" />
                          Current
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="bt-help" style={{ margin: 0 }}>
                  No terms saved yet.
                </p>
              )}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
