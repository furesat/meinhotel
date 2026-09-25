-- Check-in is refused while the room still has a guest in house.
--
-- The room_stays exclusion constraint only rejects OVERLAPPING dates. A guest
-- who stays past their departure (not checked out) no longer overlaps the
-- next booking by date, so the next guest could be checked into the same
-- room while the previous one was still "checked in" — two guests in house
-- in one room (seen live: room 102, stays 22.07–29.07 and 31.07–15.08).
--
-- A reservation entering checked_in (or an in-house stay moved to another
-- room) now fails with pms_room_unavailable / PT410, DETAIL still_occupied,
-- when another reservation of the same hotel is checked in to that room and
-- its departure is at most 30 days before the new arrival. The
-- room row is locked first so two simultaneous check-ins cannot both pass.
-- Additive: no existing function is replaced.
--
-- Idempotent.

create or replace function public.pms_assert_room_free_for_check_in()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.status <> 'checked_in' or new.room_id is null then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.status = 'checked_in' and old.room_id is not distinct from new.room_id then
    return new;
  end if;
  perform 1 from public.rooms where id = new.room_id for update;
  if exists (
    select 1 from public.reservations r
    where r.hotel_id = new.hotel_id
      and r.room_id = new.room_id
      and r.status = 'checked_in'
      and r.id <> new.id
      -- Only a stay that is plausibly still in the room: overlapping, or
      -- overdue by at most 30 days. Long-forgotten records (imports, test
      -- data) must not lock the room forever.
      and r.check_out >= new.check_in - 30
      and r.check_in <= new.check_out
  ) then
    raise exception 'pms_room_unavailable' using errcode = 'PT410', detail = 'still_occupied';
  end if;
  return new;
end;
$$;

revoke all on function public.pms_assert_room_free_for_check_in() from public, anon, authenticated;

drop trigger if exists pms_assert_room_free_for_check_in on public.reservations;
create trigger pms_assert_room_free_for_check_in
  before insert or update of status, room_id on public.reservations
  for each row execute function public.pms_assert_room_free_for_check_in();
