-- Erasure on request (Art. 17 GDPR) for one guest profile.
--
-- What an Austrian hotel must keep: the guest register for seven years
-- (§ 19 MeldeV) and tax records for seven years from the end of the calendar
-- year (§ 132 BAO). So a request is answered in two stages, decided here:
--   * inside that period   → only what the law does not ask for is removed
--     (contact data, preferences, allergies, notes, newsletter);
--   * after that period, or when the guest never stayed → everything that
--     identifies the person is removed; the stays stay as anonymous statistics.
-- Issued invoices are never changed. Owner / manager only.
create or replace function public.erase_guest_data(p_guest_id uuid)
returns text
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_guest public.guests%rowtype;
  v_today date;
  v_last date;
  v_full boolean;
  v_reservations uuid[];
  v_bookings uuid[];
begin
  select * into v_guest from public.guests where id = p_guest_id for update;
  -- Same answer for "does not exist" and "belongs to another hotel".
  if not found or not public.is_hotel_member(v_guest.hotel_id) then
    raise exception 'guest_not_found' using errcode = 'P0002';
  end if;
  if not public.has_hotel_role(v_guest.hotel_id, array['owner','manager']) then
    raise exception 'role_not_allowed' using errcode = '42501';
  end if;

  select (now() at time zone coalesce(nullif(h.timezone, ''), 'Europe/Vienna'))::date
    into v_today from public.hotels h where h.id = v_guest.hotel_id;

  -- Every stay this person took part in, as booker or as accompanying guest.
  select max(r.check_out) into v_last
  from public.reservations r
  where r.hotel_id = v_guest.hotel_id
    and r.status not in ('cancelled', 'no_show')
    and (r.primary_guest_id = p_guest_id
      or exists (select 1 from public.reservation_guests x where x.reservation_id = r.id and x.guest_id = p_guest_id)
      or exists (select 1 from public.reservation_occupants x where x.reservation_id = r.id and x.guest_id = p_guest_id)
      or exists (select 1 from public.stay_guests x where x.reservation_id = r.id and x.guest_id = p_guest_id));

  if v_last >= v_today or exists (
    select 1 from public.reservations r
    where r.hotel_id = v_guest.hotel_id and r.primary_guest_id = p_guest_id and r.status = 'checked_in'
  ) then
    raise exception 'guest_has_open_stay' using errcode = 'P0001';
  end if;
  v_full := v_last is null or v_today >= make_date(extract(year from v_last)::int + 8, 1, 1);

  select coalesce(array_agg(r.id), '{}') into v_reservations
  from public.reservations r
  where r.hotel_id = v_guest.hotel_id and r.primary_guest_id = p_guest_id;
  select coalesce(array_agg(distinct b.booking_id), '{}') into v_bookings
  from public.website_booking_rooms b
  where b.hotel_id = v_guest.hotel_id and b.reservation_id = any(v_reservations);

  delete from public.website_subscribers s
  where s.hotel_id = v_guest.hotel_id and lower(s.email) = lower(v_guest.email);

  update public.guests set
    email = null, phone = null, secondary_phone = null, language = null, notes = null,
    vip = false, marketing_consent = false, place_of_birth = null,
    room_preference = null, bed_preference = null, smoking_preference = null,
    allergy_notes = null, special_requests = null
  where id = p_guest_id;
  update public.reservation_occupants set phone = null, email = null
  where hotel_id = v_guest.hotel_id and guest_id = p_guest_id;
  update public.stay_guests set notes = null
  where hotel_id = v_guest.hotel_id and guest_id = p_guest_id and notes is not null;
  update public.guest_cards set marketing_consent = false
  where hotel_id = v_guest.hotel_id and guest_profile_id = p_guest_id and marketing_consent;
  update public.reservations set notes = null
  where id = any(v_reservations) and notes is not null;
  update public.website_bookings set guest_email = '', guest_phone = '', special_requests = null
  where hotel_id = v_guest.hotel_id and id = any(v_bookings);

  if not v_full then
    return 'reduced';
  end if;

  update public.guests set
    first_name = null, last_name = 'Anonym', gender = null, date_of_birth = null, nationality = null,
    address_line = null, city = null, zip = null, country = null,
    document_type = null, document_number = null, document_issued_by = null,
    document_issue_date = null, document_expiry_date = null,
    company_name = null, tax_id = null, billing_address = null,
    blacklist = false, internal_warning = null
  where id = p_guest_id;
  update public.reservation_occupants set nationality = null, date_of_birth = null
  where hotel_id = v_guest.hotel_id and guest_id = p_guest_id;
  update public.guest_cards set
    legal_first_name = null, legal_last_name = 'Anonym', birth_date = null, nationality = null,
    document_type = null, document_number = null, document_issue_date = null, document_issued_by = null,
    address_line = null, city = null, zip = null, country = null, signature = null
  where hotel_id = v_guest.hotel_id and guest_profile_id = p_guest_id;
  update public.website_bookings set
    guest_first_name = '', guest_last_name = 'Anonym', guest_country = null, guest_address = null
  where hotel_id = v_guest.hotel_id and id = any(v_bookings);
  return 'anonymized';
end;
$$;

revoke all on function public.erase_guest_data(uuid) from public, anon;
grant execute on function public.erase_guest_data(uuid) to authenticated;
