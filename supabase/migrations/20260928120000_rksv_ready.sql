-- RKSV readiness (Registrierkassensicherheitsverordnung, Austria).
--
-- 1) Card payments are Barumsätze. §131b BAO counts Bankomat- and credit-card
--    payments as cash turnover, so under RKSV every card receipt must be
--    signed exactly like cash. The payment state machine and the POS ledger
--    marked card as 'not_required' — i.e. a card sale would never have reached
--    the signing provider. Card now follows cash: 'pending' when a provider is
--    active, otherwise honestly 'not_fiscalized'. Bank transfer and online
--    (non-card) payments stay 'not_required'.
--    Live check before this migration: 0 card payments, no provider active.
--
-- 2) Provider credentials were stored in hotels.settings, which every hotel
--    member can read (and the settings page pre-filled them into the HTML).
--    They move to fiscal_provider_secrets: no SELECT for any client role;
--    owner/manager write through set_fiscal_provider_credentials(); the UI
--    only sees "configured / not configured" via fiscal_provider_status().
--    Only the service role (server-side provider adapter) reads the secret.
--
-- Idempotent. The four replaced functions were verified identical to the
-- repository versions on the live project before patching.

create or replace function public.create_pms_payment(p_hotel_id uuid, p_reservation_id uuid, p_invoice_id uuid, p_type text, p_method text, p_amount_cents integer, p_reference text, p_notes text, p_idempotency_key text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  v_res public.reservations%rowtype; v_inv public.invoices%rowtype; v_currency text;
  v_status text; v_provider text; v_fingerprint text; v_existing public.payments%rowtype; v_id uuid := gen_random_uuid();
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'payment_forbidden' using errcode = 'PT401'; end if;
  -- Exact role INSIDE the function (not only the INSERT trigger): a normal
  -- payment is owner/manager/front_office/accounting; a refund is owner/manager/
  -- accounting. auth.uid() null (trusted backend) is exempt.
  if auth.uid() is not null then
    if p_type = 'refund' then
      if not public.has_hotel_role(p_hotel_id, array['owner','manager','accounting']) then
        raise exception 'financial_transaction_forbidden' using errcode = '42501'; end if;
    else
      if not public.has_hotel_role(p_hotel_id, array['owner','manager','front_office','accounting']) then
        raise exception 'financial_transaction_forbidden' using errcode = '42501'; end if;
    end if;
  end if;
  if v_key is null then raise exception 'payment_idempotency_key_required' using errcode = 'PT400'; end if;
  if p_type not in ('charge','refund') or p_method not in ('cash','card','bank_transfer','online') or p_amount_cents is null or p_amount_cents <= 0 then
    raise exception 'invalid_payment_target' using errcode = 'PT422'; end if;
  if p_reservation_id is null and p_invoice_id is null then raise exception 'invalid_payment_target' using errcode = 'PT422'; end if;
  if p_invoice_id is not null then
    select * into v_inv from public.invoices where id = p_invoice_id and hotel_id = p_hotel_id for update;
    if not found then raise exception 'payment_not_found' using errcode = 'PT404'; end if;
    if p_reservation_id is null then p_reservation_id := v_inv.reservation_id;
    elsif v_inv.reservation_id is not null and v_inv.reservation_id <> p_reservation_id then
      raise exception 'invoice_reservation_mismatch' using errcode = 'PT409'; end if;
    v_currency := v_inv.currency;
  end if;
  if p_reservation_id is not null then
    select * into v_res from public.reservations where id = p_reservation_id and hotel_id = p_hotel_id for update;
    if not found then raise exception 'payment_not_found' using errcode = 'PT404'; end if;
    if v_res.folio_locked then raise exception 'folio_locked' using errcode = 'PT423'; end if;
  end if;
  if v_currency is null then select currency into v_currency from public.hotels where id = p_hotel_id; end if;
  select case when p_method not in ('cash','card') then 'not_required'
              when coalesce(settings->>'fiscalization_mode','none') = 'provider' then 'pending'
              else 'not_fiscalized' end,
         nullif(btrim(coalesce(settings->>'fiscal_provider_name','')), '')
    into v_status, v_provider from public.hotels where id = p_hotel_id for share;
  if p_method = 'cash' and coalesce((select settings->>'cash_handling_enabled' from public.hotels where id=p_hotel_id), 'true') = 'false' then
    raise exception 'cash_disabled' using errcode = 'PT422'; end if;
  v_fingerprint := md5(jsonb_build_object('hotel',p_hotel_id,'reservation',p_reservation_id,'invoice',p_invoice_id,'type',p_type,'method',p_method,'amount',p_amount_cents,'currency',v_currency,'reference',nullif(btrim(coalesce(p_reference,'')),''),'notes',nullif(btrim(coalesce(p_notes,'')),''))::text);

  select * into v_existing from public.payments where hotel_id=p_hotel_id and idempotency_key=v_key;
  if found then
    if v_existing.request_fingerprint <> v_fingerprint then raise exception 'payment_idempotency_conflict' using errcode = 'PT431'; end if;
    return jsonb_build_object('payment_id',v_existing.id,'created',false,'idempotent_replay',true,'fiscal_status',v_existing.fiscal_status,'needs_fiscalization',v_existing.fiscal_status='pending');
  end if;

  begin
    insert into public.payments (id,hotel_id,reservation_id,invoice_id,type,method,amount_cents,currency,reference,notes,idempotency_key,request_fingerprint,created_by,fiscal_status,fiscal_provider,fiscal_provider_request_key)
    values (v_id,p_hotel_id,p_reservation_id,p_invoice_id,p_type,p_method,p_amount_cents,v_currency,nullif(btrim(coalesce(p_reference,'')),''),nullif(btrim(coalesce(p_notes,'')),''),v_key,v_fingerprint,auth.uid(),v_status,v_provider,'payment:' || p_hotel_id::text || ':' || v_id::text);
  exception when unique_violation then
    select * into v_existing from public.payments where hotel_id=p_hotel_id and idempotency_key=v_key;
    if not found then raise; end if;
    if v_existing.request_fingerprint <> v_fingerprint then raise exception 'payment_idempotency_conflict' using errcode = 'PT431'; end if;
    return jsonb_build_object('payment_id',v_existing.id,'created',false,'idempotent_replay',true,'fiscal_status',v_existing.fiscal_status,'needs_fiscalization',v_existing.fiscal_status='pending');
  end;
  return jsonb_build_object('payment_id',v_id,'created',true,'idempotent_replay',false,'fiscal_status',v_status,'needs_fiscalization',v_status='pending');
end $function$;

create or replace function public.claim_pms_payment_fiscalization(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.payments%rowtype;
begin
  select * into v from public.payments where id=p_payment_id for update;
  if not found then raise exception 'payment_not_found' using errcode='PT404'; end if;
  if v.method not in ('cash','card') then raise exception 'invalid_fiscal_transition' using errcode='PT409'; end if;
  if v.fiscal_status = 'signed' or v.fiscal_status = 'not_required' or v.fiscal_status = 'not_fiscalized' then
    return jsonb_build_object('payment_id',v.id,'claimed',false,'fiscal_status',v.fiscal_status,'provider_request_key',v.fiscal_provider_request_key); end if;
  if v.fiscal_status not in ('pending','failed') then raise exception 'invalid_fiscal_transition' using errcode='PT409'; end if;
  perform set_config('app.bypass_payment_fiscalization_update','on',true);
  update public.payments set fiscal_status='pending', fiscal_attempt_count=fiscal_attempt_count+1, fiscal_last_attempt_at=now(), fiscal_last_error=null where id=v.id;
  return jsonb_build_object('payment_id',v.id,'claimed',true,'fiscal_status','pending','provider_request_key',v.fiscal_provider_request_key);
end $$;

create or replace function public.finalize_pms_payment_fiscalization(
  p_payment_id uuid, p_status text, p_receipt_id text default null, p_signature text default null,
  p_qr text default null, p_error text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.payments%rowtype;
begin
  select * into v from public.payments where id=p_payment_id for update;
  if not found then raise exception 'payment_not_found' using errcode='PT404'; end if;
  if v.method not in ('cash','card') or p_status not in ('signed','not_fiscalized','failed','pending') then raise exception 'invalid_fiscal_transition' using errcode='PT409'; end if;
  if v.fiscal_status = 'signed' then
    if p_status='signed' and v.fiscal_receipt_id is not distinct from p_receipt_id and v.fiscal_signature is not distinct from p_signature and v.fiscal_qr is not distinct from p_qr then
      return jsonb_build_object('payment_id',v.id,'fiscal_status','signed','idempotent_replay',true); end if;
    raise exception 'invalid_fiscal_transition' using errcode='PT409';
  end if;
  if v.fiscal_status='not_fiscalized' then
    if p_status='not_fiscalized' then return jsonb_build_object('payment_id',v.id,'fiscal_status','not_fiscalized','idempotent_replay',true); end if;
    raise exception 'invalid_fiscal_transition' using errcode='PT409';
  end if;
  if v.fiscal_status not in ('pending','failed') or (v.fiscal_status='failed' and p_status='pending') then raise exception 'invalid_fiscal_transition' using errcode='PT409'; end if;
  perform set_config('app.bypass_payment_fiscalization_update','on',true);
  update public.payments set fiscal_status=p_status, fiscal_receipt_id=case when p_status='signed' then p_receipt_id else fiscal_receipt_id end,
    fiscal_signature=case when p_status='signed' then p_signature else fiscal_signature end,
    fiscal_qr=case when p_status='signed' then p_qr else fiscal_qr end,
    fiscal_last_error=case when p_status='failed' then nullif(left(p_error,1000),'') else null end,
    fiscalized_at=case when p_status in ('signed','not_fiscalized') then now() else fiscalized_at end
  where id=v.id;
  return jsonb_build_object('payment_id',v.id,'fiscal_status',p_status,'idempotent_replay',false);
end $$;

create or replace function public.pos_settlement_write_ledger()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_total bigint;
  v_currency text;
  v_fiscal_status text;
  v_provider text;
  v_fp text;
  v_key text;
begin
  select coalesce(sum(line_gross_cents),0) into v_total
    from public.pos_check_items where hotel_id=new.hotel_id and check_id=new.id;
  if v_total <= 0 then raise exception 'pos_empty_check' using errcode='PT422'; end if;

  select currency,
         case when coalesce(settings->>'fiscalization_mode','none')='provider' then 'pending'
              else 'not_fiscalized' end,
         nullif(btrim(coalesce(settings->>'fiscal_provider_name','')),'')
    into v_currency,v_fiscal_status,v_provider
    from public.hotels where id=new.hotel_id;

  v_key := 'pos-settlement:' || new.id::text;
  v_fp := md5(jsonb_build_object('hotel',new.hotel_id,'pos_check',new.id,'method',new.settlement_method,'amount',v_total,'currency',v_currency)::text);

  -- Raise the trusted-writer marker for exactly this INSERT, then drop it.
  perform set_config('app.pos_settlement_ledger','on',true);
  insert into public.payments(
    hotel_id,reservation_id,pos_check_id,type,method,amount_cents,currency,reference,notes,
    idempotency_key,request_fingerprint,created_by,fiscal_status,fiscal_provider,fiscal_provider_request_key
  ) values(
    -- Never the check's reservation: paid at the bar, this money is not a
    -- payment towards the room bill (the charge never reached the folio).
    new.hotel_id,null,new.id,'charge',new.settlement_method,v_total,v_currency,
    'POS ' || new.id::text,'Atomic POS settlement',v_key,v_fp,auth.uid(),v_fiscal_status,v_provider,
    'payment:' || new.hotel_id::text || ':pos:' || new.id::text
  )
  on conflict(hotel_id,idempotency_key) do nothing;
  perform set_config('app.pos_settlement_ledger','off',true);

  if not exists(
    select 1 from public.payments p
    where p.hotel_id=new.hotel_id and p.idempotency_key=v_key and p.request_fingerprint=v_fp
  ) then
    raise exception 'pos_payment_idempotency_conflict' using errcode='PT431';
  end if;
  return null;
end $$;

revoke all on function public.pos_settlement_write_ledger() from public,anon,authenticated,service_role;

create table if not exists public.fiscal_provider_secrets (
  hotel_id uuid primary key references public.hotels(id) on delete cascade,
  credentials text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
alter table public.fiscal_provider_secrets enable row level security;
-- No policies on purpose: no client role may select, insert, update or delete.
revoke all on public.fiscal_provider_secrets from public, anon, authenticated;
grant select on public.fiscal_provider_secrets to service_role;

create or replace function public.set_fiscal_provider_credentials(p_hotel_id uuid, p_credentials text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare v_value text := nullif(btrim(coalesce(p_credentials, '')), '');
begin
  if not public.has_hotel_role(p_hotel_id, array['owner','manager']) then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  if v_value is not null and length(v_value) > 8000 then
    raise exception 'fiscal_credentials_too_long' using errcode = '23514';
  end if;
  if v_value is null then
    delete from public.fiscal_provider_secrets where hotel_id = p_hotel_id;
  else
    insert into public.fiscal_provider_secrets (hotel_id, credentials, updated_at, updated_by)
    values (p_hotel_id, v_value, now(), auth.uid())
    on conflict (hotel_id) do update
      set credentials = excluded.credentials, updated_at = now(), updated_by = auth.uid();
  end if;
  return public.fiscal_provider_status(p_hotel_id);
end;
$$;

create or replace function public.fiscal_provider_status(p_hotel_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare v record;
begin
  if not public.is_hotel_member(p_hotel_id) then
    raise exception 'rpc_role_forbidden' using errcode = '42501';
  end if;
  select updated_at into v from public.fiscal_provider_secrets where hotel_id = p_hotel_id;
  return jsonb_build_object('configured', found, 'updated_at', case when found then v.updated_at end);
end;
$$;

revoke all on function public.set_fiscal_provider_credentials(uuid, text) from public, anon;
grant execute on function public.set_fiscal_provider_credentials(uuid, text) to authenticated;
revoke all on function public.fiscal_provider_status(uuid) from public, anon;
grant execute on function public.fiscal_provider_status(uuid) to authenticated;

-- Move any credentials out of the member-readable settings JSON.
insert into public.fiscal_provider_secrets (hotel_id, credentials)
select id, btrim(settings->>'fiscal_provider_credentials')
  from public.hotels
 where coalesce(btrim(settings->>'fiscal_provider_credentials'), '') <> ''
on conflict (hotel_id) do nothing;
update public.hotels
   set settings = settings - 'fiscal_provider_credentials'
 where settings ? 'fiscal_provider_credentials';
