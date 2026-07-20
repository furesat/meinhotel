-- Front-office role authorization (Phase 1 post-merge security audit).
--
-- Additive + idempotent. Adds:
--   1. Reusable role helpers (current_hotel_role / has_hotel_role /
--      require_hotel_role) that mirror lib/auth/permissions in the database.
--   2. A safe erroneous-record deletion RPC (delete_pristine_reservation) that
--      re-checks eligibility inside one transaction and refuses with a typed
--      reason — the old direct cascade delete is removed from RLS.
--   3. An append-only reservation_delete_audit table.
--   4. A read-only front_office_capabilities() readiness probe.
--   5. Role-aware RLS on reservations + rooms (no direct reservation DELETE;
--      housekeeping may touch room state; role-gated reservation writes).
--
-- Roles: owner, manager, front_office, housekeeping, accounting, staff
-- (hotel_members.role — 202607020001_team_roles_member_add.sql).
--
-- The owner applies this MANUALLY in the Supabase SQL editor. It is NOT applied
-- to production by this change. Verified on disposable PostgreSQL only.

-- ─────────────────────────────────────────────────────────────────────────────
-- 1. Role helper functions
-- ─────────────────────────────────────────────────────────────────────────────

-- The caller's role in the target hotel, or null when they are not a member.
create or replace function public.current_hotel_role(target_hotel_id uuid)
returns text
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select hm.role
  from public.hotel_members hm
  where hm.hotel_id = target_hotel_id
    and hm.user_id = auth.uid()
  limit 1;
$$;

-- True when the caller's role in the hotel is one of `allowed_roles`. The role
-- is read only from hotel_members (never raw_user_meta_data).
create or replace function public.has_hotel_role(target_hotel_id uuid, allowed_roles text[])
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
      and hm.role = any(allowed_roles)
  );
$$;

-- Raise 42501 unless the caller holds one of `allowed_roles` in the hotel.
create or replace function public.require_hotel_role(target_hotel_id uuid, allowed_roles text[])
returns void
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if not public.has_hotel_role(target_hotel_id, allowed_roles) then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.current_hotel_role(uuid) from public;
revoke all on function public.has_hotel_role(uuid, text[]) from public;
revoke all on function public.require_hotel_role(uuid, text[]) from public;
revoke all on function public.current_hotel_role(uuid) from anon;
revoke all on function public.has_hotel_role(uuid, text[]) from anon;
revoke all on function public.require_hotel_role(uuid, text[]) from anon;
grant execute on function public.current_hotel_role(uuid) to authenticated, service_role;
grant execute on function public.has_hotel_role(uuid, text[]) to authenticated, service_role;
grant execute on function public.require_hotel_role(uuid, text[]) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 2. Append-only erroneous-record deletion audit
-- ─────────────────────────────────────────────────────────────────────────────

create table if not exists public.reservation_delete_audit (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  reservation_id uuid not null,
  deleted_by uuid references auth.users(id),
  deleted_at timestamptz not null default now(),
  snapshot jsonb not null
);
create index if not exists reservation_delete_audit_hotel_idx
  on public.reservation_delete_audit(hotel_id, deleted_at desc);

alter table public.reservation_delete_audit enable row level security;

-- Owner/manager may read the audit trail; nobody may modify or delete it
-- directly (append-only; rows are written by the SECURITY DEFINER RPC).
drop policy if exists "managers read reservation delete audit" on public.reservation_delete_audit;
create policy "managers read reservation delete audit"
  on public.reservation_delete_audit for select to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']));

-- ─────────────────────────────────────────────────────────────────────────────
-- 3. Safe erroneous-record hard delete
-- ─────────────────────────────────────────────────────────────────────────────

-- Delete a reservation that was created in error and never consumed. Owner or
-- manager only. Locks the row, re-checks every eligibility condition inside one
-- transaction, writes an audit row, then deletes (FK cascade removes only the
-- operational placeholders — room_stays / stay_guests / reservation_guests /
-- guest_cards). It NEVER deletes financial or statutory history: if any exists
-- it raises a typed reason and changes nothing.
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
  v_snapshot jsonb;
begin
  -- Role gate (independent of RLS, which the definer bypasses).
  if not public.has_hotel_role(p_hotel_id, array['owner','manager']) then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;

  if coalesce(p_confirmation, '') = '' then
    raise exception 'reservation_not_pristine' using errcode = 'PT400';
  end if;

  -- Lock the reservation for the duration of the transaction.
  select r.status, r.checked_in_at, r.checked_out_at, to_jsonb(r.*)
    into v_status, v_checked_in, v_checked_out, v_snapshot
  from public.reservations r
  where r.id = p_reservation_id and r.hotel_id = p_hotel_id
  for update;

  if not found then
    raise exception 'reservation_not_pristine' using errcode = 'PT404';
  end if;

  -- Stay history: only an unconsumed inquiry/confirmed reservation qualifies.
  if v_status not in ('inquiry', 'confirmed')
     or v_checked_in is not null
     or v_checked_out is not null then
    raise exception 'reservation_has_stay_history' using errcode = 'PT409';
  end if;

  -- Completed registration cards are statutory history.
  if exists (
    select 1 from public.guest_cards gc
    where gc.reservation_id = p_reservation_id
      and gc.completion_status in ('COMPLETED', 'VERIFIED')
  ) then
    raise exception 'reservation_has_stay_history' using errcode = 'PT409';
  end if;

  -- Financial history of any kind blocks deletion (never cascade-deleted).
  if exists (select 1 from public.folio_entries fe where fe.reservation_id = p_reservation_id)
     or exists (select 1 from public.payments p where p.reservation_id = p_reservation_id)
     or exists (select 1 from public.invoices i where i.reservation_id = p_reservation_id)
     or exists (select 1 from public.checkout_balance_overrides o where o.reservation_id = p_reservation_id)
  then
    raise exception 'reservation_has_financial_history' using errcode = 'PT409';
  end if;

  insert into public.reservation_delete_audit(hotel_id, reservation_id, deleted_by, snapshot)
  values (p_hotel_id, p_reservation_id, auth.uid(), v_snapshot);

  delete from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id;
