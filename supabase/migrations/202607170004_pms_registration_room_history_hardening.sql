-- Registration + room-history hardening for the authenticated PMS reservation
-- transaction layer. Builds on 202607170002 + 202607170003 (both untouched).
-- Fixes two remaining edge cases in pms_rebuild_reservation_stay:
--
--   PROBLEM 1 — locked registration history could be moved to another room.
--     The reconciler blocked date changes and room clearing when a COMPLETED or
--     VERIFIED guest card existed, but still allowed changing room_stays.room_id
--     in place when the dates were unchanged. Because guest_cards reference
--     room_stay_id, that silently rewrote the historical room of completed legal
--     registration records. Now a same-stay room change on a COMPLETED/VERIFIED
--     stay is REJECTED with SQLSTATE PT425 / token pms_registration_locked /
--     detail 'room_change', and the whole mutation rolls back. Date-change and
--     room-clear behaviour is unchanged. (Amendment/versioning is a future
--     feature; for now we fail closed.)
--
--   PROBLEM 2 — exact archived-stay reactivation disconnected DRAFT cards.
--     When a DRAFT-card stay was cleared it became archived and its occupants
--     REMOVED (their DRAFT cards preserved). Reassigning the EXACT same room and
--     dates reactivated the archived room_stay but the reconciler then INSERTed
--     brand-new active stay_guests instead of restoring the matching removed
--     ones — leaving the DRAFT cards on the removed rows and letting check-in
--     create duplicate cards. Now exact reactivation restores the matching
--     removed stay_guests in place (correct role, dates, payer flag, occupant
--     status), so their existing DRAFT cards stay attached with stable ids, no
--     duplicate occupant or card is created, and exactly one active primary
--     remains. A different room or different dates still preserves the archived
--     history and creates a fresh active stay with fresh occupants (archived
--     cards are never attached to the new placement).
--
-- COMPLETED/VERIFIED archived history is never reactivated or rewritten
-- automatically; if it somehow blocks a safe reactivation the operation returns
-- registration_locked. Idempotent: create-or-replace + guarded revokes.

