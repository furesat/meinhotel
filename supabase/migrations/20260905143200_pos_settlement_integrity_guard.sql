-- Compatibility and audit completion for 20260905143000_pos_security_integrity.sql.
--
-- The base hardening makes cash/card settlement atomic with the payments ledger,
-- but its room guard must remain compatible with the existing SECURITY DEFINER
-- settle_pos_check_room_charge() RPC, which marks the check settled before it
-- inserts the folio rows. Direct authenticated room-settlement PATCHes must still
-- be rejected. This correction also stores a durable void reason marker so every
-- void is explainable in the row + POS audit snapshot.
--
-- Forward-only and idempotent.
begin;

alter table public.pos_checks add column if not exists void_reason text;

create or replace function public.pos_guard_check_write()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare
  v_total bigint;
  v_currency text;
  v_fiscal_status text;
  v_provider text;
  v_fp text;
  v_key text;
begin
  if auth.uid() is null then raise exception 'pos_forbidden' using errcode='42501'; end if;
  if not public.has_hotel_role(coalesce(new.hotel_id,old.hotel_id),array['owner','manager','front_office','accounting','staff']) then
    raise exception 'pos_forbidden' using errcode='42501';
  end if;

  if tg_op='DELETE' then
    raise exception 'pos_check_delete_forbidden' using errcode='PT423';
  end if;

  if tg_op='INSERT' then
    if not exists(select 1 from public.pos_outlets o where o.id=new.outlet_id and o.hotel_id=new.hotel_id and coalesce(o.active,true)) then
      raise exception 'pos_outlet_invalid' using errcode='PT403';
    end if;
    if new.reservation_id is not null and not exists(select 1 from public.reservations r where r.id=new.reservation_id and r.hotel_id=new.hotel_id) then
      raise exception 'pos_reservation_invalid' using errcode='PT403';
    end if;
    new.status := 'open';
    new.settlement_method := null;
    new.settled_at := null;
    new.void_reason := null;
    new.created_by := auth.uid();
    new.table_label := nullif(btrim(coalesce(new.table_label,'')),'');
    return new;
  end if;

  if new.hotel_id <> old.hotel_id or new.outlet_id <> old.outlet_id or new.opened_at <> old.opened_at
     or new.created_at <> old.created_at or new.created_by is distinct from old.created_by then
    raise exception 'pos_check_immutable_field' using errcode='PT423';
  end if;
  if old.status <> 'open' then raise exception 'pos_check_not_open' using errcode='PT409'; end if;
  if new.reservation_id is not null and not exists(select 1 from public.reservations r where r.id=new.reservation_id and r.hotel_id=new.hotel_id) then
    raise exception 'pos_reservation_invalid' using errcode='PT403';
  end if;
  new.table_label := nullif(btrim(coalesce(new.table_label,'')),'');

  if new.status = old.status then
    if new.settlement_method is distinct from old.settlement_method or new.settled_at is distinct from old.settled_at
       or new.void_reason is distinct from old.void_reason then
      raise exception 'pos_settlement_state_invalid' using errcode='PT409';
    end if;
    return new;
  end if;

  if new.status not in ('settled','void') then raise exception 'pos_status_transition_invalid' using errcode='PT409'; end if;

  if new.status='void' then
    new.settlement_method := null;
    new.settled_at := null;
    new.void_reason := coalesce(nullif(btrim(new.void_reason),''),'operator_void_no_reason_supplied');
    return new;
  end if;

  new.void_reason := null;
  if new.settlement_method not in ('room','cash','card') then raise exception 'pos_settlement_method_invalid' using errcode='PT422'; end if;
  select coalesce(sum(line_gross_cents),0) into v_total from public.pos_check_items where hotel_id=new.hotel_id and check_id=new.id;
  if v_total <= 0 then raise exception 'pos_empty_check' using errcode='PT422'; end if;
  new.settled_at := coalesce(new.settled_at,now());

  if new.settlement_method='room' then
    if new.reservation_id is null then raise exception 'pos_reservation_required' using errcode='PT422'; end if;
    -- Browser/PostgREST users may not manufacture a room settlement. They must
    -- use settle_pos_check_room_charge(), which is SECURITY DEFINER and therefore
    -- executes this UPDATE under the function-owner role before inserting folio
    -- rows later in the same transaction. If folio rows already exist (idempotent
    -- replay), the update is also safe.
    if current_user in ('anon','authenticated') and not exists(
      select 1 from public.folio_entries f
      where f.hotel_id=new.hotel_id and f.reservation_id=new.reservation_id
        and f.source='pos' and f.external_ref=new.id::text
    ) then
      raise exception 'pos_room_settlement_requires_rpc' using errcode='42501';
    end if;
    return new;
  end if;

  -- Cash/card: the check state and payment ledger row are one database
  -- transaction. This deliberately protects legacy/direct server actions too:
  -- no caller can create a settled check without its immutable payment record.
  select currency,
         case when new.settlement_method='card' then 'not_required'
              when coalesce(settings->>'fiscalization_mode','none')='provider' then 'pending'
              else 'not_fiscalized' end,
         nullif(btrim(coalesce(settings->>'fiscal_provider_name','')),'')
    into v_currency,v_fiscal_status,v_provider
    from public.hotels where id=new.hotel_id;

  v_key := 'pos-settlement:' || new.id::text;
  v_fp := md5(jsonb_build_object('hotel',new.hotel_id,'pos_check',new.id,'method',new.settlement_method,'amount',v_total,'currency',v_currency)::text);

  insert into public.payments(
    hotel_id,reservation_id,pos_check_id,type,method,amount_cents,currency,reference,notes,
    idempotency_key,request_fingerprint,created_by,fiscal_status,fiscal_provider,fiscal_provider_request_key
  ) values(
    new.hotel_id,new.reservation_id,new.id,'charge',new.settlement_method,v_total,v_currency,
    'POS ' || new.id::text,'Atomic POS settlement',v_key,v_fp,auth.uid(),v_fiscal_status,v_provider,
    'payment:' || new.hotel_id::text || ':pos:' || new.id::text
  )
  on conflict(hotel_id,idempotency_key) do nothing;

  if not exists(
    select 1 from public.payments p
    where p.hotel_id=new.hotel_id and p.idempotency_key=v_key and p.request_fingerprint=v_fp
  ) then
    raise exception 'pos_payment_idempotency_conflict' using errcode='PT431';
  end if;
  return new;
end $$;

revoke all on function public.pos_guard_check_write() from public,anon,authenticated,service_role;

-- Capability v2 means the room-RPC compatibility + void-reason correction is in.
insert into public.application_capabilities(capability_key,capability_version,installed_by_migration)
values('pos_security_integrity',2,'20260905143200_pos_settlement_integrity_guard.sql')
on conflict(capability_key) do update
  set capability_version=greatest(public.application_capabilities.capability_version,excluded.capability_version),
      installed_at=case when excluded.capability_version>public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
      installed_by_migration=case when excluded.capability_version>public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

commit;
