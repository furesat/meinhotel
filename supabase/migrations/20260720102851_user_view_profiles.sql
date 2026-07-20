-- Saved view profiles for data-grid modules (first consumer: the Reservations
-- Center — columns/sort/filters/density/toolbar favorites).
--
-- Scopes: 'personal' (user_id set, private to that member) and 'hotel'
-- (user_id null, shared inside the hotel, writable by owner/manager only).
-- System profiles are code-defined and never stored here.
--
-- Additive + idempotent. Tenant safety: hotel-scoped FK, RLS on, and the
-- server action validates every configuration against the column/filter
-- whitelists before writing (config_version tracks the payload shape).
begin;

create table if not exists public.user_view_profiles (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  module_key text not null check (module_key = btrim(module_key) and module_key <> ''),
  name text not null check (name = btrim(name) and name <> '' and char_length(name) <= 60),
  scope text not null check (scope in ('personal', 'hotel')),
  configuration jsonb not null,
  config_version integer not null default 1 check (config_version >= 1),
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- personal rows MUST carry the owner; hotel-shared rows must not.
  constraint user_view_profiles_scope_owner check ((scope = 'personal') = (user_id is not null))
);

-- One profile name per owner+module (personal per user, hotel-shared per hotel).
create unique index if not exists user_view_profiles_unique_name
  on public.user_view_profiles (hotel_id, coalesce(user_id, '00000000-0000-0000-0000-000000000000'::uuid), module_key, lower(name));
-- At most one personal default per user/hotel/module.
create unique index if not exists user_view_profiles_one_default
  on public.user_view_profiles (hotel_id, user_id, module_key)
  where is_default and scope = 'personal';
create index if not exists user_view_profiles_lookup_idx
  on public.user_view_profiles (hotel_id, module_key, scope);

drop trigger if exists set_user_view_profiles_updated_at on public.user_view_profiles;
create trigger set_user_view_profiles_updated_at
before update on public.user_view_profiles
for each row execute function public.set_updated_at();

alter table public.user_view_profiles enable row level security;

-- Personal rows: only the owning member sees or writes them.
drop policy if exists "own personal view profiles" on public.user_view_profiles;
create policy "own personal view profiles" on public.user_view_profiles
  for all to authenticated
  using (scope = 'personal' and user_id = auth.uid() and public.is_hotel_member(hotel_id))
  with check (scope = 'personal' and user_id = auth.uid() and public.is_hotel_member(hotel_id));

-- Hotel-shared rows: readable by every member of the hotel…
drop policy if exists "read hotel view profiles" on public.user_view_profiles;
create policy "read hotel view profiles" on public.user_view_profiles
  for select to authenticated
  using (scope = 'hotel' and public.is_hotel_member(hotel_id));

-- …writable only by owner/manager of that hotel.
drop policy if exists "manage hotel view profiles" on public.user_view_profiles;
create policy "manage hotel view profiles" on public.user_view_profiles
  for all to authenticated
  using (
    scope = 'hotel'
    and exists (
      select 1 from public.hotel_members hm
      where hm.hotel_id = user_view_profiles.hotel_id
        and hm.user_id = auth.uid()
        and hm.role in ('owner', 'manager')
    )
  )
  with check (
    scope = 'hotel'
    and exists (
      select 1 from public.hotel_members hm
      where hm.hotel_id = user_view_profiles.hotel_id
        and hm.user_id = auth.uid()
        and hm.role in ('owner', 'manager')
    )
  );

revoke all on table public.user_view_profiles from public, anon;
grant select, insert, update, delete on table public.user_view_profiles to authenticated;

commit;
