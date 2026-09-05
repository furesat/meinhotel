-- POS security and integrity hardening.
--
-- Goals:
--   * narrow direct POS writes from "any hotel member" to operational POS roles;
--   * make direct product-line writes server-authoritative at the database layer;
--   * restrict manual/custom-price lines to owner/manager and validate tax rate;
--   * prevent cross-hotel check/item references and mutation of closed checks;
--   * enforce one active check per outlet/table label;
--   * make cash/card settlement create an immutable payments ledger row atomically;
--   * make room settlement impossible unless the matching POS folio posting exists;
--   * add a durable POS mutation audit trail.
--
-- This migration intentionally preserves the current server actions. Existing
-- direct PostgREST writes remain functional for allowed roles, but they can no
-- longer bypass the accounting invariants enforced below.

begin;

do $$
begin
  if to_regclass('public.pos_checks') is null then raise exception 'migration_prerequisite_missing: pos_checks'; end if;
  if to_regclass('public.pos_check_items') is null then raise exception 'migration_prerequisite_missing: pos_check_items'; end if;
  if to_regclass('public.pos_outlets') is null then raise exception 'migration_prerequisite_missing: pos_outlets'; end if;
  if to_regclass('public.payments') is null then raise exception 'migration_prerequisite_missing: payments'; end if;
  if to_regprocedure('public.has_hotel_role(uuid,text[])') is null then raise exception 'migration_prerequisite_missing: has_hotel_role'; end if;
end $$;

-- ---------------------------------------------------------------------------
-- 1. Payment ledger can target a walk-in POS check directly.
-- ---------------------------------------------------------------------------

alter table public.payments add column if not exists pos_check_id uuid;
create unique index if not exists pos_checks_hotel_id_id_unique on public.pos_checks(hotel_id,id);

do $$ begin
  if not exists (select 1 from pg_constraint where conname='payments_hotel_pos_check_fkey') then
    alter table public.payments add constraint payments_hotel_pos_check_fkey
      foreign key(hotel_id,pos_check_id) references public.pos_checks(hotel_id,id);
  end if;
end $$;

alter table public.payments drop constraint if exists payments_invoice_or_reservation;
alter table public.payments drop constraint if exists payments_target_required;
alter table public.payments add constraint payments_target_required
  check (invoice_id is not null or reservation_id is not null or pos_check_id is not null);

create index if not exists payments_pos_check_id_idx on public.payments(pos_check_id);
create unique index if not exists payments_pos_check_charge_unique
  on public.payments(hotel_id,pos_check_id)
  where pos_check_id is not null and type='charge';

-- Existing append-only protection must include the new POS relationship.
create or replace function public.enforce_payments_append_only()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Payments are append-only; record a refund instead.' using errcode='23514';
  end if;
  if current_setting('app.bypass_payment_fiscalization_update', true) = 'on'
    and new.id = old.id
    and new.hotel_id = old.hotel_id
    and new.reservation_id is not distinct from old.reservation_id
    and new.invoice_id is not distinct from old.invoice_id
    and new.pos_check_id is not distinct from old.pos_check_id
    and new.type = old.type
    and new.method = old.method
    and new.amount_cents = old.amount_cents
    and new.currency = old.currency
    and new.paid_at = old.paid_at
    and new.reference is not distinct from old.reference
    and new.notes is not distinct from old.notes
    and new.idempotency_key = old.idempotency_key
    and new.request_fingerprint = old.request_fingerprint
    and new.created_by is not distinct from old.created_by
    and new.created_at = old.created_at then
    return new;
  end if;
  raise exception 'Payments are append-only; only controlled fiscalization fields may be updated.' using errcode='23514';
end $$;

-- ---------------------------------------------------------------------------
-- 2. One open check per real table in an outlet.
-- ---------------------------------------------------------------------------

do $$
declare v_dup text;
begin
  select string_agg(format('%s/%s/%s x%s',hotel_id,outlet_id,lower(btrim(table_label)),n), ', ')
    into v_dup
    from (
      select hotel_id,outlet_id,table_label,count(*) n
      from public.pos_checks
      where status='open' and nullif(btrim(coalesce(table_label,'')),'') is not null
      group by hotel_id,outlet_id,lower(btrim(table_label)),table_label
      having count(*) > 1
    ) d;
  if v_dup is not null then
    raise exception 'pos_duplicate_open_table_repair_required: %',v_dup using errcode='PT430';
  end if;
end $$;

create unique index if not exists pos_checks_one_open_table_unique
  on public.pos_checks(hotel_id,outlet_id,lower(btrim(table_label)))
  where status='open' and nullif(btrim(coalesce(table_label,'')),'') is not null;

