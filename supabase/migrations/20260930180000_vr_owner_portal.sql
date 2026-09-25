-- Ferienwohnungen phase 9: owner portal.
--
-- vr_owner_links: one secret link per Objekt (40 hex chars). The owner opens
-- /owner/<token> without an account and sees the monthly statements and the
-- upcoming occupancy of their Objekt — never guest names or contact data.
-- The page resolves the token with the server's service-role client; owner
-- and manager create, rotate and revoke the link.
--
-- Idempotent.

create table if not exists public.vr_owner_links (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  property_id uuid not null,
  token text not null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  last_viewed_at timestamptz,
  constraint vr_owner_links_token_format check (token ~ '^[0-9a-f]{40}$'),
  constraint vr_owner_links_token_key unique (token),
  constraint vr_owner_links_one_per_property unique (hotel_id, property_id)
);
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'vr_owner_links_property_fk') then
    alter table public.vr_owner_links add constraint vr_owner_links_property_fk
      foreign key (hotel_id, property_id) references public.vr_properties(hotel_id, id) on delete cascade;
  end if;
end $$;

alter table public.vr_owner_links enable row level security;
drop policy if exists "vr_owner_links_manager" on public.vr_owner_links;
create policy "vr_owner_links_manager" on public.vr_owner_links
  for all to authenticated
  using (public.has_hotel_role(hotel_id, array['owner', 'manager']))
  with check (public.has_hotel_role(hotel_id, array['owner', 'manager']));
grant select, insert, update, delete on public.vr_owner_links to authenticated;
