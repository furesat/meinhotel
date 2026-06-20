-- Phase 10.1 PMS operations: unassigned reservations + append-only folio entries.

alter table public.reservations alter column room_id drop not null;
alter table public.reservations add column if not exists reservation_type text not null default 'overnight' check (reservation_type in ('overnight','day_use'));
alter table public.reservations add column if not exists checked_in_at timestamptz;
alter table public.reservations add column if not exists checked_out_at timestamptz;

create table if not exists public.folio_entries (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null references public.reservations(id) on delete cascade,
  invoice_id uuid references public.invoices(id) on delete set null,
  payment_id uuid references public.payments(id) on delete set null,
  source_entry_id uuid references public.folio_entries(id),
  entry_type text not null check (entry_type in ('charge','payment','refund','discount','transfer','split')),
  department_id uuid references public.departments(id) on delete set null,
  revenue_code_id uuid references public.revenue_codes(id) on delete set null,
  product_id uuid references public.products(id) on delete set null,
  description text not null,
  quantity numeric not null default 1,
  unit_price_gross_cents integer not null default 0,
  amount_cents integer not null,
  tax_rate_percent numeric not null default 0,
  posting_date date not null default current_date,
  target_window text not null default 'main',
  target_guest_id uuid references public.guests(id) on delete set null,
  notes text,
  audit_note text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint folio_entries_nonzero_amount check (amount_cents <> 0)
);

create index if not exists folio_entries_hotel_reservation_idx on public.folio_entries(hotel_id, reservation_id, posting_date);
create index if not exists folio_entries_invoice_idx on public.folio_entries(invoice_id);

alter table public.folio_entries enable row level security;

drop policy if exists "members can select folio entries" on public.folio_entries;
create policy "members can select folio entries" on public.folio_entries for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "members can insert folio entries" on public.folio_entries;
create policy "members can insert folio entries" on public.folio_entries for insert to authenticated with check (public.is_hotel_member(hotel_id));

create or replace function public.enforce_folio_entries_append_only()
returns trigger
language plpgsql
as $$
begin
  raise exception 'Folio entries are append-only.' using errcode = '22023';
end;
$$;

drop trigger if exists enforce_folio_entries_append_only on public.folio_entries;
create trigger enforce_folio_entries_append_only before update or delete on public.folio_entries for each row execute function public.enforce_folio_entries_append_only();
