-- Reservation lifecycle corrections: reinstate, undo check-in, undo check-out.
--
-- Until now the lifecycle was one-way (inquiry → confirmed → checked_in →
-- checked_out, or cancelled / no_show). A receptionist who cancelled the wrong
-- booking, checked the wrong guest in, or checked a guest out by mistake had no
-- way back — the only "fix" was a new reservation, which loses the folio,
-- occupants, registration and pricing history. Every PMS has these three
-- corrections; each is narrowly guarded and written to an audit table.
--
--   reinstate      cancelled / no_show → confirmed   (stay not entirely past;
--                  an occupied room is released and the booking floats)
--   undo_check_in  checked_in → confirmed            (same hotel day as the
--                  check-in, no accommodation night posted yet)
--   undo_check_out checked_out → checked_in          (same hotel day as the
--                  check-out, folio not locked, no issued invoice, room free;
--                  owner / manager only)
--
-- The existing transition_pms_reservation is NOT modified.
-- Idempotent: safe to run more than once.

create table if not exists public.reservation_lifecycle_events (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null,
  action text not null,
  from_status text not null,
  to_status text not null,
  reason text not null,
  details jsonb not null default '{}'::jsonb,
  performed_by uuid references auth.users(id),
  created_at timestamptz not null default now()
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'reservations_hotel_id_id_key')
     and not exists (
       select 1 from pg_constraint c
       join pg_class t on t.oid = c.conrelid
       where t.relname = 'reservations' and c.contype in ('u', 'p')
         and (select array_agg(a.attname::text order by a.attname)
              from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k) = array['hotel_id', 'id']
     ) then
    alter table public.reservations add constraint reservations_hotel_id_id_key unique (hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reservation_lifecycle_events_res_fk') then
    alter table public.reservation_lifecycle_events add constraint reservation_lifecycle_events_res_fk
      foreign key (hotel_id, reservation_id) references public.reservations(hotel_id, id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'reservation_lifecycle_events_action_check') then
    alter table public.reservation_lifecycle_events add constraint reservation_lifecycle_events_action_check
      check (action in ('reinstate', 'undo_check_in', 'undo_check_out'));
  end if;
end $$;

create index if not exists reservation_lifecycle_events_res_idx
  on public.reservation_lifecycle_events (hotel_id, reservation_id, created_at desc);

alter table public.reservation_lifecycle_events enable row level security;

-- Read for members; rows are written only by the SECURITY DEFINER RPC below.
drop policy if exists "reservation_lifecycle_events_select_member" on public.reservation_lifecycle_events;
create policy "reservation_lifecycle_events_select_member" on public.reservation_lifecycle_events
  for select to authenticated using (public.is_hotel_member(hotel_id));
grant select on public.reservation_lifecycle_events to authenticated;

-- The hotel's own calendar day (time-zone aware, falls back to UTC).
create or replace function public.pms_hotel_today(p_hotel_id uuid)
returns date
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_tz text;
begin
  select timezone into v_tz from public.hotels where id = p_hotel_id;
  begin
    return (now() at time zone coalesce(nullif(v_tz, ''), 'UTC'))::date;
  exception when others then
    return current_date;
  end;
end;
$$;

create or replace function public.reopen_pms_reservation(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_action text,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  res record;
  v_today date;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_target text;
  v_room_released boolean := false;
  v_tz text;
begin
  if auth.uid() is null then
    raise exception 'pms_forbidden' using errcode = 'PT401';
  end if;
  if p_action = 'undo_check_out' then
    if not public.has_hotel_role(p_hotel_id, array['owner', 'manager']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
  elsif p_action in ('reinstate', 'undo_check_in') then
    if not public.has_hotel_role(p_hotel_id, array['owner', 'manager', 'front_office']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
  else
    raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'unknown_action';
  end if;
  if v_reason is null then
    raise exception 'pms_reopen_reason_required' using errcode = 'PT435';
  end if;

  select * into res from public.reservations
  where id = p_reservation_id and hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;

  v_today := public.pms_hotel_today(p_hotel_id);
  select timezone into v_tz from public.hotels where id = p_hotel_id;
  v_tz := coalesce(nullif(v_tz, ''), 'UTC');

  if p_action = 'reinstate' then
    if res.status not in ('cancelled', 'no_show') then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'reinstate_status';
    end if;
    if res.check_out <= v_today then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'reinstate_past';
    end if;
    v_target := 'confirmed';
    -- The room may have been resold meanwhile: keep the booking, release the room.
    if res.room_id is not null
       and public.pms_room_has_conflict(p_hotel_id, res.room_id, res.check_in, res.check_out, res.id) then
      v_room_released := true;
    end if;
    -- Re-activate the exact physical stay the cancellation archived, so its
    -- occupants and registration drafts come back with it.
    if not v_room_released and res.room_id is not null then
      update public.room_stays set status = 'reserved'
      where reservation_id = res.id and hotel_id = p_hotel_id
        and room_id = res.room_id and check_in = res.check_in and check_out = res.check_out
        and status in ('cancelled', 'no_show')
        and not exists (
          select 1 from public.room_stays s2
          where s2.reservation_id = res.id and s2.status in ('reserved', 'in_house')
        );
    end if;
    update public.reservations set
      status = 'confirmed',
      room_id = case when v_room_released then null else room_id end,
      cancelled_at = null,
      cancellation_reason_id = null,
      cancellation_note = null
    where id = res.id and hotel_id = p_hotel_id;

  elsif p_action = 'undo_check_in' then
    if res.status <> 'checked_in' then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'undo_check_in_status';
    end if;
    if res.checked_in_at is not null and (res.checked_in_at at time zone v_tz)::date <> v_today then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'undo_check_in_day';
    end if;
    if exists (
      select 1 from public.reservation_night_prices n
      where n.hotel_id = p_hotel_id and n.reservation_id = res.id and n.posting_status <> 'unposted'
    ) then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'undo_check_in_posted';
    end if;
    v_target := 'confirmed';
    update public.reservations set status = 'confirmed', checked_in_at = null
    where id = res.id and hotel_id = p_hotel_id;

  else -- undo_check_out
    if res.status <> 'checked_out' then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'undo_check_out_status';
    end if;
    if res.checked_out_at is not null and (res.checked_out_at at time zone v_tz)::date <> v_today then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'undo_check_out_day';
    end if;
    if res.folio_locked is true then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'undo_check_out_locked';
    end if;
    if exists (select 1 from public.invoices i where i.hotel_id = p_hotel_id and i.reservation_id = res.id and i.status = 'issued') then
      raise exception 'pms_invalid_transition' using errcode = 'PT409', detail = 'undo_check_out_invoiced';
    end if;
    if res.room_id is null then
      raise exception 'pms_room_required' using errcode = 'PT412';
    end if;
    if public.pms_room_has_conflict(p_hotel_id, res.room_id, greatest(res.check_in, v_today), greatest(res.check_out, v_today + 1), res.id) then
      raise exception 'pms_room_unavailable' using errcode = 'PT410';
    end if;
    v_target := 'checked_in';
    -- The same physical stay returns to in-house (its registration stays valid).
    update public.room_stays set status = 'in_house'
    where reservation_id = res.id and hotel_id = p_hotel_id
      and room_id = res.room_id and check_in = res.check_in and check_out = res.check_out
      and status = 'departed'
      and not exists (
        select 1 from public.room_stays s2
        where s2.reservation_id = res.id and s2.status in ('reserved', 'in_house')
      );
    update public.reservations set status = 'checked_in', checked_out_at = null
    where id = res.id and hotel_id = p_hotel_id;
  end if;

  perform public.pms_rebuild_reservation_stay(p_hotel_id, res.id);

  insert into public.reservation_lifecycle_events
    (hotel_id, reservation_id, action, from_status, to_status, reason, details, performed_by)
  values
    (p_hotel_id, res.id, p_action, res.status, v_target, v_reason,
     jsonb_build_object('room_released', v_room_released, 'room_id', res.room_id), auth.uid());

  return jsonb_build_object(
    'reservation_id', res.id,
    'status', v_target,
    'room_released', v_room_released
  );
end;
$$;

revoke all on function public.reopen_pms_reservation(uuid, uuid, text, text) from public, anon;
grant execute on function public.reopen_pms_reservation(uuid, uuid, text, text) to authenticated;
revoke all on function public.pms_hotel_today(uuid) from public, anon;
grant execute on function public.pms_hotel_today(uuid) to authenticated;
