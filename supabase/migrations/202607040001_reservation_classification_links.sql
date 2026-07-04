-- Link reservations to their classification master data (market / segment /
-- source). These mirror the existing board_type_id / rate_type_id / agency_id
-- columns, but use a composite (hotel_id, <ref>_id) foreign key so a reservation
-- can only reference a market/segment/source that belongs to the SAME hotel —
-- closing the cross-tenant gap the plain single-column FKs leave open.
--
-- Idempotent: safe to re-run. Composite FK targets need a unique (hotel_id, id)
-- key; segment_groups already has one, markets/segments/source_codes get it here.

-- 1) Unique (hotel_id, id) keys so the composite FKs have something to point at.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['markets','segments','source_codes'] LOOP
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conname = format('%s_hotel_id_id_key', t)
        AND conrelid = format('public.%I', t)::regclass
    ) THEN
      EXECUTE format('alter table public.%I add constraint %I unique (hotel_id, id)', t, format('%s_hotel_id_id_key', t));
    END IF;
  END LOOP;
END $$;

-- 2) The reservation columns (nullable — classification is optional unless a
--    "required" setting is on, which the app enforces).
alter table public.reservations
  add column if not exists market_id uuid,
  add column if not exists segment_id uuid,
  add column if not exists source_id uuid;

-- 3) Same-hotel composite FKs. Plain (NO ACTION) so deleting an in-use
--    market/segment/source is blocked and the app deactivates it instead —
--    avoids the Postgres-15-only SET NULL (col) syntax.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservations_market_same_hotel_fk' AND conrelid = 'public.reservations'::regclass) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_market_same_hotel_fk
      FOREIGN KEY (hotel_id, market_id) REFERENCES public.markets (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservations_segment_same_hotel_fk' AND conrelid = 'public.reservations'::regclass) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_segment_same_hotel_fk
      FOREIGN KEY (hotel_id, segment_id) REFERENCES public.segments (hotel_id, id);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservations_source_same_hotel_fk' AND conrelid = 'public.reservations'::regclass) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_source_same_hotel_fk
      FOREIGN KEY (hotel_id, source_id) REFERENCES public.source_codes (hotel_id, id);
  END IF;
END $$;

create index if not exists reservations_market_id_idx on public.reservations(market_id);
create index if not exists reservations_segment_id_idx on public.reservations(segment_id);
create index if not exists reservations_source_id_idx on public.reservations(source_id);
