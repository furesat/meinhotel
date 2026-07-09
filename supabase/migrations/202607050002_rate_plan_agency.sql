-- Agency-specific pricing: a rate plan can belong to one agency (acente).
-- Semantics used across the app:
--   agency_id = NULL  → generic plan, sellable on every channel
--   agency_id = X     → private price list of agency X: only that agency's
--                       reservations / the booking engine configured with that
--                       online agency ever see or get these prices.
-- Idempotent: safe to re-run.

alter table public.rate_plans
  add column if not exists agency_id uuid references public.agencies(id) on delete set null;

create index if not exists rate_plans_agency_id_idx on public.rate_plans(agency_id);
