-- Read-only reception models. Session/RLS authority is retained. No financial
-- posting, invoice reconciliation or reservation state rule changes.
begin;
create or replace function public.reception_search_text(value text)
returns text language sql immutable parallel safe set search_path=public,pg_temp
as $$ select lower(translate(coalesce(value,''), 'İIıŞşĞğÜüÖöÇçÄäÉé', 'iiiSsGgUuOoCcAaEe')); $$;

create or replace function public.search_reception_stays(p_hotel_id uuid, p_query text, p_offset integer default 0)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb;
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'permission_denied' using errcode='42501'; end if;
  if length(btrim(coalesce(p_query,''))) < 1 or length(p_query)>120 or p_offset<0 or p_offset>1000000 then raise exception 'invalid_search' using errcode='22023'; end if;
  with candidates as (
    select r.id, r.room_id, r.primary_guest_id, r.check_in, r.check_out, r.status, r.adults, r.children, r.notes, r.folio_locked,
      jsonb_build_object('id',rm.id,'number',rm.number) as rooms,
      jsonb_build_object('id',g.id,'first_name',g.first_name,'last_name',g.last_name,'phone',g.phone,'email',g.email) as guests,
      case r.status when 'checked_in' then 0 when 'confirmed' then 1 else 2 end as priority,
      case when public.reception_search_text(rm.number)=public.reception_search_text(btrim(p_query)) then 0 else 1 end as room_match
    from public.reservations r
    left join public.rooms rm on rm.id=r.room_id and rm.hotel_id=p_hotel_id
    left join public.guests g on g.id=r.primary_guest_id and g.hotel_id=p_hotel_id
    where r.hotel_id=p_hotel_id and not exists (
      select 1 from regexp_split_to_table(public.reception_search_text(btrim(p_query)), '\s+') token
      where position(token in public.reception_search_text(concat_ws(' ',r.id::text,rm.number,g.first_name,g.last_name,g.phone,g.email,
        (select string_agg(concat_ws(' ',og.first_name,og.last_name,og.phone,og.email),' ')
         from public.reservation_guests rg join public.guests og on og.id=rg.guest_id and og.hotel_id=p_hotel_id where rg.reservation_id=r.id))))=0
    )
    order by room_match, priority, r.check_in desc, r.id
    limit 51 offset p_offset
  ), numbered as (select *,row_number() over(order by room_match,priority,check_in desc,id) n from candidates)
  select jsonb_build_object('rows',coalesce(jsonb_agg(to_jsonb(numbered)-'priority'-'room_match'-'n' order by n) filter(where n<=50),'[]'::jsonb),
    'hasMore',count(*)>50) into result from numbered;
  return result;
end; $$;

create or replace function public.read_reception_account(p_hotel_id uuid,p_reservation_id uuid)
returns jsonb language plpgsql stable security invoker set search_path=public,pg_temp as $$
declare result jsonb; accommodation_invoiced boolean;
begin
  perform public.require_hotel_role(p_hotel_id,array['owner','manager','front_office','accounting']);
  if not exists(select 1 from public.reservations where id=p_reservation_id and hotel_id=p_hotel_id) then raise exception 'reservation_not_found' using errcode='P0002'; end if;
  select exists(select 1 from public.invoices where hotel_id=p_hotel_id and reservation_id=p_reservation_id and type='invoice' and status='issued') into accommodation_invoiced;
  with entries as (
    select e.*, (e.invoice_id is null and e.payment_id is null and e.amount_cents<>0 and not(accommodation_invoiced and coalesce(e.source,'')='accommodation')) as unbilled
    from public.folio_entries e where e.hotel_id=p_hotel_id and e.reservation_id=p_reservation_id
  ), payments as (
    select p.* from public.payments p where p.hotel_id=p_hotel_id and (p.reservation_id=p_reservation_id or p.invoice_id in(select id from public.invoices where hotel_id=p_hotel_id and reservation_id=p_reservation_id))
  )
  select jsonb_build_object(
    'balance', public.calculate_reservation_balance(p_hotel_id,p_reservation_id),
    'unbilled_cents', coalesce((select sum(amount_cents) from entries where unbilled),0),
    'unbilled_count', (select count(*) from entries where unbilled),
    'entry_count',(select count(*) from entries),
    'entries',coalesce((select jsonb_agg(to_jsonb(e) order by e.posting_date desc,e.id desc) from (select id,description,amount_cents,invoice_id,payment_id,entry_type,posting_date,source from entries where unbilled order by posting_date desc,id desc limit 5)e),'[]'::jsonb),
    'invoices',coalesce((select jsonb_agg(jsonb_build_object('id',id,'invoice_number',invoice_number,'type',type,'status',status,'total_gross_cents',total_gross_cents,'currency',currency) order by created_at desc,id) from public.invoices where hotel_id=p_hotel_id and reservation_id=p_reservation_id),'[]'::jsonb),
    'fiscal_pending',coalesce((select bool_or(fiscal_status in('pending','failed')) from payments),false),
    'last_payment',(select jsonb_build_object('id',id,'type',type,'amount_cents',amount_cents,'method',method,'currency',currency,'paid_at',paid_at,'fiscal_status',fiscal_status) from payments order by paid_at desc,id desc limit 1)
  ) into result;
  return result;
end; $$;
revoke all on function public.search_reception_stays(uuid,text,integer) from public,anon,service_role;
revoke all on function public.read_reception_account(uuid,uuid) from public,anon,service_role;
grant execute on function public.search_reception_stays(uuid,text,integer) to authenticated;
grant execute on function public.read_reception_account(uuid,uuid) to authenticated;
commit;