create or replace function public.pms_rebuild_reservation_stay(
  p_hotel_id uuid,
  p_reservation_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
  v_active uuid;
  v_active_room uuid;
  v_active_ci date;
  v_active_co date;
  v_rs_status text;
  v_occ_status text;
  v_has_locked boolean;
  v_has_draft boolean;
begin
  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;

  v_rs_status := case res.status
    when 'checked_in' then 'in_house'
    when 'checked_out' then 'departed'
    when 'cancelled' then 'cancelled'
    when 'no_show' then 'no_show'
    else 'reserved' end;
  v_occ_status := case res.status
    when 'checked_in' then 'IN_HOUSE'
    when 'checked_out' then 'DEPARTED'
    when 'no_show' then 'NO_SHOW'
    else 'EXPECTED' end;

  -- The single ACTIVE physical stay (archived/historical rows are ignored).
  select id, room_id, check_in, check_out
    into v_active, v_active_room, v_active_ci, v_active_co
  from public.room_stays
  where reservation_id = res.id and hotel_id = p_hotel_id
    and status in ('reserved', 'in_house')
  order by sort_order, created_at
  limit 1;

  -- ── FLOATING: a reservation with no room keeps no ACTIVE physical stay. ──
  if res.room_id is null then
    if v_active is not null then
      select exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status in ('COMPLETED', 'VERIFIED')
      ) into v_has_locked;
      if v_has_locked then
        -- Clearing would destroy immutable registration history → reject.
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'clear_room';
      end if;
      select exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status = 'DRAFT'
      ) into v_has_draft;
      if v_has_draft then
        -- Pre-arrival registration exists → archive (non-blocking), soft-remove
        -- occupants, keep the DRAFT cards for audit. NEVER cascade-delete.
        update public.stay_guests set occupant_status = 'REMOVED'
        where room_stay_id = v_active and occupant_status <> 'REMOVED';
        update public.room_stays set status = 'archived' where id = v_active;
      else
        -- Nothing to preserve → safe to hard-delete (cascade removes occupants).
        delete from public.room_stays where id = v_active;
      end if;
    end if;
    return;
  end if;

  -- ── ASSIGNED: ensure exactly one active default stay for this room/dates. ──
  if v_active is null then
    -- Reactivate ONLY an exact-same room+dates historical stay (the same
    -- physical placement returning); otherwise create a fresh active stay. Never
    -- reuse an archived stay for a different placement.
    select id into v_active from public.room_stays
    where reservation_id = res.id and hotel_id = p_hotel_id
      and room_id = res.room_id and check_in = res.check_in and check_out = res.check_out
      and status not in ('reserved', 'in_house')
    limit 1;
    if v_active is not null then
      -- COMPLETED/VERIFIED archived history must never be reactivated or
      -- rewritten automatically.
      if exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status in ('COMPLETED', 'VERIFIED')
      ) then
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'reactivate';
      end if;
      update public.room_stays set status = v_rs_status where id = v_active;
      -- Restore the matching REMOVED occupants IN PLACE (one per current guest,
      -- preferring the row that carries a guest card) so existing DRAFT cards
      -- stay attached with stable ids instead of being orphaned by a duplicate
      -- stay_guest. Roles/payer/status are set here; the reconciliation below is
      -- then a no-op for them.
      with wanted as (
        select res.primary_guest_id as guest_id
        union
        select rg.guest_id from public.reservation_guests rg where rg.reservation_id = res.id
      ),
      ranked as (
        select sg.id,
               row_number() over (
                 partition by sg.guest_id
                 order by (case when exists (
                                  select 1 from public.guest_cards gc where gc.stay_guest_id = sg.id
                                ) then 0 else 1 end),
                          sg.created_at desc, sg.id
               ) as rn
        from public.stay_guests sg
        join wanted w on w.guest_id = sg.guest_id
        where sg.room_stay_id = v_active and sg.occupant_status = 'REMOVED'
      )
      update public.stay_guests sg
      set occupant_status = v_occ_status,
          role = case when sg.guest_id = res.primary_guest_id then 'PRIMARY' else 'ACCOMPANYING' end,
          is_payer = (sg.guest_id = res.primary_guest_id),
          arrival_date = res.check_in,
          departure_date = res.check_out
      from ranked
      where sg.id = ranked.id and ranked.rn = 1;
    else
      insert into public.room_stays (hotel_id, reservation_id, room_id, check_in, check_out, status)
      values (p_hotel_id, res.id, res.room_id, res.check_in, res.check_out, v_rs_status)
      returning id into v_active;
    end if;
  else
    -- A date change that would invalidate a COMPLETED/VERIFIED card is rejected.
    if (v_active_ci <> res.check_in or v_active_co <> res.check_out) then
      if exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active
          and gc.completion_status in ('COMPLETED', 'VERIFIED')
          and (gc.arrival_date <> res.check_in or gc.departure_date <> res.check_out)
      ) then
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'dates';
      end if;
    end if;
    -- A room change on a stay that holds COMPLETED/VERIFIED registration would
    -- silently rewrite the historical room of legal records → reject. (A move
    -- that keeps the same room, or a stay with only DRAFT cards, is allowed.)
    if (v_active_room is distinct from res.room_id) then
      if exists (
        select 1 from public.guest_cards gc
        where gc.room_stay_id = v_active and gc.completion_status in ('COMPLETED', 'VERIFIED')
      ) then
        raise exception 'pms_registration_locked' using errcode = 'PT425', detail = 'room_change';
      end if;
    end if;
    update public.room_stays
    set room_id = res.room_id, check_in = res.check_in, check_out = res.check_out, status = v_rs_status
    where id = v_active;
  end if;

  -- Demote/remove any active PRIMARY that is no longer the reservation primary,
  -- BEFORE setting the new one, so the one-active-primary index never trips.
  update public.stay_guests sg
  set role = case when exists (
                    select 1 from public.reservation_guests rg
                    where rg.reservation_id = res.id and rg.guest_id = sg.guest_id)
                  then 'ACCOMPANYING' else 'PRIMARY' end,
      occupant_status = case when exists (
                    select 1 from public.reservation_guests rg
                    where rg.reservation_id = res.id and rg.guest_id = sg.guest_id)
                  then v_occ_status else 'REMOVED' end
  where sg.room_stay_id = v_active
    and sg.role = 'PRIMARY'
    and sg.occupant_status <> 'REMOVED'
    and sg.guest_id <> res.primary_guest_id;

  -- Ensure the reservation primary is the single active PRIMARY occupant.
  if exists (
    select 1 from public.stay_guests
    where room_stay_id = v_active and guest_id = res.primary_guest_id and occupant_status <> 'REMOVED'
  ) then
    update public.stay_guests
    set role = 'PRIMARY', is_payer = true, occupant_status = v_occ_status,
        arrival_date = res.check_in, departure_date = res.check_out
    where room_stay_id = v_active and guest_id = res.primary_guest_id and occupant_status <> 'REMOVED';
  else
    insert into public.stay_guests (
      hotel_id, reservation_id, room_stay_id, guest_id, role, occupant_status,
      arrival_date, departure_date, folio_window, is_payer
    ) values (
      p_hotel_id, res.id, v_active, res.primary_guest_id, 'PRIMARY', v_occ_status,
      res.check_in, res.check_out, 'main', true
    );
  end if;

  -- The primary guest is never also an additional guest.
  delete from public.reservation_guests
  where reservation_id = res.id and guest_id = res.primary_guest_id;

  -- Every additional guest gets one active accompanying occupant.
  insert into public.stay_guests (
    hotel_id, reservation_id, room_stay_id, guest_id, role, occupant_status,
    arrival_date, departure_date, folio_window
  )
  select p_hotel_id, res.id, v_active, rg.guest_id, 'ACCOMPANYING', v_occ_status,
         res.check_in, res.check_out, 'main'
  from public.reservation_guests rg
  where rg.reservation_id = res.id
    and not exists (
      select 1 from public.stay_guests sg
      where sg.room_stay_id = v_active and sg.guest_id = rg.guest_id and sg.occupant_status <> 'REMOVED'
    );

  -- Align every active occupant's dates + status to the reservation.
  update public.stay_guests
  set arrival_date = res.check_in, departure_date = res.check_out, occupant_status = v_occ_status
  where room_stay_id = v_active and occupant_status <> 'REMOVED';

  -- DRAFT guest cards follow the reservation/stay dates atomically. (Locked
  -- cards were already validated above and are left untouched.)
  update public.guest_cards
  set arrival_date = res.check_in, departure_date = res.check_out
  where room_stay_id = v_active and completion_status = 'DRAFT'
    and (arrival_date <> res.check_in or departure_date <> res.check_out);
end;
$$;

-- Re-affirm the internal-only privilege (create-or-replace preserves grants; this
-- is belt-and-suspenders and idempotent).
revoke all on function public.pms_rebuild_reservation_stay(uuid, uuid) from public;
DO $$
DECLARE role_name text;
BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon', 'authenticated', 'service_role'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format('revoke all on function public.pms_rebuild_reservation_stay(uuid, uuid) from %I', role_name);
    END IF;
  END LOOP;
END $$;
