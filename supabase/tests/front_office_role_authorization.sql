-- Front-office role authorization: role helpers, capability probe and the safe
-- erroneous-record deletion RPC. Runs on the disposable harness (bootstrap +
-- every migration + seed) under ON_ERROR_STOP=1, so any failed assertion or an
-- unexpected raise aborts the whole suite.

-- Additional role members in Hotel A (owner U1 comes from the seed).
insert into auth.users (id, email) values
  ('44444444-0000-0000-0000-000000000004','manager@a.example'),
  ('55555555-0000-0000-0000-000000000005','front@a.example'),
  ('66666666-0000-0000-0000-000000000006','house@a.example'),
  ('77777777-0000-0000-0000-000000000007','acct@a.example'),
  ('88888888-0000-0000-0000-000000000008','staff@a.example')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','55555555-0000-0000-0000-000000000005','front_office'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','66666666-0000-0000-0000-000000000006','housekeeping'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','77777777-0000-0000-0000-000000000007','accounting'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff')
on conflict do nothing;

-- ── 1. Role helpers ──────────────────────────────────────────────────────────
do $$
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  assert public.current_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a') = 'owner', 'owner role reads back';
  assert public.has_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a', array['owner','manager']), 'owner is in the set';
  assert not public.has_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a', array['accounting']), 'owner is not accounting';
  -- cross-hotel: the owner of A is not a member of B → null role, no grant.
  assert public.current_hotel_role('bbbbbbbb-0000-0000-0000-00000000000b') is null, 'no cross-hotel role';
  assert not public.has_hotel_role('bbbbbbbb-0000-0000-0000-00000000000b', array['owner']), 'no cross-hotel grant';

  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  assert public.current_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a') = 'staff', 'staff role reads back';
  assert not public.has_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a', array['owner','manager','accounting']), 'staff is excluded';

  -- anonymous (no jwt sub) → no role.
  perform set_config('request.jwt.claim.sub','', true);
  assert public.current_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a') is null, 'anon has no role';
end $$;

-- require_hotel_role raises 42501 for the wrong role, returns for the right one.
do $$
begin
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  begin
    perform public.require_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a', array['owner','manager']);
    raise exception 'require_hotel_role should have raised for staff';
  exception when sqlstate '42501' then null;
  end;
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  perform public.require_hotel_role('aaaaaaaa-0000-0000-0000-00000000000a', array['owner','manager']); -- manager: no raise
end $$;

-- ── 2. Capability probe: full install → available with correct versions ──────
do $$
declare caps jsonb;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  caps := public.front_office_capabilities();
  assert (caps->'reservationCommands'->>'available')::boolean, 'reservation commands available';
  assert (caps->'checkoutBalanceOverride'->>'available')::boolean, 'checkout override available';
  assert (caps->'invoiceReconciliationV2'->>'available')::boolean, 'invoice reconciliation available';
  assert (caps->'viewProfilesPersistence'->>'available')::boolean, 'view profiles available';
  assert (caps->'roleAuthorization'->>'available')::boolean, 'role authorization available';
  -- versions come from the migration-owned registry (roleAuthorization = 3 once
  -- the hardening + corrections migrations are applied; reconciliation/override = 2).
  assert (caps->'roleAuthorization'->>'version')::int = 3, 'role authz version (hardened + corrections = 3)';
  assert (caps->'checkoutBalanceOverride'->>'version')::int = 2, 'checkout override v2';
  assert (caps->'invoiceReconciliationV2'->>'version')::int = 2, 'reconciliation v2';
  assert (caps->'viewProfilesPersistence'->>'version')::int = 1, 'view profiles v1';
end $$;

-- ── 3. Safe pristine delete + eligibility + audit ────────────────────────────

-- A pristine inquiry reservation is deletable by owner (audit written); a
-- non-owner (staff) is refused; the empty confirmation is refused.
do $$
declare v_res uuid;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null, 'inquiry','2005-09-01','2005-09-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;

  -- empty confirmation refused
  begin
    perform public.delete_pristine_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, '');
    raise exception 'empty confirmation must be refused';
  exception when sqlstate 'PT400' then null;
  end;

  -- staff refused (role gate)
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  begin
    perform public.delete_pristine_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'DELETE');
    raise exception 'staff must not hard-delete';
  exception when sqlstate '42501' then null;
  end;
  assert exists(select 1 from public.reservations where id = v_res), 'refused attempts change nothing';

  -- back to owner: a wrong (old-style) confirmation is now refused with PT400
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  begin
    perform public.delete_pristine_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'DELETE');
    raise exception 'wrong confirmation must be refused';
  exception when sqlstate 'PT400' then null;
  end;

  -- owner deletes it with the EXACT confirmation → gone + audited
  perform public.delete_pristine_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'SIL ' || upper(substr(v_res::text,1,8)));
  assert not exists(select 1 from public.reservations where id = v_res), 'pristine reservation deleted';
  assert exists(select 1 from public.reservation_delete_audit where reservation_id = v_res), 'deletion audited';
end $$;

-- Financial history (a checkout override row) blocks deletion; nothing changes.
do $$
declare v_res uuid;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null, 'confirmed','2005-10-01','2005-10-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;
  insert into public.checkout_balance_overrides(hotel_id, reservation_id, open_balance_cents, currency, reason, authorized_by)
    values ('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 500, 'EUR', 'test history', '11111111-0000-0000-0000-000000000001');
  begin
    perform public.delete_pristine_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'SIL ' || upper(substr(v_res::text,1,8)));
    raise exception 'financial history must block delete';
  exception when sqlstate 'PT409' then null;
  end;
  assert exists(select 1 from public.reservations where id = v_res), 'reservation intact after financial refusal';
  assert exists(select 1 from public.checkout_balance_overrides where reservation_id = v_res), 'financial history NOT cascade-deleted';
end $$;

-- Consumed stay history (checked_in) blocks deletion.
do $$
declare v_res uuid;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null, 'confirmed','2005-11-01','2005-11-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;
  update public.reservations set status = 'checked_in', checked_in_at = now() where id = v_res;
  begin
    perform public.delete_pristine_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'SIL ' || upper(substr(v_res::text,1,8)));
    raise exception 'stay history must block delete';
  exception when sqlstate 'PT409' then null;
  end;
  assert exists(select 1 from public.reservations where id = v_res), 'checked-in reservation intact';
end $$;

-- Cross-hotel: owner of A cannot delete via hotel B id (not a member of B).
do $$
declare v_res uuid;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null, 'inquiry','2005-12-01','2005-12-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;
  begin
    perform public.delete_pristine_reservation('bbbbbbbb-0000-0000-0000-00000000000b', v_res, 'DELETE');
    raise exception 'cross-hotel delete must be refused';
  exception when sqlstate '42501' then null;
  end;
  assert exists(select 1 from public.reservations where id = v_res), 'reservation intact after cross-hotel refusal';
  -- clean up
  perform public.delete_pristine_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'SIL ' || upper(substr(v_res::text,1,8)));
end $$;

select 'front_office_role_authorization.sql OK' as result;
