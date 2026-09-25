-- Cash / card at the bar must not reduce the room bill.
--
-- A POS check can be linked to an in-house reservation (to see who is
-- drinking). Settled as ROOM, its lines go to the folio. Settled in CASH or by
-- CARD, nothing goes to the folio — but the ledger row written by
-- pos_settlement_write_ledger() carried the check's reservation_id, so the
-- bar payment counted as a payment towards the reservation: the folio balance
-- and calculate_reservation_balance() (the checkout gate) dropped by the bar
-- amount, and the guest could leave owing exactly that much.
--
-- The payment keeps its link to the POS check (pos_check_id), which is the
-- sale it pays. Idempotent; same function, grants and trigger otherwise.
-- Existing mis-linked rows are reported, not rewritten (payments are
-- append-only; a manager corrects them with a refund/charge pair).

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
         case when new.settlement_method='card' then 'not_required'
              when coalesce(settings->>'fiscalization_mode','none')='provider' then 'pending'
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

do $$
declare n integer;
begin
  select count(*) into n from public.payments
   where pos_check_id is not null and reservation_id is not null and method in ('cash','card');
  if n > 0 then
    raise notice 'pos cash/card payments still linked to a reservation (review manually): %', n;
  end if;
end $$;
