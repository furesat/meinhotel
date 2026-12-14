-- The existing single-column SET NULL and composite NO ACTION FKs can fire
-- in an incompatible order on parent deletion. PostgreSQL 15+ supports a
-- column list for SET NULL: preserve hotel_id and tenant validation while
-- nulling only the nullable parent reference. Keep reservation FK restrictive,
-- and keep all financial authorization/immutability triggers enabled.
-- No data is deleted or updated by this migration itself.
begin;
set local lock_timeout = '5s';

alter table public.folio_entries
  drop constraint if exists folio_entries_hotel_invoice_fkey,
  drop constraint if exists folio_entries_hotel_payment_fkey,
  add constraint folio_entries_hotel_invoice_fkey
    foreign key (hotel_id, invoice_id)
    references public.invoices (hotel_id, id) on delete set null (invoice_id),
  add constraint folio_entries_hotel_payment_fkey
    foreign key (hotel_id, payment_id)
    references public.payments (hotel_id, id) on delete set null (payment_id);
commit;
