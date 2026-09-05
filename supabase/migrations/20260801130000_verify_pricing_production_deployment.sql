-- Verify (and repair) the production deployment on a database whose migration
-- HISTORY and SCHEMA disagreed.
--
-- Production history stopped at 20260722130000, while several later migrations
-- had been pasted by hand and others were absent. Pricing tables therefore
-- existed without the complete commercial/occupant dependency chain and without
-- later trusted-pricing corrections. The visible outage was the stale
-- reservation_night_prices trigger calling touch_reservation_pricing_updated_at(),
-- which writes NEW.updated_by although reservation_night_prices has no such
-- column. Every night UPDATE aborted with PostgreSQL 42703, so accommodation
-- posting rolled back and the UI looked like a silent refresh.
--
-- The production repair reconciles the full post-20260722130000 chain:
--   20260722140000_pos_atomic_basket.sql
--   202607230001_reservation_pricing_snapshot.sql
--   202607230002_reservation_pricing_completion_phase1.sql
--   20260723120000_pos_atomic_basket_accounting_correction.sql
--   20260724120000_commercial_pricing_core.sql
--   20260725120000_reference_definitions_admin_rls.sql
--   20260725130000_reservation_occupant_context.sql
--   20260725140000_reservation_occupant_context_hardening.sql
--   20260726120000_reservation_occupant_update.sql
--   20260730120000_reservation_commercial_pricing.sql
--   20260731120000_reservation_pricing_trusted_commit.sql
--   20260801120000_pricing_snapshot_append_only.sql
--
-- This checkpoint creates no new business objects. It repairs only the known bad
-- night-price touch trigger, then ASSERTS that the full dependency chain exists
-- and that browser roles cannot reach trusted pricing internals. It fails loudly
-- with migration_prerequisite_missing instead of accepting a half-deployed DB.
-- Idempotent + PG-version-safe.
begin;

-- 0) Full post-221300 dependency chain ------------------------------------------------
do $$
begin
  if to_regprocedure('public.save_pos_basket(uuid,uuid,jsonb,text)') is null then
    raise exception 'migration_prerequisite_missing: public.save_pos_basket — replay 20260722140000_pos_atomic_basket.sql and 20260723120000_pos_atomic_basket_accounting_correction.sql first';
  end if;
  if to_regclass('public.rate_plan_groups') is null
     or to_regclass('public.agency_contracts') is null
     or to_regclass('public.agency_contract_scopes') is null
     or to_regclass('public.contract_rate_periods') is null
     or to_regclass('public.contract_child_price_rules') is null
     or to_regclass('public.commercial_pricing_audit') is null then
    raise exception 'migration_prerequisite_missing: commercial pricing core tables — replay 20260724120000_commercial_pricing_core.sql first';
  end if;
  if to_regclass('public.reservation_occupants') is null then
    raise exception 'migration_prerequisite_missing: public.reservation_occupants — replay 20260725130000_reservation_occupant_context.sql first';
  end if;
  if to_regprocedure('public.pms_assert_structured_occupants(integer,integer,jsonb,uuid)') is null then
    raise exception 'migration_prerequisite_missing: public.pms_assert_structured_occupants — replay 20260725140000_reservation_occupant_context_hardening.sql first';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                  where n.nspname='public' and p.proname='update_pms_reservation_occupants') then
    raise exception 'migration_prerequisite_missing: public.update_pms_reservation_occupants — replay 20260726120000_reservation_occupant_update.sql first';
  end if;
end $$;

-- Capability rows are a cheap second signal that the hand-run schema did not
-- merely create similarly named objects while skipping the hardening phases.
do $$
declare v integer;
begin
  if to_regclass('public.application_capabilities') is null then
    raise exception 'migration_prerequisite_missing: public.application_capabilities';
  end if;
  select capability_version into v from public.application_capabilities where capability_key='pos_atomic_basket';
  if coalesce(v,0) < 2 then
    raise exception 'migration_prerequisite_missing: pos_atomic_basket capability v2 — replay 20260723120000_pos_atomic_basket_accounting_correction.sql first';
  end if;
  select capability_version into v from public.application_capabilities where capability_key='reservation_occupant_context';
  if coalesce(v,0) < 2 then
    raise exception 'migration_prerequisite_missing: reservation_occupant_context capability v2 — replay 20260725130000 + 20260725140000 first';
  end if;
  select capability_version into v from public.application_capabilities where capability_key='reservation_occupant_editing';
  if coalesce(v,0) < 1 then
    raise exception 'migration_prerequisite_missing: reservation_occupant_editing capability v1 — replay 20260726120000_reservation_occupant_update.sql first';
  end if;
