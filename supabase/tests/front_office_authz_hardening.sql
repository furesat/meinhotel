-- Front-office authorization HARDENING proofs. Exercises every bypass through
-- the LOWEST-level API (direct RPC + direct Data API), not the UI/server action.
-- Runs on the disposable harness (bootstrap + every migration + seed) under
-- ON_ERROR_STOP=1. Owner U1 comes from the seed; role members are added here.

insert into auth.users (id, email) values
  ('44444444-0000-0000-0000-000000000004','m@h'), ('55555555-0000-0000-0000-000000000005','f@h'),
  ('66666666-0000-0000-0000-000000000006','h@h'), ('77777777-0000-0000-0000-000000000007','a@h'),
  ('88888888-0000-0000-0000-000000000008','s@h')
on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','44444444-0000-0000-0000-000000000004','manager'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','55555555-0000-0000-0000-000000000005','front_office'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','66666666-0000-0000-0000-000000000006','housekeeping'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','77777777-0000-0000-0000-000000000007','accounting'),
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000008','staff')
on conflict do nothing;

-- Complete the hotel's seller identity so issue_invoice's snapshot is valid.
update public.hotels set legal_name='A GmbH', legal_address='Main 1', address_zip='1010', address_city='Wien', country='AT', tax_id='ATU1'
  where id='aaaaaaaa-0000-0000-0000-00000000000a';

-- ── Direct RPC: reservation transition role gate ─────────────────────────────
-- Housekeeping/staff/accounting must NOT be able to check in directly; front
-- office may. Uses a real confirmed reservation with a room (seeded as owner).
do $$
declare v_res uuid; v_role text; ok boolean;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true); -- owner
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101','confirmed',
    '2039-01-01','2039-01-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;

  -- housekeeping, staff, accounting → forbidden
  for v_role in select unnest(array['66666666-0000-0000-0000-000000000006','88888888-0000-0000-0000-000000000008','77777777-0000-0000-0000-000000000007']) loop
    perform set_config('request.jwt.claim.sub', v_role, true);
    ok := false;
    begin
      perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'checked_in', null, null);
    exception when sqlstate '42501' then ok := true;
    end;
    assert ok, 'non-operational role must not check in directly via RPC';
    assert (select status from public.reservations where id=v_res) = 'confirmed', 'reservation unchanged after forbidden RPC';
  end loop;

  -- front office → allowed
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'checked_in', null, null);
  assert (select status from public.reservations where id=v_res) = 'checked_in', 'front office may check in';
end $$;

-- ── Direct RPC: checkout normal vs override role gate ─────────────────────────
do $$
declare v_res uuid; ok boolean;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000102','confirmed',
    '2039-02-01','2039-02-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;
  perform public.transition_pms_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, 'checked_in', null, null);

  -- zero-balance normal checkout: accounting is NOT allowed (owner/manager/front_office only)
  perform set_config('request.jwt.claim.sub','77777777-0000-0000-0000-000000000007', true); -- accounting
  ok := false;
  begin perform public.checkout_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, false, null);
  exception when sqlstate 'PT403' then ok := true; end;
  assert ok, 'accounting must not perform a normal checkout';

  -- front office may do the zero-balance checkout
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  perform public.checkout_reservation('aaaaaaaa-0000-0000-0000-00000000000a', v_res, false, null);
  assert (select status from public.reservations where id=v_res) = 'checked_out', 'front office may checkout a zero balance';
end $$;

