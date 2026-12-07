-- Billing plans v2 (Billing terms card design, boards C/E/F/G):
--   1. "Filled from signed contract" notice + confirmation on the property
--   2. Managed Essentials plan (flat monthly fee: Message & Book $199, Message & Optimize $349, + HST)
--   3. Furniture Investment Program (MRG invests up to $5,000; buyout = MRG share × months left ÷ 24)
--   4. CRM send-contract fields the card needs (payment method, start date, size, extra rooms, furniture)
-- Run once in the admin Supabase SQL editor (project qyowojkufarzhcpsiram). Safe to re-run.

-- 1. Managed Essentials is a plan on the versioned terms (rate_bps = 0; the flat fee comes from the tier).
alter table public.pm_commission_terms drop constraint if exists pm_commission_terms_plan_check;
alter table public.pm_commission_terms
  add constraint pm_commission_terms_plan_check
  check (plan in ('standard', 'full_service', 'aligned_growth', 'confidence_partner', 'managed_essentials', 'custom'));

-- 2. Property: which signed contract filled the terms, and who confirmed they match.
alter table public.pm_properties add column if not exists billing_contract_id text null;
alter table public.pm_properties add column if not exists billing_contract_label text null;
alter table public.pm_properties add column if not exists billing_contract_signed_on date null;
alter table public.pm_properties add column if not exists billing_confirmed_at timestamptz null;
alter table public.pm_properties add column if not exists billing_confirmed_by text null;

-- 3. Managed Essentials settings.
alter table public.pm_properties add column if not exists ess_tier text null;
alter table public.pm_properties add column if not exists ess_commitment text null;
alter table public.pm_properties add column if not exists ess_pay_by text null;
alter table public.pm_properties drop constraint if exists pm_properties_ess_check;
alter table public.pm_properties
  add constraint pm_properties_ess_check check (
    (ess_tier is null or ess_tier in ('book', 'optimize'))
    and (ess_commitment is null or ess_commitment in ('monthly', '12'))
    and (ess_pay_by is null or ess_pay_by in ('pad', 'card'))
  );

-- 4. Furniture Investment Program.
alter table public.pm_properties add column if not exists fip_on boolean not null default false;
alter table public.pm_properties add column if not exists fip_furniture_cost_cents int null;
alter table public.pm_properties add column if not exists fip_design_package text null;
alter table public.pm_properties add column if not exists fip_floor_plan boolean not null default false;
alter table public.pm_properties add column if not exists fip_design_paid_on date null;
alter table public.pm_properties add column if not exists fip_start date null;
alter table public.pm_properties drop constraint if exists pm_properties_fip_check;
alter table public.pm_properties
  add constraint pm_properties_fip_check check (
    (fip_furniture_cost_cents is null or fip_furniture_cost_cents >= 0)
    and (fip_design_package is null or fip_design_package in ('essential', 'signature'))
  );

comment on column public.pm_properties.fip_furniture_cost_cents is 'Itemized Furniture Cost. MRG invests up to $5,000; the owner pays anything above it directly.';
comment on column public.pm_properties.fip_start is 'Program start: ownership transfers to the owner 24 months later. Buyout = min(cost, $5,000) × months remaining ÷ 24.';

-- 5. CRM send-contract details (on the lead, like crm_contract_details_v1.sql).
alter table public.leads add column if not exists contract_owner_payment text null;
alter table public.leads add column if not exists contract_start_date date null;
alter table public.leads add column if not exists contract_property_size text null;
alter table public.leads add column if not exists contract_extra_rooms int null;
alter table public.leads add column if not exists contract_furniture_cost_cents int null;
alter table public.leads add column if not exists contract_floor_plan boolean null;

comment on column public.leads.contract_owner_payment is 'auto_deduction | invoice (how the owner pays MRG)';
comment on column public.leads.contract_start_date is 'Agreement start; null = the signing date';
comment on column public.leads.contract_property_size is '1 | 2 | 3 | 4 | 5 (Studio/1 bed … 5+ bed), for the Launch Package';
