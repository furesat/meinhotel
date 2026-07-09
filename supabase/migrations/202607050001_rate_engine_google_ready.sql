-- Bridge the configurable rate engine to the hotel's definition tables and add
-- board (meal) supplement pricing — the pieces needed so a reservation's
-- board type + rate type resolve a rate plan automatically, and so rates can
-- be exported per Google Hotel ARI conventions later (booking-engine phase).
--
-- Idempotent: safe to re-run.

alter table public.rate_plans
  -- Which board (pansiyon) definition this plan sells. meal_plan keeps the
  -- OTA/Google code (RO/BB/HB/FB/AI) for feeds; this links the hotel's own list.
  add column if not exists board_type_id uuid references public.board_types(id) on delete set null,
  -- Which rate type (fiyat tipi) definition this plan implements.
  add column if not exists rate_type_id uuid references public.rate_types(id) on delete set null,
  -- Board supplements per night, added on top of the room rate.
  add column if not exists adult_meal_cents integer not null default 0,
  add column if not exists child_meal_cents integer not null default 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'rate_plans_meal_cents_check'
      AND conrelid = 'public.rate_plans'::regclass
  ) THEN
    ALTER TABLE public.rate_plans
      ADD CONSTRAINT rate_plans_meal_cents_check
      CHECK (adult_meal_cents >= 0 AND child_meal_cents >= 0);
  END IF;
END $$;

create index if not exists rate_plans_board_type_id_idx on public.rate_plans(board_type_id);
create index if not exists rate_plans_rate_type_id_idx on public.rate_plans(rate_type_id);
