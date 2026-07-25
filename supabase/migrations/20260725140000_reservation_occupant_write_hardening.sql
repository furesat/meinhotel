-- Reservation occupant rows are reservation aggregate state. Authenticated
-- clients may read rows for hotels they belong to, but all writes must pass
-- through the role-gated SECURITY DEFINER reservation commands.
--
-- Additive follow-up to 20260725130000. Do not amend that migration because its
-- remote application state is not available from this repository checkout.

begin;

do $$
begin
  if to_regclass('public.reservation_occupants') is null then
    raise exception 'migration_prerequisite_missing: reservation_occupants — apply 20260725130000 first';
  end if;
end $$;

alter table public.reservation_occupants enable row level security;

-- Keep hotel-member reads. Recreate this policy so the intended final policy
-- set is deterministic even if the prerequisite migration was rerun.
drop policy if exists "members can select reservation occupants" on public.reservation_occupants;
create policy "members can select reservation occupants"
  on public.reservation_occupants
  for select
  to authenticated
  using (public.is_hotel_member(hotel_id));

-- No authenticated write policy is intentional. Table grants may still exist
-- in Supabase, but RLS rejects direct INSERT/UPDATE/DELETE for every hotel role.
-- SECURITY DEFINER reservation RPCs execute as their owner and retain their
-- existing owner/manager/front_office authorization checks.
drop policy if exists "members can insert reservation occupants" on public.reservation_occupants;
drop policy if exists "members can update reservation occupants" on public.reservation_occupants;
drop policy if exists "members can delete reservation occupants" on public.reservation_occupants;

commit;
