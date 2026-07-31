-- Verify (and repair) the pricing deployment on a database whose migration
-- HISTORY and whose SCHEMA disagree.
--
-- WHY THIS FILE EXISTS
-- ────────────────────
-- The connected production database was partly built by hand. Its recorded
-- history (supabase_migrations.schema_migrations) still ends at 20260722130000,
-- yet public.reservation_pricing and public.reservation_night_prices already
-- exist because the DDL of 202607230001 was pasted into the SQL editor. Enabling
-- the GitHub integration afterwards did NOT heal that: the integration only
-- applies files it considers pending, and it has no way to know that a hand-run
-- file was later amended.
--
-- The five files below were therefore never recorded and — critically — their
-- LATER corrections never ran:
--   202607230001_reservation_pricing_snapshot.sql
--   202607230002_reservation_pricing_completion_phase1.sql
--   20260730120000_reservation_commercial_pricing.sql
--   20260731120000_reservation_pricing_trusted_commit.sql
--   20260801120000_pricing_snapshot_append_only.sql
--
-- THE PRODUCTION SYMPTOM
-- ──────────────────────
-- reservation_night_prices still carried the 202607230001 trigger
--   touch_reservation_night_prices_updated_at → touch_reservation_pricing_updated_at()
-- and that function assigns NEW.updated_by. reservation_night_prices has no
-- updated_by column, so EVERY update of a night row aborted with
--   42703  record "new" has no field "updated_by"
-- Posting an accommodation night ends in exactly such an update
-- (set posting_status='posted', folio_entry_id=…), so every posting rolled back:
-- nights stayed 'unposted', folio_entry_id stayed null, and "Post full stay"
-- merely refreshed the page without ever creating a folio charge.
-- 20260731120000 already contains the fix — it simply never reached production.
--
-- WHAT THIS FILE DOES
-- ───────────────────
--   1. repairs the night-price touch trigger so it only ever touches updated_at,
--   2. ASSERTS that every object the skipped migrations were meant to create is
--      really present, naming the exact file to replay when one is missing,
--   3. ASSERTS the trusted internal pricing RPCs stay out of reach of browsers.
--
-- It creates no new business objects. It is a checkpoint that converts "the
-- history table looks fine" into "the schema really is what the code expects",
-- and it fails loudly (migration_prerequisite_missing) instead of leaving a
-- half-deployed pricing stack behind. Idempotent + PG-version-safe.
begin;

-- ── 1. Prerequisites from 202607230001_reservation_pricing_snapshot.sql ────────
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

-- ── 2. Repair the night-price touch trigger (the production defect) ────────────
-- Recreated here verbatim from 20260731120000 so a database that skipped that
-- file is repaired by THIS file alone, and so re-running it stays a no-op.
create or replace function public.touch_reservation_night_prices_updated_at() returns trigger
language plpgsql set search_path=public,pg_temp as $$
begin new.updated_at = now(); return new; end $$;

drop trigger if exists touch_reservation_night_prices_updated_at on public.reservation_night_prices;
create trigger touch_reservation_night_prices_updated_at before update on public.reservation_night_prices
  for each row execute function public.touch_reservation_night_prices_updated_at();

-- ── 3. Prerequisites from 202607230002_..._completion_phase1.sql ───────────────
do $$ begin
  if not exists (select 1 from information_schema.columns
                  where table_schema='public' and table_name='reservation_pricing' and column_name='agreement_status') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.agreement_status — replay 202607230002_reservation_pricing_completion_phase1.sql first';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema='public' and table_name='reservation_pricing' and column_name='posting_status') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.posting_status — replay 202607230002_reservation_pricing_completion_phase1.sql first';
  end if;
  if to_regprocedure('public.post_full_reservation_stay(uuid,uuid,text)') is null then
    raise exception 'migration_prerequisite_missing: public.post_full_reservation_stay — replay 202607230002_reservation_pricing_completion_phase1.sql first';
  end if;
end $$;

-- ── 4. Prerequisites from 20260730120000_reservation_commercial_pricing.sql ────
do $$
declare v_missing text;
begin
  select string_agg(c, ', ' order by c) into v_missing
    from unnest(array['pricing_source','agency_id','contract_id','foreign_currency','exchange_rate',
                      'exchange_rate_type','exchange_rate_date','total_foreign_cents','commission_cents',
                      'resolver_version','calculation_fingerprint','zero_price_approved','zero_price_reason',
                      'commercial_snapshot']) c
   where not exists (select 1 from information_schema.columns
                      where table_schema='public' and table_name='reservation_pricing' and column_name=c);
  if v_missing is not null then
    raise exception 'migration_prerequisite_missing: reservation_pricing.{%} — replay 20260730120000_reservation_commercial_pricing.sql first', v_missing;
  end if;
end $$;

