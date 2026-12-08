-- QuickBooks Online connection (one company). Admin DB only.
-- Tokens are stored AES-256-GCM encrypted by the server (shared/qbo/tokens.ts); never sent to the browser.
-- QuickBooks data is never passed to Copilot or any AI (commitment made in the Intuit app assessment).

create table if not exists qbo_connection (
  id smallint primary key default 1 check (id = 1),
  env text not null check (env in ('sandbox', 'production')),
  realm_id text not null,
  company_name text,
  refresh_token_enc text not null,
  refresh_expires_at timestamptz,
  access_token_enc text,
  access_expires_at timestamptz,
  connected_by text,
  connected_at timestamptz not null default now(),
  -- Invoice defaults: QuickBooks Item ids per invoice line, tax code id, term id.
  defaults jsonb not null default '{}'::jsonb,
  -- Last QuickBooks error, with intuit_tid for Intuit support.
  last_error text,
  last_intuit_tid text,
  last_error_at timestamptz,
  updated_at timestamptz not null default now()
);

alter table qbo_connection enable row level security;
-- No policies: only the service role (server) can read or write.
