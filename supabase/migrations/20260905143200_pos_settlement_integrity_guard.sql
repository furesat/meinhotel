-- POS critical settlement integrity guard.
--
-- Completes 20260905143000/143100: authenticated operational users may still
-- mutate POS rows through the Data API, so critical state transitions must be
-- impossible to bypass. This trigger makes the database authoritative:
--   * cash/card close ALWAYS has a succeeded payments ledger row;
--   * room close is RPC-only (settle_pos_check_room_charge);
--   * a settled/void check cannot be reopened or have settlement identity changed;
--   * voids always carry an auditable reason (legacy callers receive a safe
--     system reason rather than silently producing an unexplained void).
-- Idempotent, additive, forward-only.
begin;

alter table public.pos_checks
  add column if not exists settlement_payment_id uuid,
  add column if not exists void_reason text;

do $$ begin
  if not exists (
    select 1 from pg_constraint
    where conname='pos_checks_settlement_payment_fkey'
      and conrelid='public.pos_checks'::regclass
  ) then
    alter table public.pos_checks
      add constraint pos_checks_settlement_payment_fkey
      foreign key (settlement_payment_id) references public.payments(id) on delete restrict;
  end if;
end $$;

create index if not exists pos_checks_settlement_payment_idx
  on public.pos_checks(hotel_id, settlement_payment_id)
  where settlement_payment_id is not null;

create or replace function public.pms_pos_enforce_check_integrity()
returns trigger
language plpgsql
set search_path=public,pg_temp
as $$
declare
  v_amount integer;
  v_payment_method uuid;
  v_payment uuid;
  v_currency text;
  v_actor uuid := auth.uid();
begin
  -- Closed checks are immutable in the fields that define financial identity.
  if old.status in ('settled','void') then
    if new.status is distinct from old.status
       or new.settlement_method is distinct from old.settlement_method
       or new.settlement_payment_id is distinct from old.settlement_payment_id
       or new.reservation_id is distinct from old.reservation_id then
      raise exception 'pos_check_closed' using errcode='PT409';
    end if;
    return new;
  end if;

  -- A close must happen from an open check only.
  if new.status='settled' and old.status <> 'settled' then
    if old.status <> 'open' then
      raise exception 'pos_check_not_open' using errcode='PT409';
    end if;
    if new.settlement_method not in ('cash','card','room') then
      raise exception 'pos_settlement_method_invalid' using errcode='PT422';
    end if;

    -- Room settlement must remain the existing SECURITY DEFINER transaction that
    -- posts all frozen POS lines to the folio atomically. A browser/Data API PATCH
    -- is rejected. Inside the SECURITY DEFINER RPC the effective current_user is
    -- the function owner, so the legitimate transaction remains compatible.
    if new.settlement_method='room' and current_user in ('anon','authenticated') then
      raise exception 'pos_room_settlement_rpc_required' using errcode='42501';
    end if;

    if new.settlement_method in ('cash','card') then
      select coalesce(sum(round(coalesce(i.line_gross_cents, i.unit_price_gross_cents*i.quantity))),0)::integer
        into v_amount
        from public.pos_check_items i
       where i.hotel_id=new.hotel_id and i.check_id=new.id;
      if v_amount <= 0 then
        raise exception 'pos_nothing_to_settle' using errcode='PT422';
      end if;

      -- If settle_pos_check_atomic already created the canonical payment, reuse
      -- it. Otherwise (legacy/direct authenticated update) create the ledger row
      -- here so a check can never become settled without money history.
      select p.id into v_payment
        from public.payments p
       where p.hotel_id=new.hotel_id
         and p.source_type='pos_check'
         and p.source_id=new.id
         and p.status='succeeded'
       order by p.created_at
       limit 1;

      if v_payment is null then
        select pm.id into v_payment_method
          from public.payment_methods pm
         where pm.hotel_id=new.hotel_id
           and pm.kind=new.settlement_method
           and coalesce(pm.is_active,true)
         order by pm.sort_order nulls last, pm.created_at, pm.id
         limit 1;
        if v_payment_method is null then
          raise exception 'pos_payment_method_missing' using errcode='PT422', detail=new.settlement_method;
        end if;

        select h.currency into v_currency from public.hotels h where h.id=new.hotel_id;
        if v_currency is null then
          raise exception 'pos_currency_missing' using errcode='PT422';
        end if;

        insert into public.payments(
          hotel_id,reservation_id,source_type,source_id,payment_method_id,
          amount_cents,currency,status,idempotency_key,provider,paid_at,created_by
        ) values (
          new.hotel_id,new.reservation_id,'pos_check',new.id,v_payment_method,
          v_amount,v_currency,'succeeded','pos-check:'||new.id::text,
          'manual',coalesce(new.settled_at,now()),v_actor
        )
        returning id into v_payment;
      end if;

      new.settlement_payment_id := v_payment;
      new.settled_at := coalesce(new.settled_at,now());
    end if;
  end if;

  if new.status='void' and old.status <> 'void' then
    if old.status <> 'open' then
      raise exception 'pos_check_not_open' using errcode='PT409';
    end if;
    -- Legacy UI currently has no reason field. Never allow a blank audit event:
    -- use a deterministic fallback which is distinguishable from an explicit
    -- manager reason and can be upgraded in the UI without changing history.
    new.void_reason := coalesce(nullif(btrim(new.void_reason),''),'operator_void_no_reason_supplied');
    new.settled_at := coalesce(new.settled_at,now());
  end if;

  return new;
