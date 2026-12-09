import type { MatComplianceSnapshot } from "./matCompliance.js";
import type { StrComplianceSnapshot } from "./strCompliance.js";

export type PmClientStatus = "active" | "paused";

/** client = a partner-marked client. contact and owner stay in the store and are not clients. */
export type PmClientKind = "client" | "contact" | "owner";

/** live clients are the current list. onboarding clients are a separate group. */
export type PmClientStage = "live" | "onboarding";

export type PmClient = {
  id: string;
  created_at: string;
  updated_at: string;
  name: string;
  email: string;
  phone: string;
  status: PmClientStatus;
  kind: PmClientKind;
  stage: PmClientStage;
  lead_id: string | null;
};

export type PmProperty = {
  id: string;
  created_at: string;
  updated_at: string;
  client_id: string;
  name: string;
  address: string;
  hospitable_property_id: string;
  guidebook_property_id: string;
  hub_property_id: string;
  /** Numeric id for my.hospitable.com/properties/property/{id}/… deep links only. */
  hospitable_dashboard_id?: string;
  currency: string;
  active: boolean;
  cleaning_fee_keeper: "mrg" | "host";
  /**
   * nightly = room fee × commission % (bill gross bookings);
   * nightly_minus_host_fee = (room fee − Airbnb host fee) × commission %.
   */
  commission_base_mode: "nightly" | "nightly_minus_host_fee";
  /** cohost = HST % on commission base; invoice = HST % of MRG fee via QuickBooks */
  hst_mode: "cohost" | "invoice";
  hst_bps: number;
  cover_image_path?: string;
  cover_image_filename?: string;
  cover_image_mime?: string;
  /** Municipal STR registration / permit number. */
  str_permit_number?: string;
  str_permit_applied_on?: string | null;
  /** Date permit became active; renewal is anniversary (+1 year). */
  str_permit_issued_on?: string | null;
  /** Max STR nights per calendar year (default 180; resets Jan 1). */
  str_day_cap?: number;
  str_municipality?: string;
  /** Track City of Toronto MAT quarterly filings. */
  mat_required?: boolean;
  /** Who pays the cleaner (host = owner keeps their own cleaner). */
  cleaning_paid_by?: "mrg" | "host";
  cleaning_rate_cents?: number;
  /** Add 13% HST to cleaning billed to the owner (some cleaning companies charge HST, some do not). Default true. */
  cleaning_hst?: boolean;
  /** Co-host payout % set on Airbnb (withheld automatically). */
  cohost_payout_bps?: number | null;
  payment_method?: "auto_deduction" | "invoice";
  agreement_start?: string | null;
  agreement_term_months?: number;
  launch_package_cents?: number | null;
  launch_extra_rooms?: number;
  launch_payment?: "at_signing" | "first_invoice" | "no_upfront" | "installments" | null;
  launch_paid_on?: string | null;
  /** Signed CRM contract that filled these terms (pm_billing_plans_v2.sql). */
  billing_contract_id?: string | null;
  billing_contract_label?: string | null;
  billing_contract_signed_on?: string | null;
  billing_confirmed_at?: string | null;
  billing_confirmed_by?: string | null;
  /** Managed Essentials. */
  ess_tier?: "book" | "optimize" | null;
  ess_commitment?: "monthly" | "12" | null;
  ess_pay_by?: "pad" | "card" | null;
  /** Furniture Investment Program. */
  fip_on?: boolean;
  fip_furniture_cost_cents?: number | null;
  fip_design_package?: "essential" | "signature" | null;
  fip_floor_plan?: boolean;
  fip_design_paid_on?: string | null;
  fip_start?: string | null;
};

export type PmCommissionTerm = {
  id: string;
  created_at: string;
  property_id: string;
  rate_bps: number;
  effective_from: string;
  effective_to: string | null;
  note: string;
  /** standard | full_service | aligned_growth | confidence_partner | custom (missing before billing plans v1). */
  plan?: string;
  /** Growth plans: the above-benchmark rate. rate_bps is the up-to-benchmark rate. */
  above_bps?: number | null;
};

export type PmSettings = {
  default_commission_bps: number;
  default_hst_bps: number;
  updated_at: string;
};

export type PmPropertyListItem = PmProperty & {
  client_name: string;
  current_rate_bps: number | null;
  /** Short-lived signed URL when a cover is set. */
  cover_image_url?: string | null;
};

export type PmPropertyDetail = PmProperty & {
  client_name: string;
  current_term: PmCommissionTerm | null;
  terms: PmCommissionTerm[];
  cover_image_url?: string | null;
  str_compliance?: StrComplianceSnapshot | null;
  mat_compliance?: MatComplianceSnapshot | null;
};

export type PmClientListItem = PmClient & {
  property_count: number;
};

export function rateBpsToPercent(bps: number): number {
  return Math.round((bps / 100) * 100) / 100;
}

export function percentToRateBps(percent: number): number {
  return Math.round(percent * 100);
}

export function formatRatePercent(bps: number | null | undefined): string {
  if (bps == null) return "—";
  const p = rateBpsToPercent(bps);
  return Number.isInteger(p) ? `${p}%` : `${p}%`;
}