-- ── 5. Prerequisites from 20260731120000_..._trusted_commit.sql ────────────────
do $$ begin
  if to_regclass('public.reservation_pricing_snapshots') is null then
    raise exception 'migration_prerequisite_missing: public.reservation_pricing_snapshots — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema='public' and table_name='reservation_pricing' and column_name='current_snapshot_id') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.current_snapshot_id — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from information_schema.columns
                  where table_schema='public' and table_name='reservation_pricing' and column_name='snapshot_version') then
    raise exception 'migration_prerequisite_missing: reservation_pricing.snapshot_version — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                  where n.nspname='public' and p.proname='pms_commit_reservation_pricing_internal') then
    raise exception 'migration_prerequisite_missing: public.pms_commit_reservation_pricing_internal — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                  where n.nspname='public' and p.proname='pms_create_reservation_with_pricing_internal') then
    raise exception 'migration_prerequisite_missing: public.pms_create_reservation_with_pricing_internal — replay 20260731120000_reservation_pricing_trusted_commit.sql first';
  end if;
  -- The browser-callable predecessor must be gone; it accepted fabricated prices.
  if exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
              where n.nspname='public' and p.proname='save_reservation_commercial_pricing') then
    raise exception 'migration_prerequisite_missing: public.save_reservation_commercial_pricing still exists — replay 20260731120000_reservation_pricing_trusted_commit.sql to withdraw it';
  end if;
end $$;

-- ── 6. Prerequisites from 20260801120000_pricing_snapshot_append_only.sql ──────
do $$ begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                  where n.nspname='public' and p.proname='pms_pricing_snapshot_append_only') then
    raise exception 'migration_prerequisite_missing: public.pms_pricing_snapshot_append_only — replay 20260801120000_pricing_snapshot_append_only.sql first';
  end if;
  if not exists (select 1 from pg_trigger t
                  where t.tgrelid='public.reservation_pricing_snapshots'::regclass
                    and not t.tgisinternal and t.tgname='pms_pricing_snapshot_append_only') then
    raise exception 'migration_prerequisite_missing: trigger pms_pricing_snapshot_append_only on reservation_pricing_snapshots — replay 20260801120000_pricing_snapshot_append_only.sql first';
  end if;
end $$;

-- ── 7. The night-price trigger really points at the night-price function ───────
-- This is the assertion that would have caught the production outage: it is not
-- enough for the correct function to exist, the TRIGGER must use it.
do $$
declare v_fn text; v_def text;
begin
  select p.proname into v_fn
    from pg_trigger t join pg_proc p on p.oid = t.tgfoid
   where t.tgrelid = 'public.reservation_night_prices'::regclass
     and not t.tgisinternal
     and t.tgname = 'touch_reservation_night_prices_updated_at';
  if v_fn is null then
    raise exception 'migration_prerequisite_missing: trigger touch_reservation_night_prices_updated_at on reservation_night_prices is absent';
  end if;
  if v_fn <> 'touch_reservation_night_prices_updated_at' then
    raise exception 'migration_prerequisite_missing: reservation_night_prices touch trigger executes %() instead of touch_reservation_night_prices_updated_at() — every night UPDATE would abort with 42703', v_fn;
  end if;
  -- Belt and braces: a trigger on a table without updated_by must not write it.
  if not exists (select 1 from information_schema.columns
                  where table_schema='public' and table_name='reservation_night_prices' and column_name='updated_by') then
    select pg_get_functiondef(p.oid) into v_def
      from pg_proc p join pg_namespace n on n.oid=p.pronamespace
     where n.nspname='public' and p.proname='touch_reservation_night_prices_updated_at';
    if v_def ~ 'updated_by' then
      raise exception 'migration_prerequisite_missing: touch_reservation_night_prices_updated_at() writes updated_by, which reservation_night_prices does not have';
    end if;
  end if;
end $$;

-- ── 8. Trusted internal pricing RPCs stay server-only ──────────────────────────
-- Deliberately an ASSERTION, not a silent re-revoke: a stray EXECUTE grant means
-- the privilege matrix of 20260731120000 / 20260801120000 was never applied, and
-- quietly patching one grant here would hide the rest of that gap. anon and
-- authenticated are the Data API roles a browser can reach; the grant that is
-- allowed to remain is service_role's (the trusted server path).
do $$
declare r record; v_role text;
begin
  foreach v_role in array array['anon','authenticated'] loop
    if not exists (select 1 from pg_roles where rolname = v_role) then continue; end if;
    for r in
      -- Spelled out rather than ::regprocedure: that cast drops the schema when
      -- public is on the search_path, and the message must name the exact object.
      select p.oid as oid,
             format('public.%s(%s)', p.proname, pg_get_function_identity_arguments(p.oid)) as sig
        from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public'
         and p.proname in ('pms_commit_reservation_pricing_internal',
                           'pms_create_reservation_with_pricing_internal',
                           'pms_pricing_snapshot_append_only',
                           'recalculate_reservation_pricing_totals')
    loop
      if has_function_privilege(v_role, r.oid, 'EXECUTE') then
        raise exception 'migration_prerequisite_missing: % may execute % — trusted pricing RPCs must be service-role only (replay 20260731120000 / 20260801120000)', v_role, r.sig;
      end if;
    end loop;
  end loop;
end $$;

commit;
