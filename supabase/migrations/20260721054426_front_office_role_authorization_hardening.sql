-- Front-office role authorization HARDENING (Phase 1 follow-up).
--
-- The merged PR #127 gated the UI and server actions, but sensitive
-- SECURITY DEFINER RPCs still authorized with is_hotel_member/pms_require_hotel_member
-- only, and broad direct Data API writes could bypass the lifecycle rules. This
-- migration makes authorization consistent and fail-closed across the RPC AND the
-- direct Data API surface, WITHOUT rewriting the large reservation functions:
--
-- Key mechanism — authorization triggers keyed on two facts:
--   * auth.uid()  = the real end user in BOTH a direct call and inside a
--     SECURITY DEFINER RPC → used to enforce the ROLE either way;
--   * current_user = the PostgREST role ('authenticated'/'anon') for a direct
--     Data API write, but the function owner inside a SECURITY DEFINER RPC →
--     used to FORBID direct lifecycle/financial writes (they must use the RPCs).
--   * auth.uid() IS NULL  = a trusted backend (service-role / migration) → exempt.
--
-- Also: narrow housekeeping-status + folio-lock RPCs, financial role triggers,
-- a controlled membership hierarchy (RPCs + audit), an exact-confirmation
-- hardened pristine delete with a full dependency scan, and a versioned
-- capability table + probe. Additive, transaction-wrapped, clean-install and
-- upgrade safe, and re-runnable. NOT applied to production.

begin;

-- ═════════════════════════════════════════════════════════════════════════════
-- 1. Reservation lifecycle authorization trigger
-- ═════════════════════════════════════════════════════════════════════════════
-- INVOKER function (NOT security definer) so current_user reflects the caller.
create or replace function public.enforce_reservation_authz()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_lifecycle boolean;
begin
  -- Trusted backend (service-role / migration / system): no JWT subject.
  if v_uid is null then
    return NEW;
  end if;

  if TG_OP = 'INSERT' then
    -- Direct Data API inserts (the app never does this — reservations are only
    -- created through create_pms_reservation / the public-booking RPC) must be
    -- owner/manager/front_office. RPC/backend inserts run as the function owner
    -- and are governed by the RPC's own membership + same-hotel checks.
    if current_user in ('authenticated', 'anon') then
      if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office']) then
        raise exception 'rpc_role_forbidden' using errcode = '42501';
      end if;
    end if;
    return NEW;
  end if;

  -- UPDATE: did a lifecycle / security-sensitive column change?
  v_lifecycle :=
       (NEW.status is distinct from OLD.status)
    or (NEW.room_id is distinct from OLD.room_id)
    or (NEW.check_in is distinct from OLD.check_in)
    or (NEW.check_out is distinct from OLD.check_out)
    or (NEW.checked_in_at is distinct from OLD.checked_in_at)
    or (NEW.checked_out_at is distinct from OLD.checked_out_at)
    or (NEW.cancelled_at is distinct from OLD.cancelled_at)
    or (NEW.cancellation_reason_id is distinct from OLD.cancellation_reason_id)
    or (NEW.cancellation_note is distinct from OLD.cancellation_note)
    or (NEW.folio_locked is distinct from OLD.folio_locked)
    or (NEW.primary_guest_id is distinct from OLD.primary_guest_id)
    or (NEW.adults is distinct from OLD.adults)
    or (NEW.children is distinct from OLD.children);

  -- Direct Data API path: lifecycle columns are OFF LIMITS — use the RPCs.
  if current_user in ('authenticated', 'anon') then
    if v_lifecycle then
      raise exception 'direct_update_forbidden' using errcode = 'PT403';
    end if;
    return NEW; -- benign direct change (e.g. notes) still governed by RLS
  end if;

  -- RPC path (SECURITY DEFINER owner context): enforce the role for the specific
  -- mutation, keyed on the REAL user, so a direct RPC invocation is gated too.
  if not v_lifecycle then
    return NEW;
  end if;

  -- Folio lock/unlock only (no status/room/date change): owner/manager/accounting.
  if (NEW.folio_locked is distinct from OLD.folio_locked)
     and (NEW.status is not distinct from OLD.status)
     and (NEW.room_id is not distinct from OLD.room_id)
     and (NEW.check_in is not distinct from OLD.check_in)
     and (NEW.check_out is not distinct from OLD.check_out) then
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
    return NEW;
  end if;

  -- Checkout: owner/manager/front_office (normal) or accounting (override). The
  -- checkout RPC refines which of these applies; the trigger allows the union.
  if (NEW.status is distinct from OLD.status) and NEW.status = 'checked_out' then
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
    return NEW;
  end if;

  -- Every other lifecycle change (check-in, cancel, no-show, confirm, room/date/
  -- occupancy/guest edits): owner/manager/front_office.
  if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office']) then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  return NEW;
