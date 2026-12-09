-- Cleaning HST: some cleaning companies charge HST, some don't. This says whether MRG adds 13% HST to the
-- cleaning it bills the owner. Default true keeps every existing unit exactly as it was.
-- Run in the admin Supabase SQL editor BEFORE turning the switch off on any property.
alter table public.pm_properties add column if not exists cleaning_hst boolean not null default true;
comment on column public.pm_properties.cleaning_hst is 'true: 13% HST is added to cleaning billed to the owner. false: cleaning is billed as a flat fee with no HST.';