end;
$$;

-- Invoker trigger is deliberate: current_user stays `authenticated` for a Data
-- API PATCH but becomes the owner while the existing SECURITY DEFINER room RPC
-- performs its internal UPDATE.
drop trigger if exists pms_pos_enforce_check_integrity on public.pos_checks;
create trigger pms_pos_enforce_check_integrity
  before update on public.pos_checks
  for each row execute function public.pms_pos_enforce_check_integrity();

-- Browser roles never need to invoke the trigger function directly.
revoke all on function public.pms_pos_enforce_check_integrity() from public,anon,authenticated,service_role;

-- The payment link itself is server-derived. A client cannot point a check at an
-- arbitrary payment even though operational check UPDATE remains available for
-- non-financial fields such as table movement.
create or replace function public.pms_pos_protect_settlement_link()
returns trigger
language plpgsql
set search_path=public,pg_temp
as $$
begin
  if tg_op='INSERT' and new.settlement_payment_id is not null then
    raise exception 'pos_settlement_payment_server_only' using errcode='42501';
  end if;
  if tg_op='UPDATE'
     and new.settlement_payment_id is distinct from old.settlement_payment_id
     and pg_trigger_depth()=1
     and new.status <> 'settled' then
    raise exception 'pos_settlement_payment_server_only' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.pms_pos_protect_settlement_link() from public,anon,authenticated,service_role;

drop trigger if exists pms_pos_protect_settlement_link on public.pos_checks;
create trigger pms_pos_protect_settlement_link
  before insert or update on public.pos_checks
  for each row execute function public.pms_pos_protect_settlement_link();

-- Capability marker used by tests/deployment checks.
insert into public.application_capabilities(capability_key,capability_version,installed_by_migration)
values ('pos_security_integrity',2,'20260905143200_pos_settlement_integrity_guard.sql')
on conflict (capability_key) do update
set capability_version=greatest(public.application_capabilities.capability_version,excluded.capability_version),
    installed_at=case when excluded.capability_version>public.application_capabilities.capability_version then now() else public.application_capabilities.installed_at end,
    installed_by_migration=case when excluded.capability_version>public.application_capabilities.capability_version then excluded.installed_by_migration else public.application_capabilities.installed_by_migration end;

commit;
