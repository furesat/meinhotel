-- Reservation nightly pricing completion phase 1: status separation, exact coverage and atomic full-stay posting.
begin;

do $$ begin
  if to_regclass('public.reservation_pricing') is null then raise exception 'migration_prerequisite_missing: reservation_pricing — apply 202607230001 first'; end if;
  if to_regclass('public.reservation_night_prices') is null then raise exception 'migration_prerequisite_missing: reservation_night_prices — apply 202607230001 first'; end if;
end $$;

alter table public.reservation_pricing add column if not exists agreement_status text;
alter table public.reservation_pricing add column if not exists posting_status text;

update public.reservation_pricing
set agreement_status = case pricing_status when 'draft' then 'draft' else 'confirmed' end,
    posting_status = case pricing_status when 'partially_posted' then 'partially_posted' when 'fully_posted' then 'fully_posted' else 'unposted' end
where agreement_status is null or posting_status is null;

alter table public.reservation_pricing alter column agreement_status set default 'draft';
alter table public.reservation_pricing alter column posting_status set default 'unposted';
alter table public.reservation_pricing alter column agreement_status set not null;
alter table public.reservation_pricing alter column posting_status set not null;
alter table public.reservation_pricing drop constraint if exists reservation_pricing_agreement_status_check;
alter table public.reservation_pricing add constraint reservation_pricing_agreement_status_check check (agreement_status in ('draft','confirmed'));
alter table public.reservation_pricing drop constraint if exists reservation_pricing_posting_status_check;
alter table public.reservation_pricing add constraint reservation_pricing_posting_status_check check (posting_status in ('unposted','partially_posted','fully_posted'));
create index if not exists reservation_pricing_hotel_agreement_status_idx on public.reservation_pricing(hotel_id,agreement_status);
create index if not exists reservation_pricing_hotel_posting_status_idx on public.reservation_pricing(hotel_id,posting_status);

