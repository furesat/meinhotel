-- Payment state-machine reconciliation (incremental, idempotent).
--
-- WHY THIS FILE EXISTS
-- The owner applied a *manually corrected* version of 170005 straight into
-- production before the repository's 170005 was fixed. The committed 170005 has
-- since been rewritten to the canonical clean-install definition, but production
-- already ran a hand-edited SQL that is not byte-identical to any committed file.
-- This migration is the convergence point: it re-asserts the canonical function
-- bodies, structural guards and privilege matrix so that ALL of
--   * the owner's manually corrected production database
--   * a clean database that just applied the corrected canonical 170005
-- end up on exactly the same payment architecture.
--
-- It is deliberately additive and idempotent: create-or-replace functions,
-- guarded columns/indexes/constraints, and grant/revoke statements only. It NEVER
-- re-runs the destructive legacy back-fill and NEVER drops/rebuilds data. It is
-- safe to run more than once and safe to run after the corrected 170005.
--
-- This migration does not implement, imply, or certify Austrian RKSV/DEP/QR
-- fiscalization. A provider may only report `signed` when it is certified.

begin;

-- Structural guards: no-ops on any database that already has the canonical
-- schema; they only fill gaps if a hand-edited production run diverged.
alter table public.payments
  add column if not exists idempotency_key text,
  add column if not exists request_fingerprint text,
  add column if not exists created_by uuid references auth.users(id),
  add column if not exists fiscal_provider text,
  add column if not exists fiscal_provider_request_key text,
  add column if not exists fiscal_attempt_count integer not null default 0,
  add column if not exists fiscal_last_attempt_at timestamptz,
  add column if not exists fiscal_last_error text,
  add column if not exists fiscalized_at timestamptz,
  add column if not exists fiscal_qr text;

-- Per-tenant idempotency uniqueness (replaces any lingering global unique index).
drop index if exists public.payments_idempotency_key_unique;
create unique index if not exists payments_hotel_idempotency_key_unique
  on public.payments (hotel_id, idempotency_key);
create unique index if not exists reservations_hotel_id_id_unique on public.reservations (hotel_id, id);
create unique index if not exists invoices_hotel_id_id_unique on public.invoices (hotel_id, id);

do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'payments_hotel_reservation_fkey') then
    alter table public.payments add constraint payments_hotel_reservation_fkey
      foreign key (hotel_id, reservation_id) references public.reservations(hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'payments_hotel_invoice_fkey') then
    alter table public.payments add constraint payments_hotel_invoice_fkey
      foreign key (hotel_id, invoice_id) references public.invoices(hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'invoices_hotel_reservation_fkey') then
    alter table public.invoices add constraint invoices_hotel_reservation_fkey
      foreign key (hotel_id, reservation_id) references public.reservations(hotel_id, id);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'invoice_items_hotel_invoice_fkey') then
    alter table public.invoice_items add constraint invoice_items_hotel_invoice_fkey
      foreign key (hotel_id, invoice_id) references public.invoices(hotel_id, id) on delete cascade;
  end if;
end $$;

-- Canonical append-only guard (compares the idempotency/fingerprint/creator
-- columns so a hand-edited earlier body converges here too).
create or replace function public.enforce_payments_append_only()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then raise exception 'Payments are append-only; record a refund instead.' using errcode = '23514'; end if;
  if current_setting('app.bypass_payment_fiscalization_update', true) = 'on'
    and new.id = old.id and new.hotel_id = old.hotel_id
    and new.reservation_id is not distinct from old.reservation_id and new.invoice_id is not distinct from old.invoice_id
    and new.type = old.type and new.method = old.method and new.amount_cents = old.amount_cents and new.currency = old.currency
    and new.paid_at = old.paid_at and new.reference is not distinct from old.reference and new.notes is not distinct from old.notes
    and new.idempotency_key = old.idempotency_key and new.request_fingerprint = old.request_fingerprint
    and new.created_by is not distinct from old.created_by and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'Payments are append-only; only controlled fiscalization fields may be updated.' using errcode = '23514';
end $$;

drop trigger if exists enforce_payments_append_only on public.payments;
create trigger enforce_payments_append_only before update or delete on public.payments
  for each row execute function public.enforce_payments_append_only();

-- Canonical create_pms_payment.
--
-- Concurrency contract for two requests carrying the same (hotel_id,
-- idempotency_key):
--   * same fingerprint  -> exactly one row; BOTH callers get that same
--                          payment_id, the loser sees created=false,
--                          idempotent_replay=true. The loser's raw 23505 is
--                          caught here and NEVER surfaces as the application
--                          outcome.
--   * different fingerprint -> reject with SQLSTATE PT431 and message token
--                          payment_idempotency_conflict.
--
-- Machine tokens are the stable contract. Several tokens deliberately share a
-- SQLSTATE (PT422 = invalid_payment_target AND cash_disabled; PT409 =
-- invoice_reservation_mismatch AND invalid_fiscal_transition); the token is the
-- more specific discriminator that TypeScript keys on.
create or replace function public.create_pms_payment(
  p_hotel_id uuid, p_reservation_id uuid, p_invoice_id uuid, p_type text,
  p_method text, p_amount_cents integer, p_reference text, p_notes text,
  p_idempotency_key text
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_res public.reservations%rowtype; v_inv public.invoices%rowtype; v_currency text;
  v_status text; v_provider text; v_fingerprint text; v_existing public.payments%rowtype; v_id uuid := gen_random_uuid();
  v_key text := nullif(btrim(coalesce(p_idempotency_key, '')), '');
begin
  if not public.is_hotel_member(p_hotel_id) then raise exception 'payment_forbidden' using errcode = 'PT401'; end if;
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
  select case when p_method <> 'cash' then 'not_required'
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
end $$;

create or replace function public.claim_pms_payment_fiscalization(p_payment_id uuid)
returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare v public.payments%rowtype;
begin
  select * into v from public.payments where id=p_payment_id for update;
  if not found then raise exception 'payment_not_found' using errcode='PT404'; end if;
  if v.method <> 'cash' then raise exception 'invalid_fiscal_transition' using errcode='PT409'; end if;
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
  if v.method <> 'cash' or p_status not in ('signed','not_fiscalized','failed','pending') then raise exception 'invalid_fiscal_transition' using errcode='PT409'; end if;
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

-- Re-affirm the privilege matrix. Ordinary authenticated users may only create
-- payments (never claim/finalize fiscalization, never direct table writes);
-- service_role owns fiscal claim/finalize; anon and PUBLIC get nothing.
drop policy if exists "payments_insert_member" on public.payments;
drop policy if exists "payments_update_member" on public.payments;
drop policy if exists "payments_delete_member" on public.payments;

revoke all on function public.create_pms_payment(uuid,uuid,uuid,text,text,integer,text,text,text) from public, anon;
grant execute on function public.create_pms_payment(uuid,uuid,uuid,text,text,integer,text,text,text) to authenticated;
revoke all on function public.claim_pms_payment_fiscalization(uuid) from public, anon, authenticated;
revoke all on function public.finalize_pms_payment_fiscalization(uuid,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.claim_pms_payment_fiscalization(uuid) to service_role;
grant execute on function public.finalize_pms_payment_fiscalization(uuid,text,text,text,text,text) to service_role;

commit;
