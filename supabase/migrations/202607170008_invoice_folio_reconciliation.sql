-- Invoice / folio reconciliation: tenant links, auditable balance overrides and
-- strict document idempotency.  This is deliberately additive to 170005-170007.
begin;

-- Do not "fix" financial history during a deploy.  Surface every bad folio link
-- before installing the composite keys which make the invariant permanent.
do $$
declare v_bad text;
begin
  select string_agg(kind || ':' || id::text, ', ' order by kind, id::text) into v_bad from (
    select 'invoice'::text kind, f.id from public.folio_entries f left join public.invoices i on i.id=f.invoice_id and i.hotel_id=f.hotel_id where f.invoice_id is not null and i.id is null
    union all select 'payment', f.id from public.folio_entries f left join public.payments p on p.id=f.payment_id and p.hotel_id=f.hotel_id where f.payment_id is not null and p.id is null
    union all select 'reservation', f.id from public.folio_entries f left join public.reservations r on r.id=f.reservation_id and r.hotel_id=f.hotel_id where f.reservation_id is not null and r.id is null
  ) bad;
  if v_bad is not null then
    raise exception 'invoice_folio_integrity_repair_required: %', v_bad using errcode='PT450';
  end if;
end $$;

create unique index if not exists invoices_hotel_id_id_unique on public.invoices(hotel_id,id);
create unique index if not exists payments_hotel_id_id_unique on public.payments(hotel_id,id);
create unique index if not exists reservations_hotel_id_id_unique on public.reservations(hotel_id,id);
create index if not exists folio_entries_hotel_reservation_fk_idx on public.folio_entries(hotel_id,reservation_id);

-- Composite tenant FKs default to restrictive (NO ACTION) delete behaviour.  A
-- composite ON DELETE SET NULL would try to null BOTH hotel_id (NOT NULL) and the
-- linked id, so it can never fire.  The single-column FKs from 202606200010
-- (invoice_id/payment_id ... on delete set null) stay responsible for nulling
-- only the linked id when a parent is deleted; the composite key then re-validates
-- the now-null pair (a null composite is not checked) at statement end.
do $$ begin
  if not exists(select 1 from pg_constraint where conname='folio_entries_hotel_invoice_fkey') then
    alter table public.folio_entries add constraint folio_entries_hotel_invoice_fkey foreign key(hotel_id,invoice_id) references public.invoices(hotel_id,id);
  end if;
  if not exists(select 1 from pg_constraint where conname='folio_entries_hotel_payment_fkey') then
    alter table public.folio_entries add constraint folio_entries_hotel_payment_fkey foreign key(hotel_id,payment_id) references public.payments(hotel_id,id);
  end if;
  if not exists(select 1 from pg_constraint where conname='folio_entries_hotel_reservation_fkey') then
    alter table public.folio_entries add constraint folio_entries_hotel_reservation_fkey foreign key(hotel_id,reservation_id) references public.reservations(hotel_id,id);
  end if;
end $$;

create table if not exists public.checkout_balance_overrides (
  id uuid primary key default gen_random_uuid(), hotel_id uuid not null,
  reservation_id uuid not null, open_balance_cents integer not null check(open_balance_cents > 0),
  currency text not null check(nullif(btrim(currency),'') is not null),
  reason text not null check(reason=btrim(reason) and reason<>''),
  authorized_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
  constraint checkout_balance_overrides_hotel_reservation_fkey foreign key(hotel_id,reservation_id) references public.reservations(hotel_id,id)
);
create index if not exists checkout_balance_overrides_hotel_reservation_idx on public.checkout_balance_overrides(hotel_id,reservation_id,created_at);
alter table public.checkout_balance_overrides enable row level security;
drop policy if exists "members can select checkout balance overrides" on public.checkout_balance_overrides;
create policy "members can select checkout balance overrides" on public.checkout_balance_overrides for select to authenticated using(public.is_hotel_member(hotel_id));
create or replace function public.enforce_checkout_balance_overrides_append_only()
returns trigger language plpgsql set search_path=public,pg_temp as $$ begin
  raise exception 'checkout balance overrides are append-only' using errcode='23514';