create or replace function public.recalculate_reservation_pricing_totals(p_pricing_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  update public.reservation_pricing p set
    subtotal_cents=coalesce(x.subtotal,0), discount_cents=coalesce(x.discount,0), tax_cents=coalesce(x.tax,0), total_cents=coalesce(x.total,0),
    posting_status=case when coalesce(x.total_nights,0)>0 and x.posted_nights=x.total_nights then 'fully_posted' when coalesce(x.posted_nights,0)>0 then 'partially_posted' else 'unposted' end,
    pricing_status=case when p.agreement_status='draft' then 'draft' when coalesce(x.total_nights,0)>0 and x.posted_nights=x.total_nights then 'fully_posted' when coalesce(x.posted_nights,0)>0 then 'partially_posted' else 'confirmed' end
  from (select reservation_pricing_id, sum(coalesce(manual_base_cents,original_base_cents)) subtotal, sum(discount_cents) discount, sum(tax_cents) tax, sum(final_cents) total, count(*) total_nights, count(*) filter(where posting_status in('posted','adjusted')) posted_nights from public.reservation_night_prices where reservation_pricing_id=p_pricing_id group by reservation_pricing_id) x
  where p.id=p_pricing_id and p.id=x.reservation_pricing_id;
end $$;
revoke all on function public.recalculate_reservation_pricing_totals(uuid) from public, anon, authenticated, service_role;

create or replace function public.save_reservation_pricing_snapshot(p_hotel_id uuid,p_reservation_id uuid,p_price_mode text,p_rate_plan_id uuid,p_currency text,p_pricing_status text,p_nights jsonb,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v_res public.reservations%rowtype; v_pricing_id uuid; v_reason text:=nullif(btrim(coalesce(p_reason,'')), ''); v_old jsonb; v_has_discount boolean; v_has_manual boolean; n jsonb; v_expected integer; v_status text:=coalesce(p_pricing_status,'draft'); v_keys text[] := array['stay_date','source','original_base_cents','manual_base_cents','discount_cents','tax_cents','final_cents'];
begin
  if auth.uid() is null then raise exception 'pricing_auth_required' using errcode='PT401'; end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then raise exception 'pricing_forbidden' using errcode='42501'; end if;
  select * into v_res from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  if v_res.folio_locked then raise exception 'folio_locked' using errcode='PT423'; end if;
  if p_rate_plan_id is not null and not exists(select 1 from public.rate_plans where id=p_rate_plan_id and hotel_id=p_hotel_id) then raise exception 'pricing_rate_plan_invalid' using errcode='PT403'; end if;
  if p_price_mode not in ('automatic','manual_nightly','manual_total') then raise exception 'pricing_mode_invalid' using errcode='PT422'; end if;
  if v_status not in ('draft','confirmed') then raise exception 'pricing_status_invalid' using errcode='PT422'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' then raise exception 'pricing_currency_invalid' using errcode='PT422'; end if;
  v_expected := greatest(0, v_res.check_out - v_res.check_in);
  if jsonb_typeof(p_nights) <> 'array' or jsonb_array_length(p_nights) <> v_expected or v_expected = 0 then raise exception 'pricing_exact_nightly_coverage_required' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(p_nights) x left join lateral jsonb_object_keys(x) k on true where not (k = any(v_keys))) then raise exception 'pricing_night_unexpected_field' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(p_nights) x where (x->>'stay_date')::date < v_res.check_in or (x->>'stay_date')::date >= v_res.check_out) then raise exception 'pricing_stay_date_outside_reservation' using errcode='PT422'; end if;
  if (select count(distinct (x->>'stay_date')::date) from jsonb_array_elements(p_nights) x) <> v_expected then raise exception 'pricing_duplicate_or_missing_night' using errcode='PT422'; end if;
  if exists(select 1 from generate_series(v_res.check_in, v_res.check_out - 1, interval '1 day') d where not exists(select 1 from jsonb_array_elements(p_nights) x where (x->>'stay_date')::date = d::date)) then raise exception 'pricing_missing_night' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(p_nights) x where coalesce(x->>'source','') not in ('rate_engine','manual_nightly','manual_total','manual_night_override')) then raise exception 'pricing_source_invalid' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(p_nights) x where (x->>'original_base_cents') !~ '^\d+$' or coalesce(x->>'discount_cents','0') !~ '^\d+$' or coalesce(x->>'tax_cents','0') !~ '^\d+$' or coalesce(x->>'final_cents','') !~ '^\d+$' or (x ? 'manual_base_cents' and x->>'manual_base_cents' is not null and (x->>'manual_base_cents') !~ '^\d+$')) then raise exception 'pricing_cents_invalid' using errcode='PT422'; end if;
  if exists(select 1 from jsonb_array_elements(p_nights) x where (x->>'final_cents')::integer <> greatest(0, coalesce((x->>'manual_base_cents')::integer,(x->>'original_base_cents')::integer) + coalesce((x->>'tax_cents')::integer,0) - coalesce((x->>'discount_cents')::integer,0))) then raise exception 'pricing_math_invalid' using errcode='PT422'; end if;
  select exists(select 1 from jsonb_array_elements(p_nights) x where coalesce((x->>'discount_cents')::integer,0)>0), exists(select 1 from jsonb_array_elements(p_nights) x where x ? 'manual_base_cents' and x->>'manual_base_cents' is not null) into v_has_discount, v_has_manual;
  if v_has_manual and not public.has_hotel_role(p_hotel_id, array['owner','manager']) then raise exception 'pricing_override_forbidden' using errcode='42501'; end if;
  if v_has_discount and not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then raise exception 'pricing_discount_forbidden' using errcode='42501'; end if;
  select to_jsonb(p.*) into v_old from public.reservation_pricing p where p.hotel_id=p_hotel_id and p.reservation_id=p_reservation_id;
  insert into public.reservation_pricing(hotel_id,reservation_id,price_mode,rate_plan_id,currency,pricing_status,agreement_status,posting_status,locked_at,created_by,updated_by)
  values(p_hotel_id,p_reservation_id,p_price_mode,p_rate_plan_id,p_currency,v_status,v_status,'unposted',case when v_status='confirmed' then now() else null end,auth.uid(),auth.uid())
  on conflict(hotel_id,reservation_id) do update set price_mode=excluded.price_mode, rate_plan_id=excluded.rate_plan_id, currency=excluded.currency, pricing_status=excluded.pricing_status, agreement_status=excluded.agreement_status, locked_at=excluded.locked_at, updated_by=auth.uid()
  returning id into v_pricing_id;
  delete from public.reservation_night_prices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and reservation_pricing_id=v_pricing_id and posting_status='unposted';
  for n in select * from jsonb_array_elements(p_nights) loop
    insert into public.reservation_night_prices(hotel_id,reservation_id,reservation_pricing_id,stay_date,currency,source,original_base_cents,manual_base_cents,discount_cents,tax_cents,final_cents,posting_status)
    values(p_hotel_id,p_reservation_id,v_pricing_id,(n->>'stay_date')::date,p_currency,n->>'source',(n->>'original_base_cents')::integer,case when n ? 'manual_base_cents' and n->>'manual_base_cents' is not null then (n->>'manual_base_cents')::integer else null end,coalesce((n->>'discount_cents')::integer,0),coalesce((n->>'tax_cents')::integer,0),(n->>'final_cents')::integer,'unposted')
    on conflict(hotel_id,reservation_id,stay_date) do update set source=excluded.source, original_base_cents=excluded.original_base_cents, manual_base_cents=excluded.manual_base_cents, discount_cents=excluded.discount_cents, tax_cents=excluded.tax_cents, final_cents=excluded.final_cents where public.reservation_night_prices.posting_status='unposted';
  end loop;
  perform public.recalculate_reservation_pricing_totals(v_pricing_id);
  insert into public.reservation_pricing_audit(hotel_id,reservation_id,reservation_pricing_id,action,reason,old_values,new_values,changed_nights,posted_affected,created_by)
  values(p_hotel_id,p_reservation_id,v_pricing_id,case when v_status='confirmed' then 'confirm_pricing' else 'save_pricing' end,v_reason,v_old,(select to_jsonb(p.*) from public.reservation_pricing p where p.id=v_pricing_id),p_nights,false,auth.uid());
  return jsonb_build_object('reservation_pricing_id',v_pricing_id,'created',v_old is null);
