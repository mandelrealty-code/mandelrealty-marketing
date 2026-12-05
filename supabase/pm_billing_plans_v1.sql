-- Billing plans v1: plan-aware billing terms, matching the Growth Partnership Agreement.
--   Plans: Standard 20% · Full Service 25% · Aligned Growth (10% / 35%) · Confidence Partner (5% / 45%) · Custom
--   Growth fee base = Net Booking Revenue (nightly + upsells − platform host fee); cleaning and taxes pass through.
--   Monthly benchmarks (fixed for the term), prorated down for owner-blocked nights.
--   Payment: automatic deduction (co-host payout at the lower rate, above-benchmark invoiced, overpayment credited) or monthly invoice.
--   Launch Package (Schedule L): size-based one-time fee + $20 per extra furnished room, paid A/B/C/D.
--     Option C (no upfront) adds 2 points to each fee rate for the whole agreement.
-- Run once in the admin Supabase SQL editor (project qyowojkufarzhcpsiram). Safe to re-run.

-- 1. Versioned terms carry the plan. For growth plans rate_bps = the "up to benchmark" rate and
--    above_bps = the "above benchmark" rate (both before any Launch option C bump), so existing
--    statement math keeps working.
alter table public.pm_commission_terms
  add column if not exists plan text not null default 'standard';
alter table public.pm_commission_terms
  add column if not exists above_bps int null;

alter table public.pm_commission_terms drop constraint if exists pm_commission_terms_plan_check;
alter table public.pm_commission_terms
  add constraint pm_commission_terms_plan_check
  check (plan in ('standard', 'full_service', 'aligned_growth', 'confidence_partner', 'custom'));

alter table public.pm_commission_terms drop constraint if exists pm_commission_terms_above_check;
alter table public.pm_commission_terms
  add constraint pm_commission_terms_above_check
  check (above_bps is null or (above_bps >= 0 and above_bps <= 10000));

-- Existing 25% terms become Full Service; other non-20% rates become Custom.
update public.pm_commission_terms set plan = 'full_service' where plan = 'standard' and rate_bps = 2500;
update public.pm_commission_terms set plan = 'custom' where plan = 'standard' and rate_bps not in (2000, 2500);

-- 2. Property-level settings (not versioned, like HST mode today).
alter table public.pm_properties add column if not exists cleaning_paid_by text not null default 'mrg';
alter table public.pm_properties add column if not exists cleaning_rate_cents int not null default 0;
alter table public.pm_properties add column if not exists cohost_payout_bps int null;
alter table public.pm_properties add column if not exists payment_method text not null default 'auto_deduction';
alter table public.pm_properties add column if not exists agreement_start date null;
alter table public.pm_properties add column if not exists agreement_term_months int not null default 12;
alter table public.pm_properties add column if not exists launch_package_cents int null;
alter table public.pm_properties add column if not exists launch_extra_rooms int not null default 0;
alter table public.pm_properties add column if not exists launch_payment text null;
alter table public.pm_properties add column if not exists launch_paid_on date null;

alter table public.pm_properties drop constraint if exists pm_properties_cleaning_paid_by_check;
alter table public.pm_properties
  add constraint pm_properties_cleaning_paid_by_check check (cleaning_paid_by in ('mrg', 'host'));
alter table public.pm_properties drop constraint if exists pm_properties_cleaning_rate_check;
alter table public.pm_properties
  add constraint pm_properties_cleaning_rate_check check (cleaning_rate_cents >= 0);
alter table public.pm_properties drop constraint if exists pm_properties_cohost_payout_check;
alter table public.pm_properties
  add constraint pm_properties_cohost_payout_check
  check (cohost_payout_bps is null or (cohost_payout_bps >= 0 and cohost_payout_bps <= 10000));
alter table public.pm_properties drop constraint if exists pm_properties_payment_method_check;
alter table public.pm_properties
  add constraint pm_properties_payment_method_check check (payment_method in ('auto_deduction', 'invoice'));
alter table public.pm_properties drop constraint if exists pm_properties_term_months_check;
alter table public.pm_properties
  add constraint pm_properties_term_months_check check (agreement_term_months between 1 and 120);
alter table public.pm_properties drop constraint if exists pm_properties_launch_check;
alter table public.pm_properties
  add constraint pm_properties_launch_check check (
    (launch_package_cents is null or launch_package_cents >= 0)
    and launch_extra_rooms >= 0
    and (launch_payment is null or launch_payment in ('at_signing', 'first_invoice', 'no_upfront', 'installments'))
  );

comment on column public.pm_properties.cleaning_paid_by is 'Who pays the cleaner: mrg or host (host = owner keeps their own cleaner). cleaning_fee_keeper says who keeps the guest cleaning fee.';
comment on column public.pm_properties.cleaning_rate_cents is 'Cleaner rate per turnover, used when MRG pays the cleaner and the host keeps the fee (billed to the host).';
comment on column public.pm_properties.cohost_payout_bps is 'Co-host payout % set on Airbnb/Hospitable (withheld automatically). null = not set.';
comment on column public.pm_properties.payment_method is 'auto_deduction = co-host payout split, remainder invoiced / credited monthly; invoice = monthly invoice, payable in 7 days.';
comment on column public.pm_properties.launch_payment is 'Schedule L: at_signing (A), first_invoice (B), no_upfront (C: +2 points on each fee rate for the agreement), installments (D: Affirm/Klarna).';

-- 3. Monthly benchmarks per property per year (growth plans). Fixed for the term.
create table if not exists public.pm_property_benchmarks (
  property_id uuid not null references public.pm_properties (id) on delete cascade,
  year int not null check (year between 2020 and 2100),
  month int not null check (month between 1 and 12),
  amount_cents int null check (amount_cents is null or amount_cents >= 0),
  source text not null default 'edited' check (source in ('last_year', 'market', 'edited')),
  -- Owner-blocked or unrentable nights (outside MRG's control): the benchmark drops in proportion.
  blocked_nights int not null default 0 check (blocked_nights between 0 and 31),
  updated_at timestamptz not null default now(),
  primary key (property_id, year, month)
);
alter table public.pm_property_benchmarks add column if not exists blocked_nights int not null default 0;

comment on table public.pm_property_benchmarks is 'Growth plan monthly Net Booking Revenue benchmarks; null amount = not set';

-- Server-only, same as the other pm_ tables: RLS on, no policies.
alter table public.pm_property_benchmarks enable row level security;
