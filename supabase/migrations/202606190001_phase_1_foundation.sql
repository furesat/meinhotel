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
set search_path = public, pg_temp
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
set search_path = public, pg_temp
as $$
  select not exists (
    select 1
    from public.hotel_members hm
    where hm.hotel_id = target_hotel_id
  );
$$;

create or replace function public.create_hotel_with_owner(
  hotel_name text,
  hotel_country text default null,
  hotel_timezone text default null,
  hotel_currency text default 'EUR',
  hotel_legal_name text default null,
  hotel_legal_address text default null,
  hotel_tax_id text default null,
  hotel_iban text default null,
  hotel_bic text default null,
  hotel_invoice_footer text default null
)
returns uuid
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  current_user_id uuid := auth.uid();
  new_hotel_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication is required' using errcode = '28000';
  end if;

  if nullif(btrim(hotel_name), '') is null then
    raise exception 'Hotel name is required' using errcode = '22023';
  end if;

  if nullif(btrim(coalesce(hotel_timezone, '')), '') is null then
    raise exception 'Timezone is required' using errcode = '22023';
  end if;

  if hotel_country is not null and btrim(hotel_country) !~ '^[A-Z]{2}$' then
    raise exception 'Country must be an ISO 3166-1 alpha-2 code' using errcode = '22023';
  end if;

  if btrim(coalesce(hotel_currency, '')) !~ '^[A-Z]{3}$' then
    raise exception 'Currency must be an ISO 4217 code' using errcode = '22023';
  end if;

  insert into public.hotels (
    name,
    country,
    timezone,
    currency,
    legal_name,
    legal_address,
    tax_id,
    iban,
    bic,
    invoice_footer
  ) values (
    btrim(hotel_name),
    nullif(btrim(hotel_country), ''),
    btrim(hotel_timezone),
    btrim(hotel_currency),
    nullif(btrim(hotel_legal_name), ''),
    nullif(btrim(hotel_legal_address), ''),
    nullif(btrim(hotel_tax_id), ''),
    nullif(btrim(hotel_iban), ''),
    nullif(btrim(hotel_bic), ''),
    nullif(btrim(hotel_invoice_footer), '')
  ) returning id into new_hotel_id;

  insert into public.hotel_members (hotel_id, user_id, role)
  values (new_hotel_id, current_user_id, 'owner');

  return new_hotel_id;
end;
$$;

grant execute on function public.is_hotel_member(uuid) to authenticated;
grant execute on function public.hotel_has_no_members(uuid) to authenticated;
revoke all on function public.create_hotel_with_owner(text, text, text, text, text, text, text, text, text, text) from public;
grant execute on function public.create_hotel_with_owner(text, text, text, text, text, text, text, text, text, text) to authenticated;

alter table public.hotels enable row level security;
alter table public.hotel_members enable row level security;

-- Direct tenant bootstrap inserts are intentionally denied by omission: there are
-- no INSERT policies for authenticated clients on hotels or hotel_members.
-- Hotel creation must go through public.create_hotel_with_owner(...), which is a
-- SECURITY DEFINER function with an explicit search_path, uses auth.uid(), and
-- atomically inserts the hotel plus the owner membership before returning the
-- created hotel UUID.
drop policy if exists "authenticated users can create hotels" on public.hotels;
drop policy if exists "users can create first owner membership" on public.hotel_members;

-- HOTELS RLS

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