end $$;
drop trigger if exists enforce_checkout_balance_overrides_append_only on public.checkout_balance_overrides;
create trigger enforce_checkout_balance_overrides_append_only before update or delete on public.checkout_balance_overrides for each row execute function public.enforce_checkout_balance_overrides_append_only();

-- Read-controlled operational diagnostic.  It intentionally only reports old
-- frozen rows; it never writes/backfills them.
create or replace function public.invoice_snapshot_diagnostics(p_hotel_id uuid)
returns table(invoice_id uuid, status text, missing_fields text[]) language plpgsql stable security definer set search_path=public,pg_temp as $$
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'invoice_forbidden' using errcode='PT401'; end if;
  return query select i.id,i.status,array_remove(array[
    case when nullif(btrim(coalesce(i.seller_name,i.seller_legal_name,'')),'') is null then 'seller_name' end,
    case when nullif(btrim(i.seller_address),'') is null then 'seller_address' end,
    case when nullif(btrim(i.seller_country),'') is null then 'seller_country' end,
    case when nullif(btrim(i.bill_to_name),'') is null then 'bill_to_name' end],null)
  from public.invoices i where i.hotel_id=p_hotel_id and i.status in('issued','cancelled')
    and (nullif(btrim(coalesce(i.seller_name,i.seller_legal_name,'')),'') is null or nullif(btrim(i.seller_address),'') is null or nullif(btrim(i.seller_country),'') is null or nullif(btrim(i.bill_to_name),'') is null);
end $$;

drop function if exists public.checkout_reservation(uuid,uuid,boolean);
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
  end if;
  v_result:=public.transition_pms_reservation(p_hotel_id,p_reservation_id,'checked_out',null,null);
  return v_result || jsonb_build_object('open_cents',v_open);
end $$;

