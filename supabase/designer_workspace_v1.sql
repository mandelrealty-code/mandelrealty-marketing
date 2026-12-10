-- Designer workspace: furniture plans and upgrades, from brief to delivered.
-- Adds the "designer" staff type and four server-only tables. Safe to run twice.
-- Run in the admin Supabase SQL editor (project qyowojkufarzhcpsiram).

alter table public.pm_team_members drop constraint if exists pm_team_members_staff_type_check;
alter table public.pm_team_members
  add constraint pm_team_members_staff_type_check
  check (staff_type in ('', 'onboarder', 'va', 'software', 'booker', 'operations', 'partner', 'appointment_setter', 'designer'));

-- One project per furnish or upgrade job.
create table if not exists public.design_projects (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unit_id uuid null references public.onboarding_units (id) on delete set null,
  client_id uuid null references public.pm_clients (id) on delete set null,
  address text not null,
  client_label text not null default '',
  kind text not null default 'full' check (kind in ('full', 'upgrade')),
  designer text not null default '',                  -- roster display name of the assigned designer
  budget numeric not null default 0,
  beds int null,
  guests int null,
  plan text not null default '',
  reason text not null default '',                    -- upgrades: why
  goal text not null default '',                      -- upgrades: what we want to improve
  floor_plan_url text not null default '',
  floor_plan_app text not null default '',            -- Magicplan, Polycam, other
  floor_plan_note text not null default '',
  measurements jsonb not null default '[]'::jsonb,    -- [{ "room": "Living room", "size": "4.2 x 3.8 m" }]
  due_on date null,
  -- 0 Brief, 1 Review inputs, 2 Shopping report, 3 Approval, 4 Client confirms, 5 Ordering, 6 Delivered
  step int not null default 0 check (step between 0 and 6),
  submitted_at timestamptz null,
  approved_at timestamptz null,
  approved_by text not null default '',
  sent_to_client_at timestamptz null,
  client_confirmed_at timestamptz null,
  partner_note text not null default '',
  installed_on date null,                             -- starts the 30 and 60 day clock
  client_token text not null default encode(gen_random_bytes(16), 'hex'),
  impact jsonb not null default '{}'::jsonb,          -- { "before": {...}, "after30": {...}, "after60": {...} }
  archived boolean not null default false
);
create unique index if not exists design_projects_token_idx on public.design_projects (client_token);
create index if not exists design_projects_designer_idx on public.design_projects (designer, archived);

-- Shopping lines, grouped by room.
create table if not exists public.design_lines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  project_id uuid not null references public.design_projects (id) on delete cascade,
  room text not null default '',
  name text not null,
  why text not null default '',
  qty int not null default 1,
  sort int not null default 0,
  pick_rank int null check (pick_rank between 1 and 3),   -- the option Shane and Ryan chose
  partner_flag text not null default '',                  -- partner note asking for a change
  client_decision text null check (client_decision in ('yes', 'no')),
  client_comment text not null default '',
  order_status text not null default 'todo' check (order_status in ('todo', 'ordered', 'shipped', 'delivered')),
  order_ref text not null default '',
  expected_on date null,
  received_by text not null default '',
  received_on date null
);
create index if not exists design_lines_project_idx on public.design_lines (project_id, sort);

-- Up to three ranked choices per line: 1st, 2nd, 3rd.
create table if not exists public.design_options (
  id uuid primary key default gen_random_uuid(),
  line_id uuid not null references public.design_lines (id) on delete cascade,
  rank int not null check (rank between 1 and 3),
  store text not null default '',
  link text not null default '',
  price numeric not null default 0,
  note text not null default '',
  unique (line_id, rank)
);

alter table public.design_projects enable row level security;
alter table public.design_lines enable row level security;
alter table public.design_options enable row level security;
