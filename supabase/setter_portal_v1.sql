-- Sprint 6: Appointment setter portal + setter numbers on Team.
-- Run in the admin Supabase SQL editor (project qyowojkufarzhcpsiram). Do not run from deploy.
-- Safe to run more than once.

-- 1. New staff type ---------------------------------------------------------
alter table public.pm_team_members
  drop constraint if exists pm_team_members_staff_type_check;

alter table public.pm_team_members
  add constraint pm_team_members_staff_type_check
  check (staff_type in ('', 'onboarder', 'va', 'software', 'booker', 'operations', 'partner', 'appointment_setter'));

-- 2. Per-call setter fields on lead_calls ----------------------------------
-- All times are written by the server from Twilio status callbacks, never by the browser.
alter table public.lead_calls
  add column if not exists setter_user_id uuid null references public.staff_users (id) on delete set null,
  add column if not exists setter_name text not null default '',
  add column if not exists dial_started_at timestamptz null,   -- setter pressed Call (server time)
  add column if not exists answered_at timestamptz null,       -- lead leg answered
  add column if not exists ended_at timestamptz null,          -- whole call finished
  add column if not exists setter_left_at timestamptz null,    -- setter hung up or left (e.g. after transfer to Ryan)
  add column if not exists billable_seconds integer null,      -- dial_started_at → setter_left_at (or ended_at)
  add column if not exists talk_seconds integer null,          -- answered_at → setter_left_at (0 if never answered)
  add column if not exists outcome text null
    check (outcome is null or outcome in (
      'booked', 'call_back', 'voicemail', 'no_answer', 'not_interested', 'wrong_number', 'transferred'
    )),
  add column if not exists outcome_note text not null default '',
  add column if not exists outcome_at timestamptz null,
  add column if not exists booked_slot_iso timestamptz null;

create index if not exists lead_calls_setter_created_idx
  on public.lead_calls (setter_user_id, created_at desc)
  where setter_user_id is not null;

comment on column public.lead_calls.billable_seconds is
  'Setter billable time: dial start to the setter hanging up or leaving. Unanswered attempts count.';
comment on column public.lead_calls.talk_seconds is
  'Setter talk time: lead answered to the setter leaving. 0 when not answered.';

-- 3. Live claim on a lead + speed-to-lead credit -----------------------------
alter table public.leads
  add column if not exists claimed_by_user_id uuid null references public.staff_users (id) on delete set null,
  add column if not exists claimed_by_name text not null default '',
  add column if not exists claimed_at timestamptz null,
  add column if not exists claim_expires_at timestamptz null,
  add column if not exists claim_call_id uuid null,
  add column if not exists first_setter_call_at timestamptz null,
  add column if not exists first_setter_user_id uuid null references public.staff_users (id) on delete set null,
  add column if not exists setter_alert_sent_at timestamptz null;

create index if not exists leads_claimed_by_idx
  on public.leads (claimed_by_user_id)
  where claimed_by_user_id is not null;

-- Atomic claim: succeeds when the lead is free, the claim has expired, or the same setter holds it.
-- Returns the holder after the attempt; the caller compares holder_id with its own id.
create or replace function public.claim_lead_for_call(
  p_lead_id uuid,
  p_user_id uuid,
  p_name text,
  p_ttl_seconds integer default 1800
)
returns table (ok boolean, holder_id uuid, holder_name text, holder_since timestamptz)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
begin
  update public.leads
     set claimed_by_user_id = p_user_id,
         claimed_by_name = coalesce(p_name, ''),
         claimed_at = v_now,
         claim_expires_at = v_now + make_interval(secs => greatest(p_ttl_seconds, 60)),
         claim_call_id = null,
         first_setter_call_at = coalesce(first_setter_call_at, v_now),
         first_setter_user_id = coalesce(first_setter_user_id, p_user_id)
   where id = p_lead_id
     and (claimed_by_user_id is null
          or claim_expires_at is null
          or claim_expires_at < v_now
          or claimed_by_user_id = p_user_id);

  if found then
    return query select true, p_user_id, coalesce(p_name, ''), v_now;
  else
    return query
      select false, l.claimed_by_user_id, l.claimed_by_name, l.claimed_at
        from public.leads l where l.id = p_lead_id;
  end if;
end;
$$;

-- Release only if this caller (or this call) still holds it.
create or replace function public.release_lead_claim(p_lead_id uuid, p_user_id uuid)
returns void
language sql
security definer
set search_path = public
as $$
  update public.leads
     set claimed_by_user_id = null, claimed_by_name = '', claimed_at = null,
         claim_expires_at = null, claim_call_id = null
   where id = p_lead_id and claimed_by_user_id = p_user_id;
$$;

revoke all on function public.claim_lead_for_call(uuid, uuid, text, integer) from public, anon, authenticated;
revoke all on function public.release_lead_claim(uuid, uuid) from public, anon, authenticated;

-- 4. Setter alert settings ----------------------------------------------------
alter table public.staff_users
  add column if not exists alert_push boolean not null default true,
  add column if not exists alert_sms boolean not null default false,
  add column if not exists alert_phone text not null default '';

create table if not exists public.staff_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  staff_user_id uuid not null references public.staff_users (id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  user_agent text not null default '',
  last_ok_at timestamptz null,
  failed_at timestamptz null
);

create unique index if not exists staff_push_subscriptions_endpoint_uidx
  on public.staff_push_subscriptions (endpoint);
create index if not exists staff_push_subscriptions_staff_idx
  on public.staff_push_subscriptions (staff_user_id);

-- Server-only, same as the other staff tables: RLS on, no policies.
alter table public.staff_push_subscriptions enable row level security;