end;
$$;

drop trigger if exists enforce_reservation_authz on public.reservations;
create trigger enforce_reservation_authz
  before insert or update on public.reservations
  for each row execute function public.enforce_reservation_authz();

-- ═════════════════════════════════════════════════════════════════════════════
-- 2. Folio lock / unlock RPC (replaces the direct reservations.folio_locked write)
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.set_reservation_folio_lock(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_locked boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  -- Lock and unlock are both owner/manager/accounting (front office never holds
  -- either — unlock is the sensitive half).
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  update public.reservations
     set folio_locked = coalesce(p_locked, false)
   where id = p_reservation_id and hotel_id = p_hotel_id;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;
end;
$$;

revoke all on function public.set_reservation_folio_lock(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_reservation_folio_lock(uuid, uuid, boolean) to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 3. Column-safe housekeeping-status RPC + tightened rooms RLS
-- ═════════════════════════════════════════════════════════════════════════════
create or replace function public.set_room_housekeeping_status(
  p_hotel_id uuid,
  p_room_id uuid,
  p_status text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','housekeeping']) then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  if p_status not in ('clean','dirty','inspected','out_of_order') then
    raise exception 'room_field_update_forbidden' using errcode = 'PT400', detail = 'invalid_status';
  end if;
  -- ONLY the housekeeping status (never number/category/floor/capacity/flags).
  update public.rooms
     set housekeeping_status = p_status
   where id = p_room_id and hotel_id = p_hotel_id;
  if not found then
    raise exception 'pms_not_found' using errcode = 'PT404';
  end if;
end;
$$;

revoke all on function public.set_room_housekeeping_status(uuid, uuid, text) from public, anon;
grant execute on function public.set_room_housekeeping_status(uuid, uuid, text) to authenticated, service_role;

-- Housekeeping may no longer UPDATE the rooms row directly (that allowed editing
-- number/category/capacity). Direct rooms UPDATE is inventory administration
-- (owner/manager); the housekeeping status flows through the RPC above.
drop policy if exists "members can update rooms" on public.rooms;
drop policy if exists "role members can update rooms" on public.rooms;
drop policy if exists "inventory admins update rooms" on public.rooms;
create policy "inventory admins update rooms"
  on public.rooms for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager']));

-- ═════════════════════════════════════════════════════════════════════════════
-- 4. Financial authorization triggers (invoices, payments)
-- ═════════════════════════════════════════════════════════════════════════════
-- Enforce the role for fiscal operations regardless of whether the caller went
-- through issue_invoice/create_credit_note/create_pms_payment or a direct API
-- write. Keyed on auth.uid() (exempt for the trusted backend).
create or replace function public.enforce_invoice_authz()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return NEW; end if;

  if TG_OP = 'INSERT' then
    if NEW.type = 'credit_note' then
      -- credit notes are ONLY ever inserted through create_credit_note (RPC);
      -- gate by the real user in every path.
      if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
        raise exception 'rpc_role_forbidden' using errcode = '42501';
      end if;
    else
      -- draft invoices are inserted directly by the app; gate the direct Data
      -- API path (RPC/backend inserts are governed by the RPC's own checks).
      if current_user in ('authenticated', 'anon')
         and not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office','accounting']) then
        raise exception 'rpc_role_forbidden' using errcode = '42501';
      end if;
    end if;
    return NEW;
  end if;

  -- UPDATE: issuing a draft is accounting-grade.
  if OLD.status = 'draft' and NEW.status = 'issued' then
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists enforce_invoice_authz on public.invoices;
create trigger enforce_invoice_authz
  before insert or update on public.invoices
  for each row execute function public.enforce_invoice_authz();

create or replace function public.enforce_payment_authz()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then return NEW; end if;
  if NEW.type = 'refund' then
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
  else
    if not public.has_hotel_role(NEW.hotel_id, array['owner','manager','front_office','accounting']) then
      raise exception 'rpc_role_forbidden' using errcode = '42501';
    end if;
  end if;
  return NEW;
end;
$$;

drop trigger if exists enforce_payment_authz on public.payments;
create trigger enforce_payment_authz
  before insert on public.payments
  for each row execute function public.enforce_payment_authz();

-- ═════════════════════════════════════════════════════════════════════════════
-- 5. Normal (zero-balance) checkout is owner/manager/front_office
-- ═════════════════════════════════════════════════════════════════════════════
-- The 4-arg checkout already gates the positive-balance override to
-- owner/manager/accounting internally. Recreate it (compact) to ALSO gate the
-- normal zero-balance path so accounting cannot perform an ordinary checkout.
create or replace function public.checkout_reservation(p_hotel_id uuid,p_reservation_id uuid,p_allow_balance_due boolean,p_override_reason text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_res public.reservations%rowtype; v_open integer; v_currency text; v_role text; v_reason text:=nullif(btrim(coalesce(p_override_reason,'')), ''); v_result jsonb;
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'invoice_forbidden' using errcode='PT401'; end if;
  select * into v_res from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'invoice_not_found' using errcode='PT404'; end if;
  v_open := (public.calculate_reservation_balance(p_hotel_id,p_reservation_id)->>'open_cents')::integer;
  if v_open > 0 then
    if not coalesce(p_allow_balance_due,false) then raise exception 'checkout_balance_due' using errcode='PT443', detail=v_open::text; end if;
    if v_reason is null then raise exception 'checkout_override_reason_required' using errcode='PT400'; end if;
    select role into v_role from public.hotel_members where hotel_id=p_hotel_id and user_id=auth.uid();
    if v_role not in ('owner','manager','accounting') then raise exception 'checkout_override_forbidden' using errcode='PT403'; end if;
    select coalesce((select currency from public.invoices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and status='issued' and type='invoice' order by issued_at desc limit 1),(select currency from public.hotels where id=p_hotel_id)) into v_currency;
    if nullif(btrim(v_currency),'') is null then raise exception 'invoice_snapshot_incomplete' using errcode='PT422', detail='currency'; end if;
    insert into public.checkout_balance_overrides(hotel_id,reservation_id,open_balance_cents,currency,reason,authorized_by) values(p_hotel_id,p_reservation_id,v_open,v_currency,v_reason,auth.uid());
  else
    -- Normal checkout: owner/manager/front_office (never accounting-only).
    select role into v_role from public.hotel_members where hotel_id=p_hotel_id and user_id=auth.uid();
    if v_role is null or v_role not in ('owner','manager','front_office') then raise exception 'rpc_role_forbidden' using errcode='PT403'; end if;
  end if;
  v_result:=public.transition_pms_reservation(p_hotel_id,p_reservation_id,'checked_out',null,null);
  return v_result || jsonb_build_object('open_cents',v_open);
end $$;

revoke all on function public.checkout_reservation(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.checkout_reservation(uuid,uuid,boolean,text) to authenticated;

-- ═════════════════════════════════════════════════════════════════════════════
-- 6. Membership-role hierarchy (controlled RPCs + append-only audit)
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.hotel_member_audit (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  target_user_id uuid,
  old_role text,
  new_role text,
  operation text not null,
  changed_by uuid,
  changed_at timestamptz not null default now()
);
create index if not exists hotel_member_audit_hotel_idx on public.hotel_member_audit(hotel_id, changed_at desc);
alter table public.hotel_member_audit enable row level security;

drop policy if exists "managers read member audit" on public.hotel_member_audit;
create policy "managers read member audit"
  on public.hotel_member_audit for select to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']));

create or replace function public.enforce_member_audit_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'member audit is append-only' using errcode = '42501';
end;
$$;
drop trigger if exists hotel_member_audit_append_only on public.hotel_member_audit;
create trigger hotel_member_audit_append_only
  before update or delete on public.hotel_member_audit
  for each row execute function public.enforce_member_audit_append_only();

-- Change a member's role, enforcing the hierarchy. Never assigns/edits owner
-- (use transfer_hotel_ownership); never self.
create or replace function public.set_hotel_member_role(
  p_hotel_id uuid,
  p_member_id uuid,
  p_new_role text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_role text;
  v_target_user uuid;
  v_target_role text;
begin
  if v_uid is null then raise exception 'rpc_role_forbidden' using errcode='42501'; end if;
  select role into v_actor_role from public.hotel_members where hotel_id=p_hotel_id and user_id=v_uid;
  if v_actor_role is null then raise exception 'rpc_role_forbidden' using errcode='42501'; end if;
  if p_new_role not in ('manager','front_office','accounting','housekeeping','staff') then
    if p_new_role = 'owner' then raise exception 'owner_transfer_required' using errcode='42501'; end if;
    raise exception 'membership_hierarchy_violation' using errcode='22023', detail='invalid_role';
  end if;

  select user_id, role into v_target_user, v_target_role
    from public.hotel_members where id=p_member_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pms_not_found' using errcode='PT404'; end if;

  -- No one edits their OWN role.
  if v_target_user = v_uid then raise exception 'membership_hierarchy_violation' using errcode='42501', detail='self'; end if;
  -- An owner row is only changed via the transfer workflow.
  if v_target_role = 'owner' then raise exception 'owner_transfer_required' using errcode='42501'; end if;

  if v_actor_role = 'owner' then
    null; -- owner manages manager/front_office/accounting/housekeeping/staff
  elsif v_actor_role = 'manager' then
    -- managers may only manage front_office/accounting/housekeeping/staff, and
    -- may not create managers or touch other managers.
    if v_target_role = 'manager' or p_new_role = 'manager' then
      raise exception 'membership_hierarchy_violation' using errcode='42501';
    end if;
  else
    raise exception 'rpc_role_forbidden' using errcode='42501';
  end if;

  update public.hotel_members set role=p_new_role where id=p_member_id and hotel_id=p_hotel_id;
  insert into public.hotel_member_audit(hotel_id,target_user_id,old_role,new_role,operation,changed_by)
    values (p_hotel_id, v_target_user, v_target_role, p_new_role, 'role_change', v_uid);
end;
$$;

create or replace function public.remove_hotel_member(
  p_hotel_id uuid,
  p_member_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_role text;
  v_target_user uuid;
  v_target_role text;
begin
  if v_uid is null then raise exception 'rpc_role_forbidden' using errcode='42501'; end if;
  select role into v_actor_role from public.hotel_members where hotel_id=p_hotel_id and user_id=v_uid;
  if v_actor_role is null then raise exception 'rpc_role_forbidden' using errcode='42501'; end if;

  select user_id, role into v_target_user, v_target_role
    from public.hotel_members where id=p_member_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pms_not_found' using errcode='PT404'; end if;

  if v_target_user = v_uid then raise exception 'membership_hierarchy_violation' using errcode='42501', detail='self'; end if;

  if v_target_role = 'owner' then
    -- Removing an owner requires transfer first; also never remove the last owner.
    raise exception 'last_owner_required' using errcode='42501';
  end if;

  if v_actor_role = 'owner' then
    null;
  elsif v_actor_role = 'manager' then
    if v_target_role not in ('front_office','accounting','housekeeping','staff') then
      raise exception 'membership_hierarchy_violation' using errcode='42501';
    end if;
  else
    raise exception 'rpc_role_forbidden' using errcode='42501';
  end if;

  delete from public.hotel_members where id=p_member_id and hotel_id=p_hotel_id;
  insert into public.hotel_member_audit(hotel_id,target_user_id,old_role,new_role,operation,changed_by)
    values (p_hotel_id, v_target_user, v_target_role, null, 'remove', v_uid);
end;
$$;

create or replace function public.transfer_hotel_ownership(
  p_hotel_id uuid,
  p_new_owner_member_id uuid,
  p_demote_previous boolean default true
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_uid uuid := auth.uid();
  v_actor_member uuid;
  v_target_user uuid;
  v_target_role text;
begin
  if v_uid is null then raise exception 'rpc_role_forbidden' using errcode='42501'; end if;
  -- Only an owner may transfer ownership.
  select id into v_actor_member from public.hotel_members where hotel_id=p_hotel_id and user_id=v_uid and role='owner' for update;
  if v_actor_member is null then raise exception 'rpc_role_forbidden' using errcode='42501'; end if;

  select user_id, role into v_target_user, v_target_role
    from public.hotel_members where id=p_new_owner_member_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pms_not_found' using errcode='PT404'; end if;
  if v_target_user = v_uid then raise exception 'membership_hierarchy_violation' using errcode='42501', detail='self'; end if;

  update public.hotel_members set role='owner' where id=p_new_owner_member_id and hotel_id=p_hotel_id;
  insert into public.hotel_member_audit(hotel_id,target_user_id,old_role,new_role,operation,changed_by)
    values (p_hotel_id, v_target_user, v_target_role, 'owner', 'ownership_transfer', v_uid);

  if coalesce(p_demote_previous, true) then
    update public.hotel_members set role='manager' where hotel_id=p_hotel_id and user_id=v_uid;
    insert into public.hotel_member_audit(hotel_id,target_user_id,old_role,new_role,operation,changed_by)
      values (p_hotel_id, v_uid, 'owner', 'manager', 'ownership_transfer', v_uid);
  end if;

  -- Invariant: at least one owner remains (the new owner guarantees this).
  if not exists (select 1 from public.hotel_members where hotel_id=p_hotel_id and role='owner') then
    raise exception 'last_owner_required' using errcode='42501';
  end if;
end;
$$;

revoke all on function public.set_hotel_member_role(uuid, uuid, text) from public, anon;
revoke all on function public.remove_hotel_member(uuid, uuid) from public, anon;
revoke all on function public.transfer_hotel_ownership(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_hotel_member_role(uuid, uuid, text) to authenticated, service_role;
grant execute on function public.remove_hotel_member(uuid, uuid) to authenticated, service_role;
grant execute on function public.transfer_hotel_ownership(uuid, uuid, boolean) to authenticated, service_role;

-- No direct authenticated writes to hotel_members: role changes go through the
-- controlled RPCs above (they run SECURITY DEFINER and bypass RLS). SELECT stays.
drop policy if exists "managers update other memberships" on public.hotel_members;
drop policy if exists "managers delete other memberships" on public.hotel_members;

-- ═════════════════════════════════════════════════════════════════════════════
-- 7. Hardened pristine-reservation deletion (exact confirmation + full scan)
-- ═════════════════════════════════════════════════════════════════════════════
-- Make the delete audit append-only (direct update/delete refused).
create or replace function public.enforce_reservation_delete_audit_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'delete audit is append-only' using errcode = '42501';
end;
$$;
drop trigger if exists reservation_delete_audit_append_only on public.reservation_delete_audit;
create trigger reservation_delete_audit_append_only
  before update or delete on public.reservation_delete_audit
  for each row execute function public.enforce_reservation_delete_audit_append_only();

create or replace function public.delete_pristine_reservation(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_confirmation text
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_status text;
  v_checked_in timestamptz;
  v_checked_out timestamptz;
  v_room_id uuid;
  v_guest uuid;
  v_check_in date;
  v_check_out date;
  v_created timestamptz;
  v_expected text;
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager']) then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;

  -- Lock and read the reservation.
  select r.status, r.checked_in_at, r.checked_out_at, r.room_id, r.primary_guest_id, r.check_in, r.check_out, r.created_at
    into v_status, v_checked_in, v_checked_out, v_room_id, v_guest, v_check_in, v_check_out, v_created
  from public.reservations r
  where r.id = p_reservation_id and r.hotel_id = p_hotel_id
  for update;
  if not found then
    raise exception 'reservation_not_pristine' using errcode = 'PT404';
  end if;

  -- EXACT typed confirmation: 'SIL <first 8 upper-case chars of the id>'.
  v_expected := 'SIL ' || upper(substr(p_reservation_id::text, 1, 8));
  if p_confirmation is distinct from v_expected then
    raise exception 'invalid_delete_confirmation' using errcode = 'PT400';
  end if;

  -- Stay history.
  if v_status not in ('inquiry','confirmed') or v_checked_in is not null or v_checked_out is not null then
    raise exception 'reservation_has_stay_history' using errcode = 'PT409';
  end if;
  if exists (
    select 1 from public.guest_cards gc
    where gc.reservation_id = p_reservation_id
      and gc.completion_status in ('COMPLETED','VERIFIED')
  ) then
    raise exception 'reservation_has_statutory_history' using errcode = 'PT409';
  end if;

  -- POS history (pos_checks FK is ON DELETE SET NULL — deletion would silently
  -- detach the check, so block instead).
  if exists (select 1 from public.pos_checks pc where pc.reservation_id = p_reservation_id) then
    raise exception 'reservation_has_pos_history' using errcode = 'PT409';
  end if;

  -- Financial history of any kind.
  if exists (select 1 from public.folio_entries fe where fe.reservation_id = p_reservation_id)
     or exists (select 1 from public.payments p where p.reservation_id = p_reservation_id)
     or exists (select 1 from public.invoices i where i.reservation_id = p_reservation_id)
     or exists (select 1 from public.checkout_balance_overrides o where o.reservation_id = p_reservation_id)
  then
    raise exception 'reservation_has_financial_history' using errcode = 'PT409';
  end if;

  insert into public.reservation_delete_audit(hotel_id, reservation_id, deleted_by, snapshot)
  values (
    p_hotel_id, p_reservation_id, auth.uid(),
    jsonb_build_object(
      'reservation_id', p_reservation_id,
      'hotel_id', p_hotel_id,
      'status', v_status,
      'check_in', v_check_in,
      'check_out', v_check_out,
      'room_id', v_room_id,
      'primary_guest_id', v_guest,
      'created_at', v_created,
      'deleted_at', now(),
      'confirmation_format', 'SIL <first8>',
      'eligibility_checks_passed', jsonb_build_array('no_stay','no_statutory','no_pos','no_financial')
    )
  );

  delete from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id;
end;
$$;

revoke all on function public.delete_pristine_reservation(uuid, uuid, text) from public, anon;
grant execute on function public.delete_pristine_reservation(uuid, uuid, text) to authenticated, service_role;

-- ═════════════════════════════════════════════════════════════════════════════
-- 8. Versioned capability registry
-- ═════════════════════════════════════════════════════════════════════════════
create table if not exists public.application_capabilities (
  capability_key text primary key,
  capability_version integer not null,
  installed_at timestamptz not null default now(),
  installed_by_migration text not null
);
alter table public.application_capabilities enable row level security;

-- Authenticated members may READ capability metadata; nobody writes it directly
-- (migrations own it — they run as the table owner and bypass RLS).
drop policy if exists "members read capabilities" on public.application_capabilities;
create policy "members read capabilities"
  on public.application_capabilities for select to authenticated using (true);

-- This migration installs / upgrades these capability versions.
insert into public.application_capabilities(capability_key, capability_version, installed_by_migration) values
  ('front_office_role_authorization', 1, '20260720142531_front_office_role_authorization.sql'),
  ('front_office_role_authorization_hardening', 1, '20260721054426_front_office_role_authorization_hardening.sql')
on conflict (capability_key) do update
  set capability_version = excluded.capability_version,
      installed_at = now(),
      installed_by_migration = excluded.installed_by_migration;

-- Register the pre-existing capabilities ONLY after verifying their exact objects.
do $$
begin
  if to_regclass('public.user_view_profiles') is not null then
    insert into public.application_capabilities(capability_key, capability_version, installed_by_migration)
    values ('view_profiles', 1, '20260720102851_user_view_profiles.sql')
    on conflict (capability_key) do update set capability_version = 1;
  end if;

  if to_regclass('public.checkout_balance_overrides') is not null
     and exists (select 1 from pg_proc where proname='checkout_reservation' and pronargs=4) then
    insert into public.application_capabilities(capability_key, capability_version, installed_by_migration)
    values ('checkout_balance_override', 2, '202607170008_invoice_folio_reconciliation.sql')
    on conflict (capability_key) do update set capability_version = 2;
  end if;

  -- invoice reconciliation v2: verify MORE than names — exact 2-arg signatures,
  -- the frozen-snapshot columns, and the supporting tables/constraints.
  if exists (
        select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='issue_invoice'
          and pg_get_function_identity_arguments(p.oid) in ('p_invoice_id uuid, p_idempotency_key text','uuid, text')
      )
     and exists (
        select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
        where n.nspname='public' and p.proname='create_credit_note'
          and pg_get_function_identity_arguments(p.oid) in ('p_invoice_id uuid, p_idempotency_key text','uuid, text')
      )
     and to_regclass('public.invoice_items') is not null
     and to_regclass('public.checkout_balance_overrides') is not null
     and exists (select 1 from pg_attribute where attrelid='public.invoices'::regclass and attname='seller_name' and not attisdropped)
     and exists (select 1 from pg_attribute where attrelid='public.invoices'::regclass and attname='stay_check_in' and not attisdropped)
     -- the one-credit-note-per-original rule is a unique INDEX (not a constraint).
     and to_regclass('public.invoices_one_credit_note_per_original') is not null
  then
    insert into public.application_capabilities(capability_key, capability_version, installed_by_migration)
    values ('invoice_folio_reconciliation', 2, '202607170008_invoice_folio_reconciliation.sql')
    on conflict (capability_key) do update set capability_version = 2;
  end if;
end;
$$;

-- Structured, versioned capability probe. Availability is verified against the
-- ACTUAL objects; the version is read from the registry above (0 if absent).
create or replace function public.front_office_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  with v as (select capability_key, capability_version from public.application_capabilities)
  select jsonb_build_object(
    'reservationCommands', jsonb_build_object('available', true, 'version', 1),
    'roleAuthorization', jsonb_build_object(
      'available',
        exists (select 1 from pg_proc where proname='has_hotel_role')
        and exists (select 1 from pg_proc where proname='delete_pristine_reservation')
        and exists (select 1 from pg_proc where proname='enforce_reservation_authz'),
      'version', case
        when exists (select 1 from v where capability_key='front_office_role_authorization_hardening') then 2
        else coalesce((select capability_version from v where capability_key='front_office_role_authorization'), 0)
      end
    ),
    'checkoutBalanceOverride', jsonb_build_object(
      'available',
        (to_regclass('public.checkout_balance_overrides') is not null)
        and exists (select 1 from pg_proc where proname='checkout_reservation' and pronargs=4),
      'version', coalesce((select capability_version from v where capability_key='checkout_balance_override'), 0)
    ),
    'invoiceReconciliationV2', jsonb_build_object(
      'available',
        exists (select 1 from pg_proc where proname='issue_invoice')
        and exists (select 1 from pg_proc where proname='create_credit_note')
        and (to_regclass('public.invoice_items') is not null)
        and exists (select 1 from pg_attribute where attrelid='public.invoices'::regclass and attname='stay_check_in' and not attisdropped),
      'version', coalesce((select capability_version from v where capability_key='invoice_folio_reconciliation'), 0)
    ),
    'viewProfilesPersistence', jsonb_build_object(
      'available', (to_regclass('public.user_view_profiles') is not null),
      'version', coalesce((select capability_version from v where capability_key='view_profiles'), 0)
    )
  );
$$;

revoke all on function public.front_office_capabilities() from public, anon;
grant execute on function public.front_office_capabilities() to authenticated, service_role;

commit;
