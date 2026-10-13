-- Deterministic folio link release on invoice / payment delete.
--
-- folio_entries.invoice_id (and payment_id) carries two foreign keys: the
-- single-column one ON DELETE SET NULL and the same-hotel composite one
-- (hotel_id, invoice_id) NO ACTION. Both act through internal AFTER triggers
-- that fire in NAME order, and their names embed the trigger OID
-- ("RI_ConstraintTrigger_a_<oid>"), compared as text. Whether SET NULL runs
-- before the NO ACTION check therefore depended on the OIDs of the database:
-- once they crossed a digit boundary (99999 → 100000) the check ran first and
-- the delete failed with folio_entries_hotel_invoice_fkey. It showed up as an
-- intermittent CI failure (invoice_folio.sql) on fresh clusters.
--
-- A BEFORE DELETE trigger now releases the link first, so neither FK finds a
-- referencing row and the order no longer matters. It runs after the existing
-- BEFORE triggers (name order: enforce_* < release_*), so immutability and
-- append-only guards still reject what they rejected before. Behaviour is
-- unchanged: folio_entries stay append-only, so in normal operation such a
-- delete is still refused by that guard.
--
-- Idempotent.

create or replace function public.release_folio_invoice_link()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.folio_entries set invoice_id = null
  where hotel_id = old.hotel_id and invoice_id = old.id;
  return old;
end;
$$;

create or replace function public.release_folio_payment_link()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  update public.folio_entries set payment_id = null
  where hotel_id = old.hotel_id and payment_id = old.id;
  return old;
end;
$$;

revoke all on function public.release_folio_invoice_link() from public, anon, authenticated;
revoke all on function public.release_folio_payment_link() from public, anon, authenticated;

drop trigger if exists release_folio_invoice_link on public.invoices;
create trigger release_folio_invoice_link before delete on public.invoices
  for each row execute function public.release_folio_invoice_link();

drop trigger if exists release_folio_payment_link on public.payments;
create trigger release_folio_payment_link before delete on public.payments
  for each row execute function public.release_folio_payment_link();
