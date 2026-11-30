-- WhatsApp welcome in Handoff: record when the welcome was marked sent and which template was used.
-- Run on the ADMIN Supabase project (qyowojkufarzhcpsiram). Safe to re-run.
-- Nothing is sent from the app; the message is copied and pasted into WhatsApp by hand.

alter table public.onboarding_unit_handoff
  add column if not exists welcome_sent_at timestamptz,
  add column if not exists welcome_template text;
