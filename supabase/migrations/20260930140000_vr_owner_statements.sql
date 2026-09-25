-- Ferienwohnungen phase 4: Eigentümerabrechnung (owner statement).
--
-- The statement itself is computed (stays, invoices, cleaning fee,
-- commission). vr_owner_entries holds what the PMS cannot know: revenue that
-- arrived outside our invoices (e.g. an Airbnb payout — iCal carries no
-- price), expenses charged to the owner, and payouts already made. Owner and
-- manager only: it is the owner's money.
--
-- Idempotent.

create table if not exists public.vr_owner_entries (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  property_id uuid not null,
  month text not null,
  kind text not null,
  description text not null,
  amount_cents integer not null,
  tax_rate_percent numeric(5,2) not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  constraint vr_owner_entries_month_check check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  constraint vr_owner_entries_kind_check check (kind in ('revenue', 'expense', 'payout')),
  constraint vr_owner_entries_amount_check check (amount_cents > 0),
  constraint vr_owner_entries_tax_check check (tax_rate_percent >= 0 and tax_rate_percent <= 100),
  constraint vr_owner_entries_description_check check (length(btrim(description)) > 0)
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_owner_entries_property_fk') then
    alter table public.vr_owner_entries add constraint vr_owner_entries_property_fk
      foreign key (hotel_id, property_id) references public.vr_properties(hotel_id, id) on delete cascade;
  end if;
end $$;
create index if not exists vr_owner_entries_property_month_idx on public.vr_owner_entries (hotel_id, property_id, month);

alter table public.vr_owner_entries enable row level security;
drop policy if exists "vr_owner_entries_manager" on public.vr_owner_entries;
create policy "vr_owner_entries_manager" on public.vr_owner_entries
  for all to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager']));
grant select, insert, update, delete on public.vr_owner_entries to authenticated;
