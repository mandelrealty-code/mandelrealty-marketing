-- Onboarding one screen (mrg-onboarding-unit-one-screen.html): stages hold filled-in fields instead of checklists.
-- Run in the ADMIN Supabase (qyowojkufarzhcpsiram) SQL editor. Do not auto-run from the app. Safe to run twice.
--
-- onboarding_unit_fields  one row per answered field on a unit, e.g.
--   'photo.shoot_date'      {"v":"2026-12-04"}
--   'photo.photographer'    {"v":"[Name]"}
--   'soft.airbnb'           {"v":"airbnb.ca/rooms/…","subs":{"Photos":true,"Title":false}}
--   'bench.months'          {"v":[1200,1350,…]}            (12 monthly benchmarks)
-- and one row per field group (section) for its meta:
--   'sec:photo:0'           {"na":false,"note":"…","assignee":"Shane","due":"2026-12-05"}
--
-- Values that already have a home keep it: handoff details (onboarding_unit_handoff), uploads (onboarding_unit_docs),
-- furniture lines (onboarding_line_items), stage approvals (onboarding_unit_stages), go-live (onboarding_golive_*),
-- procurement (cleaner owner report). Clearing a field deletes its row.

create table if not exists public.onboarding_unit_fields (
  id uuid primary key default gen_random_uuid(),
  unit_id uuid not null references public.onboarding_units (id) on delete cascade,
  field_key text not null,
  value jsonb not null default '{}'::jsonb,
  updated_by text not null default 'Admin',
  updated_at timestamptz not null default now(),
  unique (unit_id, field_key)
);

create index if not exists onboarding_unit_fields_unit_idx on public.onboarding_unit_fields (unit_id);

-- Server-only, like the other onboarding tables: RLS on, no policies (the app uses the service-role key).
alter table public.onboarding_unit_fields enable row level security;