end;
$$;

revoke all on function public.delete_pristine_reservation(uuid, uuid, text) from public;
revoke all on function public.delete_pristine_reservation(uuid, uuid, text) from anon;
grant execute on function public.delete_pristine_reservation(uuid, uuid, text) to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 4. Capability / readiness probe
-- ─────────────────────────────────────────────────────────────────────────────

-- Read-only. Inspects the ACTUAL objects/signatures the front office depends on
-- (never the migration-history table) so the application can fail closed for a
-- capability whose migration is not yet applied.
create or replace function public.front_office_capabilities()
returns jsonb
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select jsonb_build_object(
    'reservationCommands', true,
    'checkoutBalanceOverride',
      (to_regclass('public.checkout_balance_overrides') is not null)
      and exists (
        -- the override-capable checkout_reservation takes 4 args
        -- (p_hotel_id, p_reservation_id, p_allow_balance_due, p_override_reason).
        select 1 from pg_proc p
        where p.proname = 'checkout_reservation' and p.pronargs = 4
      ),
    'invoiceReconciliationV2',
      exists (select 1 from pg_proc where proname = 'issue_invoice')
      and exists (select 1 from pg_proc where proname = 'create_credit_note'),
    'viewProfilesPersistence', (to_regclass('public.user_view_profiles') is not null),
    'roleAuthorization',
      exists (select 1 from pg_proc where proname = 'has_hotel_role')
      and exists (select 1 from pg_proc where proname = 'delete_pristine_reservation')
  );
$$;

revoke all on function public.front_office_capabilities() from public;
grant execute on function public.front_office_capabilities() to authenticated, service_role;

-- ─────────────────────────────────────────────────────────────────────────────
-- 5. Role-aware RLS
-- ─────────────────────────────────────────────────────────────────────────────

-- reservations: keep SELECT for all members (operational need). Remove the broad
-- authenticated DELETE — deletion is only ever the pristine-delete RPC above.
-- Gate direct INSERT/UPDATE by role (RPC-driven transitions run SECURITY DEFINER
-- and are unaffected; the only direct writes are folio-lock + role-gated edits).
drop policy if exists "members can delete reservations" on public.reservations;

drop policy if exists "members can insert reservations" on public.reservations;
drop policy if exists "role members can insert reservations" on public.reservations;
create policy "role members can insert reservations"
  on public.reservations for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office']));

drop policy if exists "members can update reservations" on public.reservations;
drop policy if exists "role members can update reservations" on public.reservations;
create policy "role members can update reservations"
  on public.reservations for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office','accounting']));

-- rooms: SELECT stays open to members. Housekeeping may update room state
-- (housekeeping_status); assignment lives on reservations/room_stays, not here,
-- so housekeeping cannot change assignments through this policy. Keep INSERT/
-- DELETE to owner/manager (inventory administration).
drop policy if exists "members can update rooms" on public.rooms;
drop policy if exists "role members can update rooms" on public.rooms;
create policy "role members can update rooms"
  on public.rooms for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager','front_office','housekeeping']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager','front_office','housekeeping']));

drop policy if exists "members can insert rooms" on public.rooms;
drop policy if exists "role members can insert rooms" on public.rooms;
create policy "role members can insert rooms"
  on public.rooms for insert to authenticated
  with check (public.has_hotel_role(hotel_id, array['owner','manager']));

drop policy if exists "members can delete rooms" on public.rooms;
drop policy if exists "role members can delete rooms" on public.rooms;
create policy "role members can delete rooms"
  on public.rooms for delete to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']));

-- hotel_members: close the privilege-escalation hole. The old policy let ANY
-- member UPDATE any membership row (a staff member could set their own role to
-- owner). Now only owner/manager may change OTHER members' rows, and NOBODY may
-- update or delete their OWN membership directly (no self-escalation). Legitimate
-- member management still flows through add_hotel_member_by_email (owner-only,
-- SECURITY DEFINER). SELECT is unchanged.
drop policy if exists "members can update hotel memberships" on public.hotel_members;
drop policy if exists "managers update other memberships" on public.hotel_members;
create policy "managers update other memberships"
  on public.hotel_members for update to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']) and user_id <> auth.uid())
  with check (public.has_hotel_role(hotel_id, array['owner','manager']) and user_id <> auth.uid());

drop policy if exists "members can delete hotel memberships" on public.hotel_members;
drop policy if exists "managers delete other memberships" on public.hotel_members;
create policy "managers delete other memberships"
  on public.hotel_members for delete to authenticated
  using (public.has_hotel_role(hotel_id, array['owner','manager']) and user_id <> auth.uid());
