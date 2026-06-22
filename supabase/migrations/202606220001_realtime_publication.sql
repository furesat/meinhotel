-- Realtime sync for multi-user PMS operation.
--
-- The front-office screens (reception timeline, room rack, reservations center,
-- housekeeping) are shared by many concurrent staff members working the same
-- hotel. Without realtime, a change made by one user is invisible to everyone
-- else until they manually reload. Adding the operational tables to the
-- supabase_realtime publication lets every connected client receive
-- postgres_changes events and re-sync automatically.
--
-- Row Level Security still applies to realtime: a client only receives change
-- events for rows it is allowed to read, so hotel isolation is preserved.

-- REPLICA IDENTITY FULL ensures UPDATE/DELETE payloads carry the full old row
-- (including hotel_id) so client-side filtering by hotel works for deletes too.
alter table public.reservations replica identity full;
alter table public.reservation_guests replica identity full;
alter table public.rooms replica identity full;
alter table public.payments replica identity full;

do $$
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
end
$$;

do $$
declare
  tbl text;
  realtime_tables text[] := array[
    'reservations',
    'reservation_guests',
    'rooms',
    'payments'
  ];
begin
  foreach tbl in array realtime_tables loop
    if not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end
$$;

-- folio_entries and room_stays are created in later/optional migrations; add
-- them to the publication only if they exist so this migration stays safe to
-- run on any environment.
do $$
begin
  if to_regclass('public.folio_entries') is not null then
    execute 'alter table public.folio_entries replica identity full';
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public' and tablename = 'folio_entries'
    ) then
      execute 'alter publication supabase_realtime add table public.folio_entries';
    end if;
  end if;

  if to_regclass('public.room_stays') is not null then
    execute 'alter table public.room_stays replica identity full';
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public' and tablename = 'room_stays'
    ) then
      execute 'alter publication supabase_realtime add table public.room_stays';
    end if;
  end if;
end
$$;
