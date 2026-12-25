-- Role checks at the database for tables that so far only asked "is this a
-- member of the hotel?". A housekeeping account could change the hotel's bank
-- details or delete the hotel with all its data through the REST API. The app
-- already hides these actions per role; this brings the database in line with
-- lib/auth/permissions.ts. Reading is unchanged.
--
-- Also closes three functions that Supabase's default grants had left callable
-- with the public (anon) key: online bookings must only be written by the
-- server, which checks price, availability and rate limits first.
--
-- Idempotent: policies are dropped by command and created again.

do $$
declare
  rule record;
  pol record;
  roles text;
begin
  for rule in
    select * from (values
      -- Configuration: owner and manager.
      ('products',             array['owner','manager'], array['owner','manager']),
      ('room_categories',      array['owner','manager'], array['owner','manager']),
      ('room_types',           array['owner','manager'], array['owner','manager']),
      ('website_sites',        array['owner','manager'], array['owner','manager']),
      ('website_domains',      array['owner','manager'], array['owner','manager']),
      ('website_pages',        array['owner','manager'], array['owner','manager']),
      ('website_offers',       array['owner','manager'], array['owner','manager']),
      ('website_extras',       array['owner','manager'], array['owner','manager']),
      ('website_media',        array['owner','manager'], array['owner','manager']),
      ('website_room_content', array['owner','manager'], array['owner','manager']),
      ('website_stories',      array['owner','manager'], array['owner','manager']),
      ('website_subscribers',  array['owner','manager'], array['owner','manager']),
      -- Reception work.
      ('guest_cards',            array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('reservation_groups',     array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('reservation_guests',     array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('room_stays',             array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('stay_guests',            array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('website_bookings',       array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('website_booking_rooms',  array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('website_booking_extras', array['owner','manager','front_office'], array['owner','manager','front_office']),
      ('guests',                 array['owner','manager','front_office'], array['owner','manager','front_office']),
      -- Price quotes are also asked for by accounting (rates.read).
      ('booking_quotes', array['owner','manager','front_office','accounting'], array['owner','manager','front_office','accounting'])
    ) as t(table_name, write_roles, delete_roles)
  loop
    if to_regclass('public.' || rule.table_name) is null then
      continue;
    end if;

    for pol in
      select polname, polcmd from pg_policy
      where polrelid = to_regclass('public.' || rule.table_name) and polcmd <> 'r'
    loop
      execute format('drop policy %I on public.%I', pol.polname, rule.table_name);
    end loop;

    -- A former "for all" policy also covered reading.
    if not exists (
      select 1 from pg_policy where polrelid = to_regclass('public.' || rule.table_name) and polcmd = 'r'
    ) then
      execute format(
        'create policy %I on public.%I for select to authenticated using (public.is_hotel_member(hotel_id))',
        rule.table_name || '_select_member', rule.table_name);
    end if;

    roles := quote_literal(rule.write_roles::text) || '::text[]';
    -- website_subscribers never had an insert policy: sign-ups are written by the server.
    if rule.table_name <> 'website_subscribers' then
      execute format(
        'create policy %I on public.%I for insert to authenticated with check (public.has_hotel_role(hotel_id, %s))',
        rule.table_name || '_insert_role', rule.table_name, roles);
    end if;
    execute format(
      'create policy %I on public.%I for update to authenticated using (public.has_hotel_role(hotel_id, %s)) with check (public.has_hotel_role(hotel_id, %s))',
      rule.table_name || '_update_role', rule.table_name, roles, roles);
    execute format(
      'create policy %I on public.%I for delete to authenticated using (public.has_hotel_role(hotel_id, %s))',
      rule.table_name || '_delete_role', rule.table_name, quote_literal(rule.delete_roles::text) || '::text[]');
  end loop;
end $$;

-- The hotel row itself: bank details, tax number and every setting.
drop policy if exists "members can update hotels" on public.hotels;
drop policy if exists hotels_update_manager on public.hotels;
create policy hotels_update_manager on public.hotels
  for update to authenticated
  using (public.has_hotel_role(id, array['owner','manager']))
  with check (public.has_hotel_role(id, array['owner','manager']));

-- No deletion through the API at all: it would take invoices and the guest
-- register with it, which the hotel has to keep by law.
drop policy if exists "members can delete hotels" on public.hotels;

-- Functions meant for the server only. "revoke … from public" was not enough:
-- Supabase grants execute to anon and authenticated by default.
do $$
declare
  fn record;
  grantee text;
begin
  for fn in
    select p.oid::regprocedure as signature, p.proname
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('create_public_booking', 'create_website_booking', 'pms_record_occupant_context', 'website_from_prices')
  loop
    execute format('revoke all on function %s from public', fn.signature);
    foreach grantee in array array['anon', 'authenticated'] loop
      -- Members may keep reading their website's "from" prices.
      if exists (select 1 from pg_roles where rolname = grantee)
         and not (fn.proname = 'website_from_prices' and grantee = 'authenticated') then
        execute format('revoke all on function %s from %I', fn.signature, grantee);
      end if;
    end loop;
    if exists (select 1 from pg_roles where rolname = 'service_role') then
      execute format('grant execute on function %s to service_role', fn.signature);
    end if;
  end loop;
end $$;

-- Website photos follow the same rule as the website_media rows.
create or replace function public.owns_website_media_path(object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_folder text;
begin
  v_folder := split_part(coalesce(object_name, ''), '/', 1);
  if v_folder !~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$' then
    return false;
  end if;
  return public.has_hotel_role(v_folder::uuid, array['owner', 'manager']);
end;
$$;