end $$;
revoke all on function public.save_reservation_pricing_snapshot(uuid,uuid,text,uuid,text,text,jsonb,text) from public, anon, service_role;
grant execute on function public.save_reservation_pricing_snapshot(uuid,uuid,text,uuid,text,text,jsonb,text) to authenticated;

create or replace function public.post_full_reservation_stay(p_hotel_id uuid,p_reservation_id uuid,p_reason text default null)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare n record; v jsonb; v_nights uuid[] := '{}'; v_entries uuid[] := '{}'; v_zero date[] := '{}'; v_amount integer := 0; v_replay boolean := true;
begin
  if auth.uid() is null then raise exception 'pricing_auth_required' using errcode='PT401'; end if;
  if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office']) then raise exception 'pricing_post_forbidden' using errcode='42501'; end if;
  perform 1 from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id for update;
  if not found then raise exception 'pricing_not_found' using errcode='PT404'; end if;
  perform public.pms_folio_txn_guard(p_hotel_id, p_reservation_id, false);
  for n in select id, stay_date from public.reservation_night_prices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and posting_status='unposted' order by stay_date for update loop
    v := public.post_reservation_accommodation_night(p_hotel_id,n.id,p_reason);
    v_nights := array_append(v_nights,n.id);
    if (v->>'folio_entry_id') is not null then v_entries := array_append(v_entries,(v->>'folio_entry_id')::uuid); end if;
    if coalesce((v->>'zero_amount')::boolean,false) then v_zero := array_append(v_zero,n.stay_date); end if;
    if not coalesce((v->>'idempotent_replay')::boolean,false) then v_replay := false; end if;
  end loop;
  select coalesce(sum(final_cents),0) into v_amount from public.reservation_night_prices where id=any(v_nights);
  return jsonb_build_object('night_ids',v_nights,'folio_entry_ids',v_entries,'zero_price_nights',v_zero,'posted_amount_cents',v_amount,'idempotent_replay',v_replay,'skipped_nights','[]'::jsonb);
end $$;
revoke all on function public.post_full_reservation_stay(uuid,uuid,text) from public, anon, service_role;
grant execute on function public.post_full_reservation_stay(uuid,uuid,text) to authenticated;
commit;
