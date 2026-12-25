-- Erasure on request (erase_guest_data) — real database proof on the harness.
insert into auth.users (id, email) values
  ('88888888-0000-0000-0000-000000000018','desk@a.example') on conflict do nothing;
insert into public.hotel_members (hotel_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','88888888-0000-0000-0000-000000000018','front_office') on conflict do nothing;

insert into public.guests (id, hotel_id, first_name, last_name, email, phone, nationality, date_of_birth, document_number, allergy_notes, billing_address, marketing_consent, blacklist)
select ('a9222222-0000-0000-0000-00000000000' || n)::uuid, 'aaaaaaaa-0000-0000-0000-00000000000a', 'Eva', 'Test' || n,
  'eva' || n || '@example.com', '+43 1', 'AT', '1980-01-01', 'P' || n, 'nuts', 'Gasse 1', true, true
from generate_series(1, 5) n;
-- 1: stayed last year · 2: stayed nine years ago · 3: arrives next month · 4: never stayed (cancelled) · 5: companion only
insert into public.reservations (id, hotel_id, primary_guest_id, status, check_in, check_out, adults, children, reservation_type, notes) values
  ('a5222222-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-00000000000a','a9222222-0000-0000-0000-000000000001','checked_out', current_date - 400, current_date - 398, 1, 0, 'overnight', 'likes tea'),
  ('a5222222-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-00000000000a','a9222222-0000-0000-0000-000000000002','checked_out', current_date - 3300, current_date - 3298, 1, 0, 'overnight', 'x'),
  ('a5222222-0000-0000-0000-000000000003','aaaaaaaa-0000-0000-0000-00000000000a','a9222222-0000-0000-0000-000000000003','confirmed', current_date + 30, current_date + 32, 1, 0, 'overnight', null),
  ('a5222222-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-00000000000a','a9222222-0000-0000-0000-000000000004','cancelled', current_date + 30, current_date + 32, 1, 0, 'overnight', null);
insert into public.reservation_guests (hotel_id, reservation_id, guest_id) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','a5222222-0000-0000-0000-000000000001','a9222222-0000-0000-0000-000000000005');
insert into public.website_subscribers (hotel_id, email) values
  ('aaaaaaaa-0000-0000-0000-00000000000a','EVA1@example.com'), ('bbbbbbbb-0000-0000-0000-00000000000b','eva1@example.com');

create or replace function pg_temp.expect_error(p_user text, p_guest text, p_message text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user, true);
  begin
    perform public.erase_guest_data(p_guest::uuid);
  exception when others then
    if sqlerrm = p_message then return; end if;
    raise exception 'expected %, got %', p_message, sqlerrm;
  end;
  raise exception 'expected %, but the call succeeded', p_message;
end $$;

do $$
declare g public.guests%rowtype;
begin
  -- Reception may not erase; another hotel's owner does not even learn the guest exists.
  perform pg_temp.expect_error('88888888-0000-0000-0000-000000000018','a9222222-0000-0000-0000-000000000001','role_not_allowed');
  perform pg_temp.expect_error('22222222-0000-0000-0000-000000000002','a9222222-0000-0000-0000-000000000001','guest_not_found');
  perform pg_temp.expect_error('11111111-0000-0000-0000-000000000001','a9222222-0000-0000-0000-000000000003','guest_has_open_stay');
  select * into g from public.guests where id = 'a9222222-0000-0000-0000-000000000001';
  if g.email is null then raise exception 'a refused call changed data'; end if;
  raise notice 'PASS GE1 role, tenant and open-stay guards';

  perform set_config('request.jwt.claim.sub','11111111-0000-0000-0000-000000000001', true);
  if public.erase_guest_data('a9222222-0000-0000-0000-000000000001') <> 'reduced' then raise exception 'recent stay must be reduced only'; end if;
  select * into g from public.guests where id = 'a9222222-0000-0000-0000-000000000001';
  if g.email is not null or g.phone is not null or g.allergy_notes is not null or g.marketing_consent then raise exception 'voluntary data left'; end if;
  if g.first_name is distinct from 'Eva' or g.nationality is null or g.date_of_birth is null or g.document_number is null or g.billing_address is null or not g.blacklist then
    raise exception 'register / billing data must stay inside the retention period'; end if;
  if (select notes from public.reservations where id = 'a5222222-0000-0000-0000-000000000001') is not null then raise exception 'reservation note left'; end if;
  if (select count(*) from public.website_subscribers where lower(email) = 'eva1@example.com') <> 1 then raise exception 'newsletter: only this hotel''s entry goes'; end if;
  raise notice 'PASS GE2 inside retention: voluntary data removed, register kept';

  if public.erase_guest_data('a9222222-0000-0000-0000-000000000005') <> 'reduced' then raise exception 'a companion''s stay counts too'; end if;
  raise notice 'PASS GE3 companion stays start the retention period';

  if public.erase_guest_data('a9222222-0000-0000-0000-000000000002') <> 'anonymized' then raise exception 'old stay must be anonymised'; end if;
  if public.erase_guest_data('a9222222-0000-0000-0000-000000000004') <> 'anonymized' then raise exception 'never stayed must be anonymised'; end if;
  select * into g from public.guests where id = 'a9222222-0000-0000-0000-000000000002';
  if g.last_name <> 'Anonym' or coalesce(g.first_name, g.email, g.nationality, g.document_number, g.billing_address, g.allergy_notes) is not null or g.date_of_birth is not null or g.blacklist then
    raise exception 'identity left after anonymising'; end if;
  if not exists (select 1 from public.reservations where id = 'a5222222-0000-0000-0000-000000000002') then raise exception 'the stay itself must remain'; end if;
  raise notice 'PASS GE4 after retention: anonymous, statistics kept';
end $$;
\echo ALL GUEST-ERASURE TESTS COMPLETED
