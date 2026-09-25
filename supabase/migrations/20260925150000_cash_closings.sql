-- Cashier drawer closings ("kasa kapanışı").
--
-- At the end of a shift the cashier counts the drawer. The row freezes what the
-- system expected (opening float + the cashier's net cash of the day), what was
-- counted and the over/short difference, plus the per-method totals at that
-- moment. Closings are an audit record: append-only (no update / delete), and
-- a cashier can only close their OWN drawer.
--
-- Idempotent: safe to run more than once.

create table if not exists public.cash_closings (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  business_date date not null,
  cashier_user_id uuid not null references auth.users(id),
  currency text not null,
  opening_float_cents integer not null default 0,
  expected_cash_cents integer not null,
  counted_cash_cents integer not null,
  difference_cents integer not null,
  totals jsonb not null default '{}'::jsonb,
  payment_count integer not null default 0,
  note text,
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'cash_closings_one_per_day') then
    alter table public.cash_closings add constraint cash_closings_one_per_day
      unique (hotel_id, business_date, cashier_user_id, currency);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cash_closings_currency_check') then
    alter table public.cash_closings add constraint cash_closings_currency_check
      check (currency = upper(currency) and currency ~ '^[A-Z]{3}$');
  end if;
  if not exists (select 1 from pg_constraint where conname = 'cash_closings_math_check') then
    alter table public.cash_closings add constraint cash_closings_math_check
      check (difference_cents = counted_cash_cents - (opening_float_cents + expected_cash_cents));
  end if;
end $$;

create index if not exists cash_closings_hotel_date_idx on public.cash_closings (hotel_id, business_date desc);

-- Append-only: a closing is never edited or deleted.
create or replace function public.cash_closings_append_only()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
begin
  raise exception 'cash_closing_immutable' using errcode = '42501';
end;
$$;

drop trigger if exists cash_closings_append_only on public.cash_closings;
create trigger cash_closings_append_only
  before update or delete on public.cash_closings
  for each row execute function public.cash_closings_append_only();

alter table public.cash_closings enable row level security;

drop policy if exists "cash_closings_select_member" on public.cash_closings;
create policy "cash_closings_select_member" on public.cash_closings
  for select to authenticated using (public.is_hotel_member(hotel_id));

-- Mirrors PERMISSION_MATRIX["cash.close"]; only one's own drawer.
drop policy if exists "cash_closings_insert_own" on public.cash_closings;
create policy "cash_closings_insert_own" on public.cash_closings
  for insert to authenticated
  with check (
    cashier_user_id = auth.uid()
    and public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office', 'accounting'])
  );

grant select, insert on public.cash_closings to authenticated;
