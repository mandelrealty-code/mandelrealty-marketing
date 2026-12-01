-- Onboarding one screen, slice 2: the Furniture Plan sourcing list shows Room · Item · Store · Estimate.
-- Adds the store to each furniture line. Safe to run more than once.
-- Run on the admin project (qyowojkufarzhcpsiram).

ALTER TABLE onboarding_line_items
  ADD COLUMN IF NOT EXISTS store text NOT NULL DEFAULT '';
