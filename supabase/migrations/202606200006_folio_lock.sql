-- Phase 3 folio locking: a locked reservation folio becomes read-only for
-- front-office users while preserving append-only accounting history.
alter table public.reservations
  add column if not exists folio_locked boolean not null default false;

create index if not exists reservations_hotel_id_folio_locked_idx
  on public.reservations(hotel_id, folio_locked);
