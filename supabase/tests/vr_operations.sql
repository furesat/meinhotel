-- Ferienwohnungen phases 2–6 (20260930120000_vr_turnover.sql and later).
\set ON_ERROR_STOP on

-- Phase 2: default cleaner on the Objekt, turnover jobs marked by source.
do $$
declare
  ha uuid := 'aaaaaaaa-0000-0000-0000-00000000000a';
  owner_a uuid := '11111111-0000-0000-0000-000000000001';
  prop uuid; caught boolean := false;
begin
  perform set_config('request.jwt.claim.sub', owner_a::text, true);
  insert into public.vr_properties (hotel_id, name, cleaner_user_id, cleaning_contact)
  values (ha, 'Turnover Haus', owner_a, 'Putzfee GmbH +43 1 234') returning id into prop;
  insert into public.housekeeping_assignments (hotel_id, work_date, room_id, assignee_user_id, task_type, source)
  values (ha, '2031-08-01', 'a0111111-0000-0000-0000-000000000101', owner_a, 'departure', 'vr_turnover');
  begin
    insert into public.housekeeping_assignments (hotel_id, work_date, room_id, task_type, source)
    values (ha, '2031-08-02', 'a0111111-0000-0000-0000-000000000101', 'departure', 'other');
  exception when check_violation then caught := true; end;
  assert caught, 'VO1 unknown job source rejected';
  assert (select count(*) from public.housekeeping_assignments where source = 'vr_turnover' and hotel_id = ha) = 1, 'VO2 turnover job stored';
  raise notice 'PASS VO turnover jobs';
end $$;
