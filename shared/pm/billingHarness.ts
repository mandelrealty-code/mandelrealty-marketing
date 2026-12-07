/**
 * Billing harness: the per-stay parser must match Airbnb to the cent.
 * Fixtures are real December 2026 Hospitable financials (trimmed to the fields the parser reads).
 * Run: npm run billing-harness
 */
import { breakdownFromFinancials } from "./financialBreakdown.js";
import { growthTopUpCents, proratedBenchmarkCents } from "./statementMath.js";
import { benchmarkRowsForTerm, billingFromContract, cohostSplitBps, launchPackageCents } from "./contractPrefill.js";
import { essentialsFeeCents, fipBuyoutCents } from "./billingRules.js";

let fails = 0;
const ok = (cond: boolean, msg: string) => {
  if (!cond) fails++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${msg}`);
};
const li = (label: string, amount: number) => ({ label, amount, formatted: `${amount < 0 ? "-" : ""}CA$${(Math.abs(amount) / 100).toFixed(2)}` });

type Fx = {
  code: string;
  accommodation: number;
  hostFee: number;
  guestFees: [string, number][];
  hostTaxes?: [string, number][];
  revenue: number;
  expectAccommodation: number;
  note: string;
};

const FIX: Fx[] = [
  { code: "HMWHPAXKQW", accommodation: 75000, hostFee: -14291, guestFees: [["Cleaning fee", 17200]], revenue: 77909, expectAccommodation: 75000, note: "plain Airbnb stay" },
  { code: "HM4M4FTCFN", accommodation: 624000, hostFee: -98565, guestFees: [["Cleaning fee", 11900]], revenue: 537335, expectAccommodation: 624000, note: "30-night stay" },
  {
    code: "HMYCAAPNM2",
    accommodation: 161800,
    hostFee: -25079,
    guestFees: [],
    hostTaxes: [["Sales tax ()", 21034], ["VAT/GST ()", 9708]],
    revenue: 167463,
    expectAccommodation: 161800,
    note: "host taxes in the payout stay out of the room fee",
  },
  {
    code: "HM9QMMTDXH",
    accommodation: 64500,
    hostFee: -14245,
    guestFees: [["Cleaning fee", 17200], ["Extra_guest_fee", 10200]],
    revenue: 77655,
    // Extra guest fees are nightly revenue (an upsell), not a pass-through like cleaning.
    expectAccommodation: 74700,
    note: "extra guest fee counts as nightly revenue",
  },
];

for (const f of FIX) {
  const fin = {
    currency: "CAD",
    host: {
      accommodation: li("Accommodation", f.accommodation),
      host_fees: [li("Host service fee", f.hostFee)],
      guest_fees: f.guestFees.map(([l, a]) => li(l, a)),
      taxes: (f.hostTaxes ?? []).map(([l, a]) => li(l, a)),
      discounts: [],
      adjustments: [],
      revenue: li("Revenue", f.revenue),
    },
    guest: { fees: f.guestFees.map(([l, a]) => li(l, a)) },
  };
  const b = breakdownFromFinancials(fin, { commission_base_mode: "nightly_minus_host_fee" });
  const taxes = (f.hostTaxes ?? []).reduce((s, [, a]) => s + a, 0);
  ok(b.accommodation_cents === f.expectAccommodation, `${f.code} nightly ${b.accommodation_cents} = ${f.expectAccommodation} (${f.note})`);
  ok(b.host_revenue_cents === f.revenue, `${f.code} payout ${b.host_revenue_cents} = Airbnb revenue ${f.revenue}`);
  ok(
    b.accommodation_cents + b.cleaning_fee_cents - b.host_fees_cents + taxes === f.revenue,
    `${f.code} nightly + cleaning − host fee + host taxes = payout, to the cent`,
  );
  ok(b.commission_base_cents === f.expectAccommodation + f.hostFee, `${f.code} Net Booking Revenue ${b.commission_base_cents}`);
}

// ---- Growth plans (month end) ----
// Aligned Growth 10% / 35%, $5,000 Net Booking Revenue, $4,000 benchmark, 3 of 31 nights owner-blocked.
{
  const B = proratedBenchmarkCents(400000, 31, 3);
  ok(B === 361290, `benchmark 4000 × 28/31 = ${B / 100}`);
  const lower = Math.round((500000 * 1000) / 10000);
  const g = growthTopUpCents(500000, B, 1000, 3500);
  ok(g.excess === 138710, `excess above benchmark ${g.excess / 100}`);
  // Contract: 10% × 3612.90 + 35% × 1387.10 = 361.29 + 485.485 = 846.775
  ok(lower + g.fee === 84678, `Aligned Growth total fee ${(lower + g.fee) / 100} = 846.78`);
}
{
  const g = growthTopUpCents(300000, 400000, 1000, 3500);
  ok(g.fee === 0 && g.excess === 0, "below benchmark: lower rate only");
  const n = growthTopUpCents(500000, null, 500, 4500);
  ok(n.fee === 0, "no benchmark set: lower rate only (never over-bill)");
  // Confidence Partner with Launch option C: 7% / 47% stored as charged.
  const c = growthTopUpCents(600000, 400000, 700, 4700);
  ok(Math.round((600000 * 700) / 10000) + c.fee === 122000, "Confidence Partner + option C: 7% × 4000 + 47% × 2000 = 1220");
  ok(proratedBenchmarkCents(400000, 30, 40) === 0, "blocked nights capped at the month");
}

// ---- Signed contract → billing terms ----
{
  ok(cohostSplitBps(2000) === 2300 && cohostSplitBps(2500) === 2900, "co-host split: 20% → 23%, 25% → 29% (Management Agreement)");
  const c = { plan_tier: "", term: "", launch_payment: "", benchmarks: null, design_package: "" };
  const std = billingFromContract({ ...c, plan_tier: "standard", term: "24", launch_payment: "A" })!;
  ok(std.rate_bps === 2000 && std.term_months === 24 && std.commission_base_mode === "nightly" && std.cleaner === "host" && std.hst_bps === 300,
    "Standard 24 months: 20%, nightly base, owner's cleaner, 3% co-host HST");
  const fsC = billingFromContract({ ...c, plan_tier: "full_service", term: "12", launch_payment: "C" })!;
  ok(fsC.rate_bps === 2700 && fsC.cohost_payout_bps === 3100 && fsC.launch_payment === "no_upfront", "Full Service + option C: 27%, split 31%");
  const cp = billingFromContract({ ...c, plan_tier: "confidence_partner", launch_payment: "B", benchmarks: { jan: 3000, dec: 4200 } })!;
  ok(cp.rate_bps === 500 && cp.above_bps === 4500 && cp.term_months === 12 && cp.commission_base_mode === "nightly_minus_host_fee" && cp.cleaner === null,
    "Confidence Partner: 5% / 45%, 12 months, net of platform fee, cleaner left as is");
  const fur = billingFromContract({ ...c, design_package: "signature" })!;
  ok(fur.plan === "full_service" && fur.term_months === 24, "Furniture program: Full Service, 24 months");
  const ess = billingFromContract({ ...c, plan_tier: "message_optimize", term: "12" })!;
  ok(ess.plan === "managed_essentials" && ess.rate_bps === 0 && ess.ess?.tier === "optimize" && ess.ess.commitment === "12" && ess.hst_mode === "invoice" && ess.cleaner === "host",
    "Managed Essentials: flat fee plan, Message & Optimize, 12-month, invoiced with HST, owner handles cleaning");
  const inv = billingFromContract({ ...c, plan_tier: "full_service", term: "12", launch_payment: "B", owner_payment: "invoice", property_size: "3", extra_rooms: 1 })!;
  ok(inv.payment_method === "invoice" && inv.hst_mode === "invoice" && inv.hst_bps === 1300 && inv.cohost_payout_bps === 0 && inv.launch_package_cents === 51900,
    "Monthly invoice: 13% HST on fees, no co-host split; 3 bed + 1 room = $519");
  ok(launchPackageCents("2", 1, 24) === 29330, "Launch Package: 2 bed + 1 room, 24 months 30% off = $293.30 (design board G1)");
  const furn = billingFromContract({ ...c, design_package: "signature", furniture_cost_cents: 560000, floor_plan: true })!;
  ok(furn.fip?.design === "signature" && furn.fip.floor_plan && furn.fip.cost_cents === 560000, "Furniture contract fills the program fields");
  const rows = benchmarkRowsForTerm({ jan: 3000, nov: 3800, dec: 4200 }, "2026-11-20", 12);
  ok(rows.length === 12 && rows[0]!.year === 2026 && rows[0]!.month === 11 && rows[0]!.amount_cents === 380000
    && rows[2]!.year === 2027 && rows[2]!.month === 1 && rows[2]!.amount_cents === 300000 && rows[3]!.amount_cents === null,
    "benchmarks laid over the term: Nov 2026 → Oct 2027");
}

// ---- Managed Essentials and Furniture program ----
{
  const e = essentialsFeeCents("optimize", "12");
  const net = e.fee - e.discount;
  ok(net === 33155 && Math.round((net * 1300) / 10000) === 4310, "Essentials: $349 − $17.45 = $331.55, HST $43.10 (design board E1: total $374.65)");
  ok(essentialsFeeCents("book", "monthly").fee === 19900 && essentialsFeeCents("book", "monthly").discount === 0, "Essentials: Message & Book monthly $199, no discount");
  const b = fipBuyoutCents(560000, "2026-06-01", "2026-12-04");
  ok(b.monthsServed === 6 && b.buyout === 375000, "Furniture buyout: $5,000 MRG share × 18 ÷ 24 = $3,750 (design board F1)");
  ok(fipBuyoutCents(400000, "2026-06-01", "2028-06-01").buyout === 0, "Furniture: owner owns it after 24 months");
}

console.log(fails ? `\n${fails} failed` : "\nAll billing checks passed");
process.exit(fails ? 1 : 0);