end $$;

-- Reference-management hardening sits in the same missing chain. Verify a few
-- canonical policy sentinels rather than assuming the migration ran.
do $$
begin
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='agencies' and policyname='agencies_insert_mgr') then
    raise exception 'migration_prerequisite_missing: agencies manager-write RLS — replay 20260725120000_reference_definitions_admin_rls.sql first';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='payment_methods' and policyname='payment_methods_insert_mgr') then
    raise exception 'migration_prerequisite_missing: payment_methods manager-write RLS — replay 20260725120000_reference_definitions_admin_rls.sql first';
  end if;
  if not exists (select 1 from pg_policies where schemaname='public' and tablename='tax_rates' and policyname='tax_rates_insert_mgr') then
    raise exception 'migration_prerequisite_missing: tax_rates manager-write RLS — replay 20260725120000_reference_definitions_admin_rls.sql first';
  end if;
end $$;

-- 1) Prerequisites from 202607230001_reservation_pricing_snapshot.sql -----------
do $$ begin
  if to_regclass('public.reservation_pricing') is null then
    raise exception 'migration_prerequisite_missing: public.reservation_pricing — replay 202607230001_reservation_pricing_snapshot.sql first';
  end if;
  if to_regclass('public.reservation_night_prices') is null then
    raise exception 'migration_prerequisite_missing: public.reservation_night_prices — replay 202607230001_reservation_pricing_snapshot.sql first';
  end if;
  if to_regclass('public.reservation_pricing_audit') is null then
    raise exception 'migration_prerequisite_missing: public.reservation_pricing_audit — replay 202607230001_reservation_pricing_snapshot.sql first';
  end if;
  if to_regprocedure('public.post_reservation_accommodation_night(uuid,uuid,text)') is null then
    raise exception 'migration_prerequisite_missing: public.post_reservation_accommodation_night — replay 202607230001_reservation_pricing_snapshot.sql first';
  end if;
  if to_regprocedure('public.recalculate_reservation_pricing_totals(uuid)') is null then
    raise exception 'migration_prerequisite_missing: public.recalculate_reservation_pricing_totals — replay 202607230001_reservation_pricing_snapshot.sql first';
  end if;
end $$;

-- 2) Repair the night-price touch trigger (the production defect) ----------------
create or replace function public.touch_reservation_night_prices_updated_at() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists touch_reservation_night_prices_updated_at on public.reservation_night_prices;
create trigger touch_reservation_night_prices_updated_at before update on public.reservation_night_prices
  for each row execute function public.touch_reservation_night_prices_updated_at();

-- 3) Prerequisites from 202607230002 completion phase ----------------------------
do $$ begin
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='reservation_pricing' and column_name='agreement_status') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.agreement_status — replay 202607230002_reservation_pricing_completion_phase1.sql first';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='reservation_pricing' and column_name='posting_status') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.posting_status — replay 202607230002_reservation_pricing_completion_phase1.sql first';
  end if;
  if to_regprocedure('public.post_full_reservation_stay(uuid,uuid,text)') is null then
    raise exception 'migration_prerequisite_missing: public.post_full_reservation_stay — replay 202607230002_reservation_pricing_completion_phase1.sql first';
  end if;
end $$;

-- 4) Prerequisites from 20260730120000 reservation commercial pricing -----------
do $$
declare v_missing text;
begin
  select string_agg(c, ', ' order by c) into v_missing
    from unnest(array['pricing_source','agency_id','contract_id','foreign_currency','exchange_rate',
                      'exchange_rate_type','exchange_rate_date','total_foreign_cents','commission_cents',
                      'resolver_version','calculation_fingerprint','zero_price_approved','zero_price_reason',
                      'commercial_snapshot']) c
   where not exists (select 1 from information_schema.columns where table_schema='public' and table_name='reservation_pricing' and column_name=c);
  if v_missing is not null then
    raise exception 'migration_prerequisite_missing: reservation_pricing.{%} — replay 20260730120000_reservation_commercial_pricing.sql first', v_missing;
  end if;