-- ---------------------------------------------------------------------------
-- 3. Durable POS audit trail.
-- ---------------------------------------------------------------------------

create table if not exists public.pos_audit_log(
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  check_id uuid references public.pos_checks(id) on delete set null,
  item_id uuid,
  entity text not null check(entity in ('check','item')),
  action text not null check(action in ('insert','update','delete')),
  actor_id uuid,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now()
);
create index if not exists pos_audit_log_hotel_created_idx on public.pos_audit_log(hotel_id,created_at desc);
create index if not exists pos_audit_log_check_idx on public.pos_audit_log(check_id,created_at desc);
alter table public.pos_audit_log enable row level security;
drop policy if exists pos_audit_log_select_financial on public.pos_audit_log;
create policy pos_audit_log_select_financial on public.pos_audit_log for select to authenticated
  using(public.has_hotel_role(hotel_id,array['owner','manager','accounting']));
revoke insert,update,delete on public.pos_audit_log from anon,authenticated;

create or replace function public.pos_write_audit()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare
  v_hotel uuid := coalesce(new.hotel_id,old.hotel_id);
  v_check uuid;
  v_item uuid;
begin
  if tg_table_name='pos_checks' then
    v_check := coalesce(new.id,old.id);
  else
    v_check := coalesce(new.check_id,old.check_id);
    v_item := coalesce(new.id,old.id);
  end if;
  insert into public.pos_audit_log(hotel_id,check_id,item_id,entity,action,actor_id,old_values,new_values)
  values(v_hotel,v_check,v_item,
         case when tg_table_name='pos_checks' then 'check' else 'item' end,
         lower(tg_op),auth.uid(),
         case when tg_op='INSERT' then null else to_jsonb(old) end,
         case when tg_op='DELETE' then null else to_jsonb(new) end);
  return coalesce(new,old);
end $$;
revoke all on function public.pos_write_audit() from public,anon,authenticated,service_role;

-- ---------------------------------------------------------------------------
-- 4. Row-level policies: housekeeping and unrelated members cannot mutate POS.
-- ---------------------------------------------------------------------------

drop policy if exists "hotel members manage pos checks" on public.pos_checks;
drop policy if exists "hotel members manage pos check items" on public.pos_check_items;
drop policy if exists pos_checks_select_member on public.pos_checks;
drop policy if exists pos_checks_insert_operator on public.pos_checks;
drop policy if exists pos_checks_update_operator on public.pos_checks;
drop policy if exists pos_checks_delete_operator on public.pos_checks;
drop policy if exists pos_check_items_select_member on public.pos_check_items;
drop policy if exists pos_check_items_insert_operator on public.pos_check_items;
drop policy if exists pos_check_items_update_operator on public.pos_check_items;
drop policy if exists pos_check_items_delete_operator on public.pos_check_items;

create policy pos_checks_select_member on public.pos_checks for select to authenticated
  using(public.is_hotel_member(hotel_id));
create policy pos_checks_insert_operator on public.pos_checks for insert to authenticated
  with check(public.has_hotel_role(hotel_id,array['owner','manager','front_office','accounting','staff']));
create policy pos_checks_update_operator on public.pos_checks for update to authenticated
  using(public.has_hotel_role(hotel_id,array['owner','manager','front_office','accounting','staff']))
  with check(public.has_hotel_role(hotel_id,array['owner','manager','front_office','accounting','staff']));
-- no delete policy: checks are historical business records and are never deleted directly.

create policy pos_check_items_select_member on public.pos_check_items for select to authenticated
  using(public.is_hotel_member(hotel_id));
create policy pos_check_items_insert_operator on public.pos_check_items for insert to authenticated
  with check(public.has_hotel_role(hotel_id,array['owner','manager','front_office','accounting','staff']));
create policy pos_check_items_update_operator on public.pos_check_items for update to authenticated
  using(public.has_hotel_role(hotel_id,array['owner','manager','front_office','accounting','staff']))
  with check(public.has_hotel_role(hotel_id,array['owner','manager','front_office','accounting','staff']));
create policy pos_check_items_delete_operator on public.pos_check_items for delete to authenticated
  using(public.has_hotel_role(hotel_id,array['owner','manager','front_office','accounting','staff']));

revoke all on public.pos_checks,public.pos_check_items from anon;
grant select,insert,update on public.pos_checks to authenticated;
grant select,insert,update,delete on public.pos_check_items to authenticated;

