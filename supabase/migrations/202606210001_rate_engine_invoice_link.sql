-- Link the operational reservation/category model to the configurable rate engine
-- so invoices can price accommodation from rate_calendar instead of the static
-- room_categories.base_price_cents. Both columns are optional: when unset the
-- invoice falls back to the category base price (backwards safe).

alter table public.room_categories
  add column if not exists room_type_id uuid references public.room_types(id) on delete set null;

alter table public.reservations
  add column if not exists rate_plan_id uuid references public.rate_plans(id) on delete set null;

create index if not exists room_categories_room_type_id_idx on public.room_categories(room_type_id);
create index if not exists reservations_rate_plan_id_idx on public.reservations(rate_plan_id);
