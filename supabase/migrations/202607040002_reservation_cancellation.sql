-- Cancellation details on reservations: which typed reason (Settings →
-- Definitions → Reasons) a cancellation / no-show was filed under, the free
-- note, and when it happened. Enables the "cancellation reason required"
-- setting (resDefaultCancelReasonRequired) and reporting.
--
-- Idempotent: safe to re-run. The composite FK needs unique (hotel_id, id) on
-- reasons — added here, mirroring markets/segments/source_codes.

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reasons_hotel_id_id_key'
      AND conrelid = 'public.reasons'::regclass
  ) THEN
    ALTER TABLE public.reasons ADD CONSTRAINT reasons_hotel_id_id_key UNIQUE (hotel_id, id);
  END IF;
END $$;

alter table public.reservations
  add column if not exists cancellation_reason_id uuid,
  add column if not exists cancellation_note text,
  add column if not exists cancelled_at timestamptz;

-- Same-hotel guard (composite FK), plain NO ACTION: deleting an in-use reason
-- is blocked and the app deactivates it instead — avoids the Postgres-15-only
-- SET NULL (col) syntax.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'reservations_cancellation_reason_same_hotel_fk'
      AND conrelid = 'public.reservations'::regclass
  ) THEN
    ALTER TABLE public.reservations
      ADD CONSTRAINT reservations_cancellation_reason_same_hotel_fk
      FOREIGN KEY (hotel_id, cancellation_reason_id) REFERENCES public.reasons (hotel_id, id);
  END IF;
END $$;

create index if not exists reservations_cancellation_reason_id_idx
  on public.reservations(cancellation_reason_id);
