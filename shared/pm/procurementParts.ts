/**
 * Procurement tab (Step 2B, mrg-onboarding-procurement-tab_1.html). Shared by the admin UI and the server so the
 * flags, the ordering lock and the invoice gate work the same in both places.
 *
 * Columns come from property-cleaner-hub/supabase/owner_report_v3_procurement.sql (cleaner Supabase).
 */

export const HST = 0.13;
/** A line more than 10% over its estimate is flagged. */
export const OVER_LIMIT = 1.1;

export type ProcureStatus = "authorized" | "ordered" | "delivered" | "bought" | "received" | "installed" | "labelled";
const RANK: ProcureStatus[] = ["authorized", "ordered", "delivered", "bought", "received", "installed", "labelled"];
export const atLeast = (s: ProcureStatus | null, t: ProcureStatus) => !!s && RANK.indexOf(s) >= RANK.indexOf(t);

export type ProcLine = {
  id: string;
  itemId: string;
  name: string;
  room: string;
  qty: number;
  status: ProcureStatus;
  estimate: number | null;
  store: string | null;
  orderNumber: string | null;
  orderedAt: string | null;
  substituteReason: string | null;
  deliveredTo: "unit" | "office" | null;
  deliveredOn: string | null;
  onboarderToBuy: boolean;
  pricePaid: number | null;
  hasReceipt: boolean;
  receiptUrl: string | null;
  boughtAt: string | null;
  boughtBy: string | null;
  overBudget: "none" | "pending" | "approved" | "rejected";
  overBudgetBy: string | null;
  needsLabel: boolean;
  installedAt: string | null;
  labelledAt: string | null;
  returnStatus: "open" | "closed" | null;
  returnReason: string | null;
  returnPhotoUrl: string | null;
  returnOpenedAt: string | null;
  returnOpenedBy: string | null;
  returnClosedAt: string | null;
  returnClosedBy: string | null;
};

export type ProcReport = {
  id: string;
  ccAuthorized: boolean;
  depositAmount: number | null;
  depositRequestedOn: string | null;
  depositReceivedOn: string | null;
  approvedTotal: number | null;
  invoiceReceiptsTotal: number | null;
  invoiceHst: number | null;
  invoiceDeposit: number | null;
  invoiceBalance: number | null;
  invoiceCreatedAt: string | null;
  invoiceSentAt: string | null;
  installCompletedAt: string | null;
};

export type ProcurementPayload = {
  linked: boolean;
  report: ProcReport | null;
  lines: ProcLine[];
  setupError: string | null;
};

export const round2 = (n: number) => Math.round(n * 100) / 100;
export const isOrdered = (l: ProcLine) => (l.onboarderToBuy ? !!l.boughtAt : atLeast(l.status, "ordered"));
export const isDelivered = (l: ProcLine) => (l.onboarderToBuy ? !!l.boughtAt : atLeast(l.status, "delivered"));
export const isInstalled = (l: ProcLine) =>
  l.returnStatus !== "open" && (l.status === "labelled" || (l.status === "installed" && !l.needsLabel));

/** Sum of the line estimates (lines with no price yet count 0). */
export const estimateTotal = (lines: ProcLine[]) => round2(lines.reduce((n, l) => n + (l.estimate ?? 0), 0));
export const approvedOf = (r: ProcReport | null, lines: ProcLine[]) => r?.approvedTotal ?? estimateTotal(lines);
export const paidTotal = (lines: ProcLine[]) => round2(lines.reduce((n, l) => n + (l.pricePaid ?? 0), 0));
export const depositDefault = (lines: ProcLine[]) => round2(estimateTotal(lines) * (1 + HST));

export const overPct = (l: ProcLine) => (l.estimate && l.pricePaid != null ? Math.round((l.pricePaid / l.estimate - 1) * 100) : 0);
/** More than 10% over its estimate (a line with no estimate is never flagged). */
export const isOver = (l: ProcLine) => l.pricePaid != null && l.estimate != null && l.estimate > 0 && l.pricePaid > l.estimate * OVER_LIMIT;
/** Needs Approve or Reject from Ryan or Shane. */
export const lineFlagOpen = (l: ProcLine) => isOver(l) && l.overBudget !== "approved" && l.overBudget !== "rejected";
/** The paid total is over the approved amount. */
export const totalOver = (r: ProcReport | null, lines: ProcLine[]) => paidTotal(lines) > approvedOf(r, lines) + 0.005;

export const depositReceived = (r: ProcReport | null) => !!r?.depositReceivedOn;

/** Why ordering is blocked, or null when it's open. Checked on the server for every order. */
export function orderingBlocked(r: ProcReport | null, lines: ProcLine[]): string | null {
  if (!r) return "No owner report yet.";
  if (!r.ccAuthorized) return "The client hasn't authorized yet.";
  if (!depositReceived(r)) return "Ordering is locked until the deposit is marked received.";
  if (totalOver(r, lines)) return "The paid total is over the approved amount. Approve it first.";
  return null;
}

export type InvoiceMath = { receipts: number; hst: number; deposit: number; balance: number };
export function invoiceMath(r: ProcReport | null, lines: ProcLine[]): InvoiceMath {
  const receipts = paidTotal(lines);
  const hst = round2(receipts * HST);
  const deposit = depositReceived(r) ? r?.depositAmount ?? 0 : 0;
  return { receipts, hst, deposit, balance: round2(receipts + hst - deposit) };
}

/** Why the invoice draft is still locked, or null when it can be created. */
export function invoiceBlocked(r: ProcReport | null, lines: ProcLine[]): string | null {
  if (!r || !lines.length) return "Nothing to invoice yet.";
  const missing = lines.filter((l) => l.pricePaid == null || !l.hasReceipt).length;
  if (missing) return `Unlocks when every line has a price paid and receipt (${missing} to go).`;
  if (lines.some(lineFlagOpen) || totalOver(r, lines)) return "Unlocks when every line has a receipt and no flags are open.";
  return null;
}