-- ---------------------------------------------------------------------------
-- 5. Check lifecycle invariant trigger.
-- ---------------------------------------------------------------------------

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
    new.created_by := auth.uid();
    new.table_label := nullif(btrim(coalesce(new.table_label,'')),'');
    return new;
  end if;

  if new.hotel_id <> old.hotel_id or new.outlet_id <> old.outlet_id or new.opened_at <> old.opened_at or new.created_at <> old.created_at or new.created_by is distinct from old.created_by then
    raise exception 'pos_check_immutable_field' using errcode='PT423';
  end if;
  if old.status <> 'open' then raise exception 'pos_check_not_open' using errcode='PT409'; end if;
  if new.reservation_id is not null and not exists(select 1 from public.reservations r where r.id=new.reservation_id and r.hotel_id=new.hotel_id) then
    raise exception 'pos_reservation_invalid' using errcode='PT403';
  end if;
  new.table_label := nullif(btrim(coalesce(new.table_label,'')),'');

  if new.status = old.status then
    if new.settlement_method is distinct from old.settlement_method or new.settled_at is distinct from old.settled_at then
      raise exception 'pos_settlement_state_invalid' using errcode='PT409';
    end if;
    return new;
  end if;

  if new.status not in ('settled','void') then raise exception 'pos_status_transition_invalid' using errcode='PT409'; end if;

  if new.status='void' then
    new.settlement_method := null;
    new.settled_at := null;
    return new;
  end if;

  if new.settlement_method not in ('room','cash','card') then raise exception 'pos_settlement_method_invalid' using errcode='PT422'; end if;
  select coalesce(sum(line_gross_cents),0) into v_total from public.pos_check_items where hotel_id=new.hotel_id and check_id=new.id;
  if v_total <= 0 then raise exception 'pos_empty_check' using errcode='PT422'; end if;
  new.settled_at := coalesce(new.settled_at,now());

  if new.settlement_method='room' then
    if new.reservation_id is null then raise exception 'pos_reservation_required' using errcode='PT422'; end if;
    if not exists(
      select 1 from public.folio_entries f
      where f.hotel_id=new.hotel_id and f.reservation_id=new.reservation_id
        and f.source='pos' and f.external_ref=new.id::text
    ) then
      raise exception 'pos_room_settlement_requires_folio' using errcode='PT409';
    end if;
    return new;
  end if;

  -- Cash/card: the check status and payment ledger are one transaction. If the
  -- payment insert fails, the check update rolls back too.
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

  if not exists(select 1 from public.payments p where p.hotel_id=new.hotel_id and p.idempotency_key=v_key and p.request_fingerprint=v_fp) then
    raise exception 'pos_payment_idempotency_conflict' using errcode='PT431';
  end if;
  return new;
end $$;

-- ---------------------------------------------------------------------------
-- 6. Item invariant trigger. Product accounting is always database-derived.
-- ---------------------------------------------------------------------------

create or replace function public.pos_guard_item_write()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare
  v_check public.pos_checks%rowtype;
  v_prod public.products%rowtype;
  v_rc public.revenue_codes%rowtype;
  v_tax public.tax_rates%rowtype;
  v_unit integer;
  v_rate numeric := 0;
  v_dept uuid;
