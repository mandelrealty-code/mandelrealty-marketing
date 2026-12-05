/**
 * Billing harness: the per-stay parser must match Airbnb to the cent.
 * Fixtures are real December 2026 Hospitable financials (trimmed to the fields the parser reads).
 * Run: npm run billing-harness
 */
import { breakdownFromFinancials } from "./financialBreakdown.js";
import { growthTopUpCents, proratedBenchmarkCents } from "./statementMath.js";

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

console.log(fails ? `\n${fails} failed` : "\nAll billing checks passed");
process.exit(fails ? 1 : 0);