drop function if exists public.issue_invoice(uuid,text);
create or replace function public.issue_invoice(p_invoice_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare v public.invoices%rowtype; h public.hotels%rowtype; x public.invoices%rowtype; k text:=nullif(btrim(coalesce(p_idempotency_key,'')), ''); fp text; n text; net integer; tax integer; gross integer; v_guest_name text; v_check_in date; v_check_out date; v_room_number text; v_conflict_constraint text;
begin
  if k is null then raise exception 'invoice_idempotency_key_required' using errcode='PT400'; end if;
  select * into v from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'invoice_not_found' using errcode='PT404'; end if;
  if not public.is_hotel_member(v.hotel_id) then raise exception 'invoice_forbidden' using errcode='PT401'; end if;
  if v.type<>'invoice' then raise exception 'invalid_invoice_state' using errcode='PT409', detail='not_an_invoice'; end if;
  select md5(coalesce(v.reservation_id::text,'')||'|'||coalesce(v.bill_to_name,'')||'|'||coalesce(v.bill_to_address,'')||'|'||coalesce(v.bill_to_tax_id,'')||'|'||v.currency||'|'||coalesce(string_agg(it.kind||':'||it.quantity||':'||it.unit_price_gross_cents||':'||it.tax_rate_percent||':'||it.description,'|' order by it.sort_order,it.id),'')) into fp from public.invoice_items it where it.invoice_id=v.id;
  select * into x from public.invoices where hotel_id=v.hotel_id and issue_idempotency_key=k;
  if found and x.id<>v.id then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
  if v.status<>'draft' then
    if v.issue_idempotency_key=k and v.issue_request_fingerprint=fp then return jsonb_build_object('invoice_id',v.id,'invoice_number',v.invoice_number,'status',v.status,'created',false,'idempotent_replay',true); end if;
    if v.issue_idempotency_key=k then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
    raise exception 'invoice_already_issued' using errcode='PT409';
  end if;
  select * into h from public.hotels where id=v.hotel_id;
  if nullif(btrim(coalesce(h.name,h.legal_name,'')),'') is null or nullif(btrim(coalesce(h.legal_address,h.address_street)),'') is null or nullif(btrim(h.country),'') is null or nullif(btrim(v.bill_to_name),'') is null then raise exception 'invoice_snapshot_incomplete' using errcode='PT422'; end if;
  if v.reservation_id is not null then select rr.check_in,rr.check_out,rm.number,btrim(coalesce(g.company_name,btrim(coalesce(g.first_name,'')||' '||coalesce(g.last_name,'')))) into v_check_in,v_check_out,v_room_number,v_guest_name from public.reservations rr left join public.rooms rm on rm.id=rr.room_id left join public.guests g on g.id=rr.primary_guest_id where rr.id=v.reservation_id and rr.hotel_id=v.hotel_id; end if;
  select s.subtotal_net_cents,s.tax_total_cents,s.total_gross_cents into net,tax,gross from public.invoice_amount_snapshot(v.id) s;
  n:=public.next_invoice_number(v.hotel_id,extract(year from now())::integer);
  begin
    update public.invoices set invoice_number=n,status='issued',issued_at=now(),issued_by=auth.uid(),subtotal_net_cents=net,tax_total_cents=tax,total_gross_cents=gross,issue_idempotency_key=k,issue_request_fingerprint=fp,seller_name=h.name,seller_legal_name=h.legal_name,seller_address=coalesce(h.legal_address,h.address_street),seller_postal_code=h.address_zip,seller_city=h.address_city,seller_country=h.country,seller_vat_id=h.tax_id,seller_iban=h.iban,seller_bic=h.bic,seller_email=h.contact_email,seller_phone=h.contact_phone,seller_footer=h.invoice_footer,stay_guest_name=nullif(v_guest_name,''),stay_check_in=v_check_in,stay_check_out=v_check_out,stay_room_number=v_room_number,stay_reservation_ref=case when v.reservation_id is null then null else left(v.reservation_id::text,8) end where id=v.id;
  exception when unique_violation then
    get stacked diagnostics v_conflict_constraint = constraint_name;
    -- only the hotel-scoped idempotency key collapses to a controlled conflict; a
    -- duplicate invoice number (or any other unique) is a real defect, re-raise it.
    if v_conflict_constraint='invoices_hotel_issue_key_unique' then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
    raise;
  end;
  return jsonb_build_object('invoice_id',v.id,'invoice_number',n,'status','issued','created',true,'idempotent_replay',false);
end $$;

drop function if exists public.create_credit_note(uuid,text);
create or replace function public.create_credit_note(p_invoice_id uuid,p_idempotency_key text)
returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare o public.invoices%rowtype; e public.invoices%rowtype; k text:=nullif(btrim(coalesce(p_idempotency_key,'')), ''); v_note_id uuid; n text; net integer; tax integer; gross integer; v_conflict_constraint text;
begin
  if k is null then raise exception 'credit_idempotency_key_required' using errcode='PT400'; end if;
  select * into o from public.invoices where id=p_invoice_id for update;
  if not found then raise exception 'invoice_not_found' using errcode='PT404'; end if;
  if not public.is_hotel_member(o.hotel_id) then raise exception 'invoice_forbidden' using errcode='PT401'; end if;
  select * into e from public.invoices where hotel_id=o.hotel_id and issue_idempotency_key=k;
  if found and (e.type<>'credit_note' or e.cancels_invoice_id<>o.id) then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
  if found then return jsonb_build_object('credit_note_id',e.id,'invoice_number',e.invoice_number,'original_invoice_id',o.id,'created',false,'idempotent_replay',true); end if;
  select * into e from public.invoices where hotel_id=o.hotel_id and type='credit_note' and cancels_invoice_id=o.id;
  if found then raise exception 'invoice_already_credited' using errcode='PT409'; end if;
  if o.type<>'invoice' or o.status<>'issued' then raise exception 'invalid_invoice_state' using errcode='PT409'; end if;
  -- A credit note copies the ORIGINAL's frozen snapshot; never live hotel data and
  -- never a backfill.  An old invoice issued before the snapshot columns existed
  -- cannot be credited legibly, so reject it BEFORE consuming a number.
  if nullif(btrim(coalesce(o.seller_name,o.seller_legal_name,'')),'') is null or nullif(btrim(o.seller_address),'') is null or nullif(btrim(o.seller_country),'') is null or nullif(btrim(o.bill_to_name),'') is null then raise exception 'legacy_invoice_snapshot_missing' using errcode='PT422'; end if;
  n:=public.next_invoice_number(o.hotel_id,extract(year from now())::integer);
  begin insert into public.invoices(hotel_id,reservation_id,type,cancels_invoice_id,status,invoice_number,issued_at,issued_by,bill_to_name,bill_to_address,bill_to_tax_id,currency,notes,issue_idempotency_key,issue_request_fingerprint,seller_name,seller_legal_name,seller_address,seller_postal_code,seller_city,seller_country,seller_vat_id,seller_iban,seller_bic,seller_email,seller_phone,seller_footer,stay_guest_name,stay_check_in,stay_check_out,stay_room_number,stay_reservation_ref) values(o.hotel_id,o.reservation_id,'credit_note',o.id,'issued',n,now(),auth.uid(),o.bill_to_name,o.bill_to_address,o.bill_to_tax_id,o.currency,o.notes,k,'credit:'||o.id::text,o.seller_name,o.seller_legal_name,o.seller_address,o.seller_postal_code,o.seller_city,o.seller_country,o.seller_vat_id,o.seller_iban,o.seller_bic,o.seller_email,o.seller_phone,o.seller_footer,o.stay_guest_name,o.stay_check_in,o.stay_check_out,o.stay_room_number,o.stay_reservation_ref) returning id into v_note_id;
  exception when unique_violation then
    get stacked diagnostics v_conflict_constraint = constraint_name;
    -- one-credit-note-per-original raced us: replay if it was our key, else already-credited.
    if v_conflict_constraint='invoices_one_credit_note_per_original' then
      select * into e from public.invoices where hotel_id=o.hotel_id and type='credit_note' and cancels_invoice_id=o.id;
      if found and e.issue_idempotency_key=k then return jsonb_build_object('credit_note_id',e.id,'invoice_number',e.invoice_number,'original_invoice_id',o.id,'created',false,'idempotent_replay',true); end if;
      raise exception 'invoice_already_credited' using errcode='PT409';
    end if;
    -- the idempotency key is already bound to a different document.
    if v_conflict_constraint='invoices_hotel_issue_key_unique' then raise exception 'invoice_idempotency_conflict' using errcode='PT431'; end if;
    -- anything else (e.g. a duplicate invoice number) is a real defect, re-raise it.
    raise;
  end;
  insert into public.invoice_items(invoice_id,hotel_id,description,kind,quantity,unit_price_gross_cents,tax_rate_percent,line_gross_cents,sort_order) select v_note_id,hotel_id,description,kind,quantity,-unit_price_gross_cents,tax_rate_percent,-line_gross_cents,sort_order from public.invoice_items where invoice_id=o.id;
  select s.subtotal_net_cents,s.tax_total_cents,s.total_gross_cents into net,tax,gross from public.invoice_amount_snapshot(v_note_id) s;
  perform set_config('app.bypass_invoice_immutability','on',true); update public.invoices set subtotal_net_cents=net,tax_total_cents=tax,total_gross_cents=gross where public.invoices.id=v_note_id; update public.invoices set status='cancelled' where id=o.id; perform set_config('app.bypass_invoice_immutability','off',true);
  return jsonb_build_object('credit_note_id',v_note_id,'invoice_number',n,'original_invoice_id',o.id,'created',true,'idempotent_replay',false);
end $$;

revoke all on table public.checkout_balance_overrides from public,anon;
revoke insert,update,delete on table public.checkout_balance_overrides from authenticated;
grant select on table public.checkout_balance_overrides to authenticated;
revoke all on function public.enforce_checkout_balance_overrides_append_only() from public,anon,authenticated;
revoke all on function public.invoice_snapshot_diagnostics(uuid) from public,anon;
revoke all on function public.issue_invoice(uuid,text) from public,anon;
revoke all on function public.create_credit_note(uuid,text) from public,anon;
revoke all on function public.checkout_reservation(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.invoice_snapshot_diagnostics(uuid),public.issue_invoice(uuid,text),public.create_credit_note(uuid,text),public.checkout_reservation(uuid,uuid,boolean,text) to authenticated;
commit;