begin
  if auth.uid() is null then raise exception 'pos_forbidden' using errcode='42501'; end if;
  if not public.has_hotel_role(coalesce(new.hotel_id,old.hotel_id),array['owner','manager','front_office','accounting','staff']) then
    raise exception 'pos_forbidden' using errcode='42501';
  end if;

  select * into v_check from public.pos_checks
   where id=coalesce(new.check_id,old.check_id) and hotel_id=coalesce(new.hotel_id,old.hotel_id) for update;
  if not found then raise exception 'pos_check_invalid' using errcode='PT404'; end if;
  if v_check.status <> 'open' then raise exception 'pos_check_not_open' using errcode='PT409'; end if;

  if tg_op='DELETE' then return old; end if;

  if new.hotel_id <> v_check.hotel_id or new.check_id <> v_check.id then raise exception 'pos_cross_hotel_item' using errcode='PT403'; end if;
  if new.quantity is null or new.quantity <= 0 or new.quantity > 100000 then raise exception 'pos_quantity_invalid' using errcode='PT422'; end if;

  if tg_op='UPDATE' then
    if new.hotel_id <> old.hotel_id or new.check_id <> old.check_id or new.product_id is distinct from old.product_id
       or new.unit_price_gross_cents <> old.unit_price_gross_cents or new.tax_rate_percent <> old.tax_rate_percent
       or new.department_id is distinct from old.department_id or new.revenue_code_id is distinct from old.revenue_code_id
       or new.description <> old.description then
      raise exception 'pos_item_immutable_field' using errcode='PT423';
    end if;
    new.line_gross_cents := round(new.quantity * new.unit_price_gross_cents);
    return new;
  end if;

  if new.product_id is not null then
    select * into v_prod from public.products where id=new.product_id and hotel_id=new.hotel_id;
    if not found or not coalesce(v_prod.is_active,true) then raise exception 'pos_product_invalid' using errcode='PT403'; end if;
    v_unit := coalesce(v_prod.price_gross_cents,v_prod.unit_price_gross_cents,0);
    if v_unit <= 0 then raise exception 'pos_product_zero_price' using errcode='PT422'; end if;
    v_dept := v_prod.department_id;
    v_rate := 0;
    if v_prod.revenue_code_id is not null then
      select * into v_rc from public.revenue_codes where id=v_prod.revenue_code_id and hotel_id=new.hotel_id;
      if not found or not coalesce(v_rc.is_active,false) or not coalesce(v_rc.posts_to_folio,false) then
        raise exception 'pos_revenue_code_unavailable' using errcode='PT422';
      end if;
      v_dept := coalesce(v_prod.department_id,v_rc.department_id);
      if v_rc.tax_rate_id is not null then
        select * into v_tax from public.tax_rates where id=v_rc.tax_rate_id and hotel_id=new.hotel_id and coalesce(is_active,true);
        if not found then raise exception 'pos_tax_rate_invalid' using errcode='PT403'; end if;
        v_rate := coalesce(v_tax.rate_percent,0);
      end if;
    end if;
    if v_dept is not null and not exists(select 1 from public.departments d where d.id=v_dept and d.hotel_id=new.hotel_id and coalesce(d.is_active,true)) then
      raise exception 'pos_department_invalid' using errcode='PT403';
    end if;
    new.revenue_code_id := v_prod.revenue_code_id;
    new.department_id := v_dept;
    new.description := coalesce(nullif(btrim(v_prod.code || ' · ' || v_prod.name),'· '),v_prod.name);
    new.unit_price_gross_cents := v_unit;
    new.tax_rate_percent := v_rate;
    new.line_gross_cents := round(new.quantity * v_unit);
    return new;
  end if;

  -- Manual/custom-price line. This is intentionally manager-authorized because
  -- the price is a business override rather than catalog data.
  if not public.has_hotel_role(new.hotel_id,array['owner','manager']) then
    raise exception 'pos_manual_forbidden' using errcode='42501';
  end if;
  new.description := btrim(coalesce(new.description,''));
  if new.description='' or new.unit_price_gross_cents <= 0 then raise exception 'pos_manual_invalid' using errcode='PT422'; end if;
  if new.tax_rate_percent < 0 or new.tax_rate_percent > 100 then raise exception 'pos_tax_rate_invalid' using errcode='PT422'; end if;
  if new.tax_rate_percent > 0 and not exists(
    select 1 from public.tax_rates t where t.hotel_id=new.hotel_id and coalesce(t.is_active,true) and t.rate_percent=new.tax_rate_percent
  ) then raise exception 'pos_tax_rate_invalid' using errcode='PT422'; end if;
  new.product_id := null;
  new.department_id := null;
  new.revenue_code_id := null;
  new.line_gross_cents := round(new.quantity * new.unit_price_gross_cents);
  return new;
end $$;

-- Security-sensitive trigger functions are implementation details, not API RPCs.
revoke all on function public.pos_guard_check_write() from public,anon,authenticated,service_role;
revoke all on function public.pos_guard_item_write() from public,anon,authenticated,service_role;

-- Order: guard BEFORE canonicalizes/validates; audit AFTER records the committed intent.
drop trigger if exists pos_guard_check_write on public.pos_checks;
create trigger pos_guard_check_write before insert or update or delete on public.pos_checks
  for each row execute function public.pos_guard_check_write();
drop trigger if exists pos_audit_check_write on public.pos_checks;
create trigger pos_audit_check_write after insert or update or delete on public.pos_checks
  for each row execute function public.pos_write_audit();

drop trigger if exists pos_guard_item_write on public.pos_check_items;
create trigger pos_guard_item_write before insert or update or delete on public.pos_check_items
  for each row execute function public.pos_guard_item_write();
drop trigger if exists pos_audit_item_write on public.pos_check_items;
create trigger pos_audit_item_write after insert or update or delete on public.pos_check_items
  for each row execute function public.pos_write_audit();

-- ---------------------------------------------------------------------------
-- 7. Capability marker.
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regclass('public.application_capabilities') is not null then
    insert into public.application_capabilities(capability_key,capability_version,installed_by_migration)
    values('pos_security_integrity',1,'20260905143000_pos_security_integrity.sql')
    on conflict(capability_key) do update
      set capability_version=greatest(public.application_capabilities.capability_version,excluded.capability_version),
          installed_at=case when excluded.capability_version>public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
          installed_by_migration=case when excluded.capability_version>public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;
  end if;
end $$;

commit;
