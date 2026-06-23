-- Payment idempotency.
--
-- recordPayment had no protection against duplicate submits: a double-click, a
-- browser retry, or a flaky network re-POST would each insert a *separate*
-- payment row, silently overstating how much a guest has paid. In a PMS that is
-- a real money bug.
--
-- We add a nullable idempotency_key supplied by the client (one stable UUID per
-- rendered payment form). A partial unique index makes a repeat insert with the
-- same key fail with a unique violation, which the server action then treats as
-- "already recorded" instead of inserting a duplicate.
--
-- The column is nullable and the index is partial (WHERE key IS NOT NULL) so any
-- existing rows and any callers that do not yet send a key keep working.

alter table public.payments
  add column if not exists idempotency_key text;

create unique index if not exists payments_idempotency_key_unique
  on public.payments (idempotency_key)
  where idempotency_key is not null;
