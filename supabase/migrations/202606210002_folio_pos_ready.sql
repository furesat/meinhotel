-- POS readiness: tag the origin of every folio movement so a future POS / bar /
-- restaurant terminal can post sales onto the guest folio through the same seam
-- and reports can split front-desk vs. POS revenue. Existing rows default to
-- 'front_desk'. `external_ref` carries the POS check / ticket id when present.

alter table public.folio_entries
  add column if not exists source text not null default 'front_desk',
  add column if not exists external_ref text;

create index if not exists folio_entries_hotel_source_idx on public.folio_entries(hotel_id, source);
create index if not exists folio_entries_hotel_posting_date_idx on public.folio_entries(hotel_id, posting_date);