-- ── Direct RPC: invoice issue is accounting-grade ────────────────────────────
do $$
declare v_res uuid; v_inv uuid; ok boolean;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null, 'confirmed','2039-03-01','2039-03-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;
  v_inv := gen_random_uuid();
  insert into public.invoices(id,hotel_id,reservation_id,type,status,currency,bill_to_name) values (v_inv,'aaaaaaaa-0000-0000-0000-00000000000a',v_res,'invoice','draft','EUR','X');
  insert into public.invoice_items(invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) values (v_inv,'aaaaaaaa-0000-0000-0000-00000000000a','Room','accommodation',1,10000,10,10000,0);

  -- front office cannot ISSUE (issue is owner/manager/accounting)
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  ok := false;
  begin perform public.issue_invoice(v_inv, 'k1'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'front office must not issue an invoice directly';
  assert (select status from public.invoices where id=v_inv) = 'draft', 'invoice stayed a draft';

  -- accounting may issue
  perform set_config('request.jwt.claim.sub','77777777-0000-0000-0000-000000000007', true);
  perform public.issue_invoice(v_inv, 'k1');
  assert (select status from public.invoices where id=v_inv) = 'issued', 'accounting may issue';
end $$;

-- ── Direct RPC: payment create / refund role gate ────────────────────────────
do $$
declare v_res uuid; ok boolean;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null, 'confirmed','2039-04-01','2039-04-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;

  -- housekeeping cannot create a payment
  perform set_config('request.jwt.claim.sub','66666666-0000-0000-0000-000000000006', true);
  ok := false;
  begin perform public.create_pms_payment('aaaaaaaa-0000-0000-0000-00000000000a',v_res,null,'charge','cash',1000,'','','hk-pay'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'housekeeping must not create a payment directly';

  -- front office may charge, but NOT refund
  perform set_config('request.jwt.claim.sub','55555555-0000-0000-0000-000000000005', true);
  perform public.create_pms_payment('aaaaaaaa-0000-0000-0000-00000000000a',v_res,null,'charge','cash',1000,'','','fo-pay');
  ok := false;
  begin perform public.create_pms_payment('aaaaaaaa-0000-0000-0000-00000000000a',v_res,null,'refund','cash',500,'','','fo-ref'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'front office must not refund';

  -- accounting may refund
  perform set_config('request.jwt.claim.sub','77777777-0000-0000-0000-000000000007', true);
  perform public.create_pms_payment('aaaaaaaa-0000-0000-0000-00000000000a',v_res,null,'refund','cash',500,'','','acct-ref');
end $$;

-- ── Direct RPC: narrow housekeeping status ───────────────────────────────────
do $$
declare ok boolean;
begin
  -- staff denied
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  ok := false;
  begin perform public.set_room_housekeeping_status('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101','clean'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'staff must not set housekeeping status';
  -- invalid status rejected (even for housekeeping)
  perform set_config('request.jwt.claim.sub','66666666-0000-0000-0000-000000000006', true);
  ok := false;
  begin perform public.set_room_housekeeping_status('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101','painted'); exception when sqlstate 'PT400' then ok := true; end;
  assert ok, 'invalid housekeeping status rejected';
  -- housekeeping may set a valid status
  perform public.set_room_housekeeping_status('aaaaaaaa-0000-0000-0000-00000000000a','a0111111-0000-0000-0000-000000000101','dirty');
  assert (select housekeeping_status from public.rooms where id='a0111111-0000-0000-0000-000000000101')='dirty', 'housekeeping set status';
end $$;

-- ── Direct Data API: lifecycle columns are off-limits ────────────────────────
do $$
declare v_res uuid; n int;
begin
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  v_res := (public.create_pms_reservation(
    'aaaaaaaa-0000-0000-0000-00000000000a', null, 'confirmed','2039-05-01','2039-05-03',1,0,null,'overnight',
    null,null,null,null,null,null,null,'a9111111-0000-0000-0000-000000000001',null,null)->>'reservation_id')::uuid;

  -- Even the OWNER, going through the direct Data API, cannot change reservation
  -- columns: reservations has NO authenticated UPDATE policy (every mutation
  -- flows through a scoped RPC), so a direct UPDATE silently affects ZERO rows.
  -- Belt-and-braces: the reservation trigger also raises PT403 on the direct
  -- path if a permissive policy is ever re-introduced.
  n := 1;
  begin
    perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
    set local role authenticated;
    update public.reservations set status='checked_in' where id=v_res;
    get diagnostics n = row_count;
  exception when sqlstate 'PT403' then n := 0;
  end;
  reset role;
  assert n = 0, 'direct Data API lifecycle update must change no rows';
  assert (select status from public.reservations where id=v_res)='confirmed', 'reservation unchanged';

  n := 1;
  begin
    set local role authenticated;
    update public.reservations set folio_locked=true where id=v_res;
    get diagnostics n = row_count;
  exception when sqlstate 'PT403' then n := 0;
  end;
  reset role;
  assert n = 0, 'direct folio_locked update must change no rows';
  assert (select folio_locked from public.reservations where id=v_res) is not true, 'folio_locked unchanged';

  -- A direct Data API INSERT into reservations is likewise denied for every
  -- authenticated role (no INSERT policy; creation is RPC-only).
  n := 1;
  begin
    set local role authenticated;
    insert into public.reservations (hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type)
    values ('aaaaaaaa-0000-0000-0000-00000000000a','a9111111-0000-0000-0000-000000000001','confirmed','2039-06-01','2039-06-02',1,0,'overnight');
    get diagnostics n = row_count;
  exception when others then n := 0;
  end;
  reset role;
  assert n = 0, 'direct Data API reservation INSERT must be denied';
end $$;

-- ── Membership hierarchy ─────────────────────────────────────────────────────
do $$
declare v_staff_member uuid; v_mgr_member uuid; v_owner_member uuid; ok boolean;
begin
  select id into v_staff_member from public.hotel_members where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and role='staff';
  select id into v_mgr_member from public.hotel_members where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and role='manager';
  select id into v_owner_member from public.hotel_members where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and role='owner';

  -- manager cannot promote staff to owner (transfer required) or to manager
  perform set_config('request.jwt.claim.sub','44444444-0000-0000-0000-000000000004', true);
  ok := false; begin perform public.set_hotel_member_role('aaaaaaaa-0000-0000-0000-00000000000a', v_staff_member, 'owner'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'manager cannot promote to owner';
  ok := false; begin perform public.set_hotel_member_role('aaaaaaaa-0000-0000-0000-00000000000a', v_staff_member, 'manager'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'manager cannot create a manager';
  -- manager cannot edit the owner
  ok := false; begin perform public.set_hotel_member_role('aaaaaaaa-0000-0000-0000-00000000000a', v_owner_member, 'manager'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'manager cannot edit an owner';
  -- manager MAY set staff -> front_office
  perform public.set_hotel_member_role('aaaaaaaa-0000-0000-0000-00000000000a', v_staff_member, 'front_office');
  assert (select role from public.hotel_members where id=v_staff_member)='front_office', 'manager manages lower roles';

  -- no self role change (manager on their own row)
  ok := false; begin perform public.set_hotel_member_role('aaaaaaaa-0000-0000-0000-00000000000a', v_mgr_member, 'staff'); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'no self role change';

  -- owner cannot remove the last owner (only owner in hotel A)
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  ok := false; begin perform public.remove_hotel_member('aaaaaaaa-0000-0000-0000-00000000000a', v_owner_member); exception when sqlstate '42501' then ok := true; end;
  assert ok, 'the last owner cannot be removed';

  -- direct authenticated UPDATE/DELETE of hotel_members is denied (no policy)
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  set local role authenticated;
  update public.hotel_members set role='owner' where id=v_staff_member;  -- 0 rows (no policy)
  reset role;
  assert (select role from public.hotel_members where id=v_staff_member) <> 'owner', 'no direct self escalation';
end $$;

-- ── Owner transfer is atomic and keeps an owner ──────────────────────────────
do $$
declare v_mgr_member uuid;
begin
  select id into v_mgr_member from public.hotel_members where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and role='manager';
  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true); -- owner
  perform public.transfer_hotel_ownership('aaaaaaaa-0000-0000-0000-00000000000a', v_mgr_member, true);
  assert (select role from public.hotel_members where id=v_mgr_member)='owner', 'target promoted to owner';
  assert (select role from public.hotel_members where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and user_id='11111111-0000-0000-0000-000000000001')='manager', 'previous owner demoted';
  assert (select count(*) from public.hotel_members where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and role='owner')=1, 'exactly one owner remains';
  assert exists(select 1 from public.hotel_member_audit where hotel_id='aaaaaaaa-0000-0000-0000-00000000000a' and operation='ownership_transfer'), 'transfer audited';
end $$;

-- ── Capability metadata is not client-writable ───────────────────────────────
do $$
declare ok boolean;
begin
  perform set_config('request.jwt.claim.sub','88888888-0000-0000-0000-000000000008', true);
  set local role authenticated;
  ok := false;
  begin insert into public.application_capabilities(capability_key,capability_version,installed_by_migration) values('fake',99,'x'); exception when others then ok := true; end;
  reset role;
  assert ok, 'authenticated users cannot forge capability versions';
end $$;

select 'front_office_authz_hardening.sql OK' as result;
