-- Phase 8: Payments and fiscalization seam.
-- Cash can be recorded now, but without a certified provider it is explicitly
-- unfiscalized and not a legally registered cash-register receipt.

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid references public.reservations(id) on delete set null,
  invoice_id uuid references public.invoices(id) on delete set null,
  type text not null check (type in ('charge','refund')),
  method text not null check (method in ('cash','card','bank_transfer','online')),
  amount_cents int not null check (amount_cents > 0),
  currency text not null,
  paid_at timestamptz not null default now(),
  reference text,
  notes text,
  fiscal_receipt_id text,
  fiscal_signature text,
  fiscal_status text check (fiscal_status in ('not_required','not_fiscalized','pending','signed','failed')),
  created_at timestamptz not null default now(),
  constraint payments_invoice_or_reservation check (invoice_id is not null or reservation_id is not null)
);

create index if not exists payments_hotel_id_idx on public.payments(hotel_id);
create index if not exists payments_invoice_id_idx on public.payments(invoice_id);
create index if not exists payments_reservation_id_idx on public.payments(reservation_id);
create index if not exists payments_hotel_paid_at_idx on public.payments(hotel_id, paid_at desc);

alter table public.payments enable row level security;

drop policy if exists "payments_select_member" on public.payments;
create policy "payments_select_member" on public.payments for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "payments_insert_member" on public.payments;
create policy "payments_insert_member" on public.payments for insert to authenticated with check (public.is_hotel_member(hotel_id));
drop policy if exists "payments_update_member" on public.payments;
create policy "payments_update_member" on public.payments for update to authenticated using (public.is_hotel_member(hotel_id)) with check (public.is_hotel_member(hotel_id));
drop policy if exists "payments_delete_member" on public.payments;
create policy "payments_delete_member" on public.payments for delete to authenticated using (public.is_hotel_member(hotel_id));

create or replace function public.enforce_payments_append_only()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payments are append-only; record a refund instead.' using errcode = '23514';
  end if;
  if current_setting('app.bypass_payment_fiscalization_update', true) = 'on' then
    if new.id = old.id and new.hotel_id = old.hotel_id and new.reservation_id is not distinct from old.reservation_id and new.invoice_id is not distinct from old.invoice_id and new.type = old.type and new.method = old.method and new.amount_cents = old.amount_cents and new.currency = old.currency and new.paid_at = old.paid_at and new.reference is not distinct from old.reference and new.notes is not distinct from old.notes and new.created_at = old.created_at then
      return new;
    end if;
  end if;
  raise exception 'Payments are append-only; only controlled fiscalization fields may be updated.' using errcode = '23514';
end;
$$;

drop trigger if exists enforce_payments_append_only on public.payments;
create trigger enforce_payments_append_only before update or delete on public.payments for each row execute function public.enforce_payments_append_only();
