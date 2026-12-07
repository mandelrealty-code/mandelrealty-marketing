-- Billing month checks: per property per month, set from the Billing card.
--  * bill_missed_cleaning: when the guest wasn't charged a cleaning fee and MRG keeps the fee,
--    MRG paid the cleaner out of pocket. On = add those cleans to the owner's statement for the month.
--  * checked_codes: reservation codes ticked as "matches Airbnb" while reviewing the month.
create table if not exists public.pm_billing_month_checks (
  property_id uuid not null references public.pm_properties (id) on delete cascade,
  year_month text not null check (year_month ~ '^\d{4}-\d{2}$'),
  bill_missed_cleaning boolean not null default false,
  checked_codes text[] not null default '{}',
  updated_at timestamptz not null default now(),
  updated_by text null,
  primary key (property_id, year_month)
);

comment on table public.pm_billing_month_checks is 'Billing card month review: bill missed cleaning fees to owner, and stays ticked as matching Airbnb.';

-- Server-only, same as the other pm_ tables: RLS on, no policies.
alter table public.pm_billing_month_checks enable row level security;
