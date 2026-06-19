-- Phase 1 foundation for a multi-tenant Hotel PMS.
-- Scope: only hotels, hotel_members, auth/RLS infrastructure.

create extension if not exists pgcrypto;
create extension if not exists btree_gist;

create table if not exists public.hotels (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country text,
  timezone text not null,
  currency text not null default 'EUR',
  legal_name text,
  legal_address text,
  tax_id text,
  iban text,
  bic text,
  invoice_footer text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.hotel_members (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'owner',
  created_at timestamptz not null default now(),
  constraint hotel_members_unique_user_per_hotel unique (hotel_id, user_id),
  constraint hotel_members_role_check check (role in ('owner', 'staff'))
);

create index if not exists hotel_members_user_id_idx on public.hotel_members(user_id);
create index if not exists hotel_members_hotel_id_idx on public.hotel_members(hotel_id);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_hotels_updated_at on public.hotels;
create trigger set_hotels_updated_at
before update on public.hotels
for each row
execute function public.set_updated_at();

-- Helper functions prevent recursive RLS policies on hotel_members.
create or replace function public.is_hotel_member(target_hotel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.hotel_members hm
    where hm.hotel_id = target_hotel_id
      and hm.user_id = auth.uid()
  );
$$;

create or replace function public.hotel_has_no_members(target_hotel_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select not exists (
    select 1
    from public.hotel_members hm
    where hm.hotel_id = target_hotel_id
  );
$$;

grant execute on function public.is_hotel_member(uuid) to authenticated;
grant execute on function public.hotel_has_no_members(uuid) to authenticated;

alter table public.hotels enable row level security;
alter table public.hotel_members enable row level security;

-- HOTELS RLS
-- Users can create a new hotel row. They only gain read/update access after
-- inserting the first owner membership for that hotel.
drop policy if exists "authenticated users can create hotels" on public.hotels;
create policy "authenticated users can create hotels"
on public.hotels
for insert
to authenticated
with check (true);

drop policy if exists "members can select hotels" on public.hotels;
create policy "members can select hotels"
on public.hotels
for select
to authenticated
using (public.is_hotel_member(id));

drop policy if exists "members can update hotels" on public.hotels;
create policy "members can update hotels"
on public.hotels
for update
to authenticated
using (public.is_hotel_member(id))
with check (public.is_hotel_member(id));

drop policy if exists "members can delete hotels" on public.hotels;
create policy "members can delete hotels"
on public.hotels
for delete
to authenticated
using (public.is_hotel_member(id));

-- HOTEL_MEMBERS RLS
-- The first owner membership can be created only by the current user and only
-- while the hotel has zero members. This prevents joining somebody else's hotel.
drop policy if exists "users can create first owner membership" on public.hotel_members;
create policy "users can create first owner membership"
on public.hotel_members
for insert
to authenticated
with check (
  user_id = auth.uid()
  and role = 'owner'
  and public.hotel_has_no_members(hotel_id)
);

drop policy if exists "members can select hotel memberships" on public.hotel_members;
create policy "members can select hotel memberships"
on public.hotel_members
for select
to authenticated
using (
  user_id = auth.uid()
  or public.is_hotel_member(hotel_id)
);

drop policy if exists "members can update hotel memberships" on public.hotel_members;
create policy "members can update hotel memberships"
on public.hotel_members
for update
to authenticated
using (public.is_hotel_member(hotel_id))
with check (public.is_hotel_member(hotel_id));

drop policy if exists "members can delete hotel memberships" on public.hotel_members;
create policy "members can delete hotel memberships"
on public.hotel_members
for delete
to authenticated
using (public.is_hotel_member(hotel_id));
