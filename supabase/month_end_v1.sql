-- Month end v1: QuickBooks customer link on the client + one send record per client per month.
-- Nothing here sends anything. A row only becomes 'sent' after a partner confirms Send.

alter table pm_clients
  add column if not exists qbo_customer_id text,
  add column if not exists qbo_customer_name text,
  add column if not exists qbo_realm_id text,
  add column if not exists qbo_linked_at timestamptz,
  add column if not exists qbo_linked_by text;

create table if not exists pm_month_end_sends (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references pm_clients(id) on delete cascade,
  year_month text not null check (year_month ~ '^\d{4}-\d{2}$'),
  -- draft: edited/saved; approved: partner approved; sending: in flight (blocks a second send);
  -- sent: done; failed: QuickBooks or email error, can be retried.
  status text not null default 'draft' check (status in ('draft', 'approved', 'sending', 'sent', 'failed')),
  kind text check (kind in ('invoice', 'report_only')),
  email_to text,
  email_subject text,
  email_message text,
  approved_by text,
  approved_at timestamptz,
  sent_by text,
  sent_at timestamptz,
  qbo_realm_id text,
  qbo_invoice_id text,
  qbo_doc_number text,
  invoice_total_cents integer,
  report_net_cents integer,
  report_tie jsonb,
  error text,
  intuit_tid text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (client_id, year_month)
);

alter table pm_month_end_sends enable row level security;
