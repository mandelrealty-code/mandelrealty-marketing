/**
 * Billing harness: the per-stay parser must match Airbnb to the cent.
 * Fixtures are real December 2026 Hospitable financials (trimmed to the fields the parser reads).
 * Run: npm run billing-harness
 */
import { breakdownFromFinancials } from "./financialBreakdown.js";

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

console.log(fails ? `\n${fails} failed` : "\nAll billing checks passed");
process.exit(fails ? 1 : 0);
