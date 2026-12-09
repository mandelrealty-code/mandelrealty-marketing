export type ClientRow = {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: "active" | "paused";
  property_count?: number;
};

export type CrmLead = {
  id: string;
  name: string;
  email: string;
  phone: string;
  address?: string;
  listing_title?: string;
  status?: string;
  offer_path?: string;
};

export type TaskStatus = "open" | "in_progress" | "blocked" | "done";
export type TaskPriority = "normal" | "high";
export type TaskType =
  | "cleaning"
  | "maintenance"
  | "owner"
  | "compliance"
  | "statement"
  | "supplies"
  | "marketing"
  | "software"
  | "other";
export type TaskRepeat = "off" | "weekly" | "monthly";

export type TaskRow = {
  id: string;
  created_at: string;
  updated_at: string;
  title: string;
  detail: string;
  status: TaskStatus;
  priority: TaskPriority;
  assignee: string;
  assignees?: string[];
  due_on: string | null;
  property_id: string | null;
  client_id: string | null;
  year_month: string;
  task_type: TaskType;
  created_by: string;
  repeat_rule: TaskRepeat;
  property_name?: string;
  client_name?: string;
};

export type TeamMemberRow = {
  id: string;
  created_at: string;
  name: string;
  staff_type?: string;
  phone?: string;
};

export type PropertyRow = {
  id: string;
  client_id: string;
  name: string;
  address: string;
  hospitable_property_id: string;
  guidebook_property_id?: string;
  hub_property_id?: string;
  hospitable_dashboard_id?: string;
  client_name: string;
  current_rate_bps: number | null;
  cleaning_fee_keeper?: "mrg" | "host";
  commission_base_mode?: "nightly" | "nightly_minus_host_fee";
  hst_mode?: "cohost" | "invoice";
  hst_bps?: number;
  active?: boolean;
  cover_image_path?: string;
  cover_image_filename?: string;
  cover_image_url?: string | null;
};

export type CommissionTerm = {
  id: string;
  rate_bps: number;
  effective_from: string;
  effective_to: string | null;
  note: string;
  plan?: string;
  above_bps?: number | null;
};

export type PropertyDetail = PropertyRow & {
  cleaning_paid_by?: "mrg" | "host";
  cleaning_rate_cents?: number;
  cleaning_hst?: boolean;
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
  cleaning_fee_keeper: "mrg" | "host";
  commission_base_mode: "nightly" | "nightly_minus_host_fee";
  hst_mode: "cohost" | "invoice";
  hst_bps: number;
  active?: boolean;
  current_term: CommissionTerm | null;
  terms: CommissionTerm[];
  str_permit_number?: string;
  str_permit_applied_on?: string | null;
  str_permit_issued_on?: string | null;
  str_day_cap?: number;
  str_municipality?: string;
  mat_required?: boolean;
  str_compliance?: {
    permit_number: string;
    municipality: string;
    applied_on: string | null;
    issued_on: string | null;
    renews_on: string | null;
    day_cap: number;
    calendar_year: number;
    nights_used: number;
    nights_remaining: number;
    used_bps: number;
    status: "unset" | "active" | "renewal_due" | "expired";
    status_label: string;
  } | null;
  mat_compliance?: {
    required: boolean;
    as_of: string;
    owner_note: string;
    focus: {
      year: number;
      quarter: number;
      period_start: string;
      period_end: string;
      due_on: string;
      label: string;
      filing_status: "upcoming" | "due_soon" | "overdue" | "filed";
      status_label: string;
      days_until_due: number;
      filed_on: string | null;
      notes: string;
      filing_id: string | null;
    } | null;
    quarters: Array<{
      year: number;
      quarter: number;
      period_start: string;
      period_end: string;
      due_on: string;
      label: string;
      filing_status: "upcoming" | "due_soon" | "overdue" | "filed";
      status_label: string;
      days_until_due: number;
      filed_on: string | null;
      notes: string;
      filing_id: string | null;
    }>;
  } | null;
};

async function parseJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export async function pmGet<T extends Record<string, unknown>>(
  resource: string,
  query: Record<string, string> = {},
): Promise<T> {
  const params = new URLSearchParams({ resource, ...query });
  const res = await fetch(`/api/admin/pm?${params}`, { credentials: "include" });
  const data = await parseJson(res);
  if (!res.ok) throw new Error(String(data.error || "Request failed."));
  return data as T;
}

/** Open this client’s host portal as they would see it (admin preview token). */
export async function openHostPortalPreview(clientId: string): Promise<void> {
  const data = await pmGet<{ slug: string; preview_token: string }>("portal_preview", {
    client_id: clientId,
  });
  const url = `${window.location.origin}/owner/${encodeURIComponent(data.slug)}?preview=${encodeURIComponent(data.preview_token)}`;
  const w = window.open(url, "_blank", "noopener,noreferrer");
  if (!w) throw new Error("Allow pop-ups to preview the host portal.");
}

export async function pmPost<T extends Record<string, unknown>>(
  resource: string,
  body: Record<string, unknown>,
): Promise<T> {
  const res = await fetch(`/api/admin/pm?resource=${encodeURIComponent(resource)}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await parseJson(res);
  if (!res.ok) {
    if (res.status === 413) {
      throw new Error("Content too large. Upload screenshots one at a time, then save.");
    }
    throw new Error(String(data.error || "Request failed."));
  }
  return data as T;
}

export function rateLabel(bps: number | null | undefined): string {
  if (bps == null) return "—";
  const pct = bps / 100;
  return Number.isInteger(pct) ? `${pct}%` : `${pct}%`;
}

/** What MRG takes from the booking base (cohost = commission + HST). */
export function takeRateBps(
  commissionBps: number | null | undefined,
  hstMode: "cohost" | "invoice" | null | undefined,
  hstBps: number | null | undefined,
): number {
  const commission = Number.isFinite(commissionBps) ? Number(commissionBps) : 0;
  const hst = Number.isFinite(hstBps) ? Number(hstBps) : 0;
  if (hstMode === "cohost") return commission + hst;
  return commission;
}

/** Label next to a host/unit: "23%" cohost take, or "20% · invoice 13%". */
export function takeRateLabel(
  commissionBps: number | null | undefined,
  hstMode: "cohost" | "invoice" | null | undefined,
  hstBps: number | null | undefined,
): string {
  const commission = Number.isFinite(commissionBps) ? Number(commissionBps) : null;
  const hst = Number.isFinite(hstBps) ? Number(hstBps) : null;
  if (hstMode === "invoice") {
    const left = rateLabel(commission);
    const right = rateLabel(hst);
    return commission == null && hst == null ? "—" : `${left} · invoice ${right}`;
  }
  return rateLabel(takeRateBps(commission, "cohost", hst));
}
