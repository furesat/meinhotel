-- The price a guest accepts online becomes the price of the PMS reservation.
-- Until now it was kept in website_bookings only: the reservation showed 0, and
-- the night audit could not be closed once the guest was in house.
--
-- 1) record_website_booking_price: stores the accepted price per night.
-- 2) create_website_booking: calls it for every room, in the same transaction.
--    Its reservation note is also neutral now (it was Turkish for every hotel)
--    and names the amount of each extra, which the desk still has to post.
--
-- Safe in either order with the app: an older app sends no nights, then the
-- booking is stored as before, without a price.

create or replace function public.record_website_booking_price(
  p_hotel_id uuid,
  p_reservation_id uuid,
  p_rate_plan_id uuid,
  p_currency text,
  p_total_cents integer,
  p_agreed boolean,
  p_nights jsonb
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_res public.reservations%rowtype;
  v_pricing_id uuid;
  v_expected date[];
  v_dates date[];
  v_total integer;
begin
  if p_nights is null or jsonb_typeof(p_nights) <> 'array' or coalesce(p_currency, '') !~ '^[A-Z]{3}$' then
    return;
  end if;
  select * into v_res from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id;
  if not found or exists (
    select 1 from public.reservation_pricing where hotel_id = p_hotel_id and reservation_id = p_reservation_id
  ) then
    return;
  end if;

  -- Only a complete breakdown that adds up to the accepted total is stored.
  select array_agg((n->>'stay_date')::date order by (n->>'stay_date')::date), sum((n->>'final_cents')::integer)
    into v_dates, v_total
    from jsonb_array_elements(p_nights) n;
  select array_agg(d::date order by d) into v_expected
    from generate_series(v_res.check_in, v_res.check_out - 1, interval '1 day') d;
  if v_dates is distinct from v_expected or v_total is distinct from p_total_cents then
    return;
  end if;

  insert into public.reservation_pricing (
    hotel_id, reservation_id, price_mode, pricing_source, rate_plan_id, currency,
    agreement_status, pricing_status, locked_at
  ) values (
    p_hotel_id, p_reservation_id, 'automatic', 'rate_engine', p_rate_plan_id, p_currency,
    case when p_agreed then 'confirmed' else 'draft' end,
    case when p_agreed then 'confirmed' else 'draft' end,
    case when p_agreed then now() end
  ) returning id into v_pricing_id;

  insert into public.reservation_night_prices (
    hotel_id, reservation_id, reservation_pricing_id, stay_date, currency, source,
    original_base_cents, discount_cents, tax_cents, final_cents
  )
  select p_hotel_id, p_reservation_id, v_pricing_id, (n->>'stay_date')::date, p_currency, 'rate_engine',
    (n->>'original_base_cents')::integer, coalesce((n->>'discount_cents')::integer, 0),
    coalesce((n->>'tax_cents')::integer, 0), (n->>'final_cents')::integer
  from jsonb_array_elements(p_nights) n;

  perform public.recalculate_reservation_pricing_totals(v_pricing_id);

  insert into public.reservation_pricing_audit (
    hotel_id, reservation_id, reservation_pricing_id, action, changed_nights
  ) values (p_hotel_id, p_reservation_id, v_pricing_id, 'website_booking', p_nights);
end;
$$;

revoke all on function public.record_website_booking_price(uuid, uuid, uuid, text, integer, boolean, jsonb) from public;
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY array['anon', 'authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN
      EXECUTE format('revoke all on function public.record_website_booking_price(uuid, uuid, uuid, text, integer, boolean, jsonb) from %I', r);
    END IF;
  END LOOP;
END $$;

create or replace function public.create_website_booking(
  p_hotel_id uuid,
  p_idempotency_key text,
  p_locale text,
  p_check_in date,
  p_check_out date,
  p_adults integer,
  p_child_ages jsonb,
  p_rooms jsonb,
  p_extras jsonb,
  p_guest jsonb,
  p_totals jsonb,
  p_payment_mode text,
  p_status text,
  p_reservation_defaults jsonb,
  p_quote jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_existing public.website_bookings%rowtype;
  v_booking_id uuid;
  v_reference text;
  v_token uuid;
  v_room jsonb;
  v_extra jsonb;
  v_reservation_id uuid;
  v_reservation_ids uuid[] := array[]::uuid[];
  v_nights integer;
  v_child_count integer;
  v_attempts integer := 0;
  v_payment_status text;
  v_notes text;
begin
  if p_check_out <= p_check_in then
    raise exception 'invalid_stay' using errcode = '23514';
  end if;
  if jsonb_typeof(p_rooms) <> 'array' or jsonb_array_length(p_rooms) < 1 then
    raise exception 'invalid_rooms' using errcode = '23514';
  end if;

  -- Idempotent replay: return the original booking untouched.
  if p_idempotency_key is not null and p_idempotency_key <> '' then
    select * into v_existing
    from public.website_bookings
    where hotel_id = p_hotel_id and idempotency_key = p_idempotency_key;
    if found then
      return jsonb_build_object(
        'booking_id', v_existing.id,
        'reference', v_existing.reference,
        'token', v_existing.public_token,
        'duplicate', true,
        'reservation_ids', coalesce(
          (select jsonb_agg(r.reservation_id) from public.website_booking_rooms r where r.booking_id = v_existing.id),
          '[]'::jsonb
        )
      );
    end if;
  end if;

  v_nights := (p_check_out - p_check_in);
  v_child_count := case when jsonb_typeof(p_child_ages) = 'array' then jsonb_array_length(p_child_ages) else 0 end;
  v_payment_status := case when coalesce(p_payment_mode, 'pay_at_hotel') = 'pay_at_hotel' then 'due_at_hotel' else 'pending' end;

  -- Guest-facing reference, unique within the hotel.
  loop
    v_attempts := v_attempts + 1;
    v_reference := upper(substr(md5(gen_random_uuid()::text), 1, 8));
    exit when not exists (
      select 1 from public.website_bookings where hotel_id = p_hotel_id and reference = v_reference
    );
    if v_attempts > 10 then
      raise exception 'reference_generation_failed' using errcode = 'P0001';
    end if;
  end loop;

  -- Concurrent double submit: the unique idempotency index decides the winner
  -- and the loser returns the winner's booking instead of failing the guest.
  begin
    insert into public.website_bookings (
      hotel_id, reference, idempotency_key, locale, status, check_in, check_out, nights, rooms,
      adults, child_ages, guest_first_name, guest_last_name, guest_email, guest_phone,
      guest_country, guest_address, special_requests, currency,
      rooms_total_cents, extras_total_cents, tax_cents, total_cents,
      payment_mode, payment_status, quote
    )
    values (
      p_hotel_id, v_reference, nullif(p_idempotency_key, ''), coalesce(p_locale, 'de'),
      case when coalesce(p_status, 'confirmed') = 'inquiry' then 'pending' else 'confirmed' end,
      p_check_in, p_check_out, v_nights, jsonb_array_length(p_rooms),
      p_adults, coalesce(p_child_ages, '[]'::jsonb),
      p_guest->>'first_name', p_guest->>'last_name', p_guest->>'email', p_guest->>'phone',
      p_guest->>'country', p_guest->>'address', p_guest->>'special_requests',
      coalesce(p_totals->>'currency', 'EUR'),
      coalesce((p_totals->>'rooms_total_cents')::integer, 0),
      coalesce((p_totals->>'extras_total_cents')::integer, 0),
      coalesce((p_totals->>'tax_cents')::integer, 0),
      coalesce((p_totals->>'total_cents')::integer, 0),
      coalesce(p_payment_mode, 'pay_at_hotel'), v_payment_status,
      coalesce(p_quote, '{}'::jsonb)
    )
    returning id, public_token into v_booking_id, v_token;
  exception when unique_violation then
    select * into v_existing
    from public.website_bookings
    where hotel_id = p_hotel_id
      and idempotency_key = nullif(p_idempotency_key, '');
    if not found then
      raise;
    end if;
    return jsonb_build_object(
      'booking_id', v_existing.id,
      'reference', v_existing.reference,
      'token', v_existing.public_token,
      'duplicate', true,
      'reservation_ids', coalesce(
        (select jsonb_agg(r.reservation_id) from public.website_booking_rooms r where r.booking_id = v_existing.id),
        '[]'::jsonb
      )
    );
  end;

  -- One REAL PMS reservation per requested room, created by the existing
  -- atomic booking function (availability recheck + advisory lock included).
  for v_room in select * from jsonb_array_elements(p_rooms) loop
    v_notes := concat_ws(
      E'\n',
      format('Web %s · %s · %s', v_reference, coalesce(v_room->>'room_label', ''), coalesce(v_room->>'rate_label', '')),
      nullif(p_guest->>'special_requests', ''),
      case when coalesce(p_extras, '[]'::jsonb) <> '[]'::jsonb
        then 'Extras: ' || (
          select string_agg(format('%s x%s (%s %s)', e->>'label', coalesce(e->>'quantity', '1'),
            to_char(coalesce((e->>'total_cents')::integer, 0) / 100.0, 'FM999999990.00'), coalesce(p_totals->>'currency', 'EUR')), ', ')
          from jsonb_array_elements(p_extras) e
        )
        else null end
    );

    v_reservation_id := public.create_public_booking(
      p_hotel_id,
      (v_room->>'room_type_id')::uuid,
      (v_room->>'rate_plan_id')::uuid,
      nullif(p_reservation_defaults->>'agency_id', '')::uuid,
      p_check_in,
      p_check_out,
      coalesce((v_room->>'adults')::integer, p_adults),
      coalesce(jsonb_array_length(coalesce(v_room->'child_ages', '[]'::jsonb)), 0),
      coalesce(p_status, 'confirmed'),
      nullif(v_room->>'board_type_id', '')::uuid,
      nullif(v_room->>'rate_type_id', '')::uuid,
      nullif(p_reservation_defaults->>'market_id', '')::uuid,
      nullif(p_reservation_defaults->>'segment_id', '')::uuid,
      nullif(p_reservation_defaults->>'source_id', '')::uuid,
      v_notes,
      p_guest->>'first_name',
      p_guest->>'last_name',
      p_guest->>'email',
      p_guest->>'phone',
      nullif(p_guest->>'birth_date', '')::date
    );

    v_reservation_ids := v_reservation_ids || v_reservation_id;

    insert into public.website_booking_rooms (
      hotel_id, booking_id, reservation_id, room_type_id, rate_plan_id, room_label, rate_label,
      adults, child_ages, total_cents, tax_cents
    ) values (
      p_hotel_id, v_booking_id, v_reservation_id,
      (v_room->>'room_type_id')::uuid, (v_room->>'rate_plan_id')::uuid,
      v_room->>'room_label', v_room->>'rate_label',
      coalesce((v_room->>'adults')::integer, p_adults),
      coalesce(v_room->'child_ages', '[]'::jsonb),
      coalesce((v_room->>'total_cents')::integer, 0),
      coalesce((v_room->>'tax_cents')::integer, 0)
    );

    perform public.record_website_booking_price(
      p_hotel_id, v_reservation_id, (v_room->>'rate_plan_id')::uuid,
      coalesce(p_totals->>'currency', 'EUR'), coalesce((v_room->>'total_cents')::integer, 0),
      coalesce(p_status, 'confirmed') = 'confirmed', v_room->'nights'
    );
  end loop;

  if jsonb_typeof(coalesce(p_extras, '[]'::jsonb)) = 'array' then
    for v_extra in select * from jsonb_array_elements(p_extras) loop
      insert into public.website_booking_extras (
        hotel_id, booking_id, extra_id, code, label, pricing_mode, quantity, unit_price_cents, total_cents
      ) values (
        p_hotel_id, v_booking_id, nullif(v_extra->>'extra_id', '')::uuid,
        v_extra->>'code', v_extra->>'label', coalesce(v_extra->>'pricing_mode', 'per_stay'),
        coalesce((v_extra->>'quantity')::integer, 1),
        coalesce((v_extra->>'unit_price_cents')::integer, 0),
        coalesce((v_extra->>'total_cents')::integer, 0)
      );
    end loop;
  end if;

  return jsonb_build_object(
    'booking_id', v_booking_id,
    'reference', v_reference,
    'token', v_token,
    'duplicate', false,
    'reservation_ids', to_jsonb(v_reservation_ids)
  );
end;
$$;

