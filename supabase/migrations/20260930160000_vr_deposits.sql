-- Ferienwohnungen phase 7: Kaution (security deposit).
--
-- * vr_properties.deposit_cents: deposit asked per stay (null = none);
--   deposit_before_code: the self check-in page keeps the door code locked
--   until the deposit is recorded as received.
-- * vr_deposits: one row per reservation — what was received (when, how) and
--   how it was settled after departure (refunded / withheld with a reason).
--   A deposit is not revenue (and not a Barumsatz); a withheld amount has to
--   be charged to the guest as a service by the front desk.
--
-- Idempotent.

alter table public.vr_properties add column if not exists deposit_cents integer;
alter table public.vr_properties add column if not exists deposit_before_code boolean not null default false;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_properties_deposit_check') then
    alter table public.vr_properties add constraint vr_properties_deposit_check check (deposit_cents is null or deposit_cents > 0);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reservations_hotel_id_id_key') then
    alter table public.reservations add constraint reservations_hotel_id_id_key unique (hotel_id, id);
  end if;
end $$;

create table if not exists public.vr_deposits (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null,
  received_cents integer not null,
  method text not null default 'cash',
  received_at timestamptz not null default now(),
  refunded_cents integer not null default 0,
  withheld_cents integer not null default 0,
  withheld_reason text,
  settled_at timestamptz,
  note text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint vr_deposits_one_per_reservation unique (hotel_id, reservation_id),
  constraint vr_deposits_received_check check (received_cents > 0),
  constraint vr_deposits_method_check check (method in ('cash', 'bank_transfer', 'card', 'other')),
  constraint vr_deposits_settlement_check check (refunded_cents >= 0 and withheld_cents >= 0 and refunded_cents + withheld_cents <= received_cents),
  constraint vr_deposits_withheld_reason_check check (withheld_cents = 0 or length(btrim(coalesce(withheld_reason, ''))) > 0)
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_deposits_reservation_fk') then
    alter table public.vr_deposits add constraint vr_deposits_reservation_fk
      foreign key (hotel_id, reservation_id) references public.reservations(hotel_id, id) on delete cascade;
  end if;
end $$;
create index if not exists vr_deposits_open_idx on public.vr_deposits (hotel_id) where settled_at is null;

drop trigger if exists set_vr_deposits_updated_at on public.vr_deposits;
create trigger set_vr_deposits_updated_at before update on public.vr_deposits
  for each row execute function public.set_updated_at();

alter table public.vr_deposits enable row level security;
drop policy if exists "vr_deposits_select_member" on public.vr_deposits;
create policy "vr_deposits_select_member" on public.vr_deposits
  for select to authenticated using (public.is_hotel_member(hotel_id));
drop policy if exists "vr_deposits_write_front" on public.vr_deposits;
create policy "vr_deposits_write_front" on public.vr_deposits
  for all to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager', 'front_office']));
grant select, insert, update, delete on public.vr_deposits to authenticated;