end $$;

-- 5) Prerequisites from trusted commit -------------------------------------------
do $$ begin
  if to_regclass('public.reservation_pricing_snapshots') is null then
    raise exception 'migration_prerequisite_missing: public.reservation_pricing_snapshots — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='reservation_pricing' and column_name='current_snapshot_id') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.current_snapshot_id — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='reservation_pricing' and column_name='snapshot_version') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.snapshot_version — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pms_commit_reservation_pricing_internal') then
    raise exception 'migration_prerequisite_missing: public.pms_commit_reservation_pricing_internal — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pms_create_reservation_with_pricing_internal') then
    raise exception 'migration_prerequisite_missing: public.pms_create_reservation_with_pricing_internal — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='save_reservation_commercial_pricing') then
    raise exception 'migration_prerequisite_missing: public.save_reservation_commercial_pricing still exists — replay 20260731120000_reservation_pricing_trusted_commit.sql to withdraw it';
  end if;
end $$;

-- 6) Prerequisites from append-only snapshots -----------------------------------
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='pms_pricing_snapshot_append_only') then
    raise exception 'migration_prerequisite_missing: public.pms_pricing_snapshot_append_only — replay 20260801120000_pricing_snapshot_append_only.sql first';
  end if;
  if not exists (select 1 from pg_trigger t where t.tgrelid='public.reservation_pricing_snapshots'::regclass and not t.tgisinternal and t.tgname='pms_pricing_snapshot_append_only') then
    raise exception 'migration_prerequisite_missing: trigger pms_pricing_snapshot_append_only on reservation_pricing_snapshots — replay 20260801120000_pricing_snapshot_append_only.sql first';
  end if;
end $$;

-- 7) The night-price trigger really points at the night-price function -----------
do $$
declare v_fn text; v_def text;
begin
  select p.proname into v_fn
    from pg_trigger t join pg_proc p on p.oid=t.tgfoid
   where t.tgrelid='public.reservation_night_prices'::regclass
     and not t.tgisinternal and t.tgname='touch_reservation_night_prices_updated_at';
  if v_fn is null then
    raise exception 'migration_prerequisite_missing: trigger touch_reservation_night_prices_updated_at on reservation_night_prices is absent';
  end if;
  if v_fn <> 'touch_reservation_night_prices_updated_at' then
    raise exception 'migration_prerequisite_missing: reservation_night_prices touch trigger executes %() instead of touch_reservation_night_prices_updated_at() — every night UPDATE would abort with 42703', v_fn;
  end if;
  if not exists (select 1 from information_schema.columns where table_schema='public' and table_name='reservation_night_prices' and column_name='updated_by') then
    select pg_get_functiondef(p.oid) into v_def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='touch_reservation_night_prices_updated_at';
    if v_def ~ 'updated_by' then
      raise exception 'migration_prerequisite_missing: touch_reservation_night_prices_updated_at() writes updated_by, which reservation_night_prices does not have';
    end if;
  end if;
end $$;

-- 8) Trusted internal pricing RPCs stay server-only -------------------------------
do $$
declare r record; v_role text;
begin
  foreach v_role in array array['anon','authenticated'] loop
    if not exists (select 1 from pg_roles where rolname=v_role) then continue; end if;
    for r in
      select p.oid as oid, format('public.%s(%s)',p.proname,pg_get_function_identity_arguments(p.oid)) as sig
        from pg_proc p join pg_namespace n on n.oid=p.pronamespace
       where n.nspname='public'
         and p.proname in ('pms_commit_reservation_pricing_internal','pms_create_reservation_with_pricing_internal','pms_pricing_snapshot_append_only','recalculate_reservation_pricing_totals')
    loop
      if has_function_privilege(v_role,r.oid,'EXECUTE') then
        raise exception 'migration_prerequisite_missing: % may execute % — trusted pricing RPCs must be service-role only (replay 20260731120000 / 20260801120000)', v_role,r.sig;
      end if;
    end loop;
  end loop;
end $$;

commit;
