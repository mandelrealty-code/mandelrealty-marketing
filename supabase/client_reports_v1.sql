-- Sprint 8: Reports tab, Report 1 (Revenue Potential Report). Admin only (Ryan and Shane).
-- Run in the ADMIN Supabase (qyowojkufarzhcpsiram) SQL editor. Safe to run more than once.
--
-- Only the admin server (service role) reads or writes these. RLS is on with no policies, and the bucket is private,
-- so nothing here is reachable with the public anon key.

create extension if not exists "pgcrypto";

-- One row per saved report.
create table if not exists public.client_reports (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by text not null default '',                 -- partner first name

  report_type text not null default 'revenue_potential'
    check (report_type in ('revenue_potential')),
  status text not null default 'draft'
    check (status in ('draft', 'needs_data', 'ready', 'sent')),
  sent_at timestamptz,                                 -- set by "Mark as sent"; nothing is emailed
  sent_by text not null default '',

  -- Who it's for: the CRM lead or the client (either, both or neither).
  lead_id uuid references public.leads (id) on delete set null,
  client_id uuid references public.pm_clients (id) on delete set null,

  -- Inputs from the New report screen: listing link, or address + bedrooms, bathrooms, max guests; owner name; uploads.
  inputs jsonb not null default '{}'::jsonb,
  -- The AirROI data used (subject listing, comparables as returned), and how many calls it took.
  airroi_results jsonb not null default '{}'::jsonb,
  airroi_calls integer not null default 0,
  -- The 5 to 8 comparables chosen by the comp rules, with links and the photo used.
  comps jsonb not null default '[]'::jsonb,
  -- Tier by numbers (revenue percentile) and by look (AI photo score), scenarios, gap, twin comparison.
  tiers jsonb not null default '{}'::jsonb,
  -- Text per page as shown and edited on the review screen.
  page_text jsonb not null default '{}'::jsonb,
  -- Page 6 rendering: not set up yet (fallback: top comp photo + gap list), awaiting approval, approved.
  rendering_status text not null default 'not_set_up'
    check (rendering_status in ('not_set_up', 'awaiting_approval', 'approved')),
  rendering jsonb not null default '{}'::jsonb,
  -- Partner-only notes, including AirROI coverage.
  internal_notes text not null default '',

  -- Files in the private client-reports bucket (paths, not URLs): property photos, the owner's 12-month data,
  -- the before/after Airbnb dashboard screenshots for the proof page, and the generated PDF.
  files jsonb not null default '{}'::jsonb,
  pdf_path text not null default '',
  pdf_generated_at timestamptz
);

create index if not exists client_reports_created_idx on public.client_reports (created_at desc);
create index if not exists client_reports_status_idx on public.client_reports (status);
create index if not exists client_reports_lead_idx on public.client_reports (lead_id);
create index if not exists client_reports_client_idx on public.client_reports (client_id);

alter table public.client_reports enable row level security;

-- Every AirROI call the admin makes, so a report's calls are counted and reports can be held to their own budget,
-- separate from the free report on the website (which shares the same API key).
create table if not exists public.airroi_calls (
  id uuid primary key default gen_random_uuid(),
  at timestamptz not null default now(),
  source text not null check (source in ('report', 'website', 'other')),
  report_id uuid references public.client_reports (id) on delete set null,
  endpoint text not null default '',
  cached boolean not null default false,
  ok boolean not null default true
);

create index if not exists airroi_calls_source_at_idx on public.airroi_calls (source, at desc);
create index if not exists airroi_calls_report_idx on public.airroi_calls (report_id);

alter table public.airroi_calls enable row level security;

-- Private storage for uploaded photos, owner data files, proof screenshots and generated PDFs.
insert into storage.buckets (id, name, public, file_size_limit)
values ('client-reports', 'client-reports', false, 26214400)
on conflict (id) do update set public = false;
