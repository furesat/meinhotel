-- ═══════════════════════════════════════════════════════════════════════════
-- REFERENCE DEFINITIONS admin RLS — owner/manager-only writes on the master
-- definition tables surfaced by the contextual-reference system.
-- ═══════════════════════════════════════════════════════════════════════════
-- The original definition migrations (202606200007_phase_9_definitions.sql,
-- 202607030002_reservation_classification.sql, the department-groups /
-- tax-rates / payment-methods migrations) granted INSERT/UPDATE/DELETE to ANY
-- hotel member (is_hotel_member). That let front_office / accounting /
-- housekeeping / staff author master definitions directly through PostgREST.
--
-- The contextual editors AND the Settings adapters now enforce an owner/manager
-- management policy in the application (server/reference-management/service.ts),
-- but hiding UI is never authorization. This migration makes the DATABASE agree:
--
--   • SELECT  → every hotel member (is_hotel_member) — reservation/POS/booking
--               surfaces read these rows, so read access is unchanged.
--   • INSERT/UPDATE/DELETE → owner or manager only, via the canonical
--               public.has_hotel_role(hotel_id, array['owner','manager']) helper.
--
-- This matches the precedent set for pos_outlets / pos_tables in
-- 20260722120000_pos_definitions_admin_rls.sql. Cross-hotel writes remain
-- impossible because has_hotel_role scopes to the caller's membership.
--
-- Forward-only and additive. Does NOT edit any historical migration. Idempotent
-- (re-running drops+recreates the same policies). PG-version-safe. Applied
-- MANUALLY in the Supabase SQL editor. NEVER applied to production as part of
-- testing.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

do $$
declare
  t text;
  -- The 13 definition tables that use the "<t>_{select,insert,update,delete}_member"
  -- policy convention (phase_9 + reservation_classification + department_groups).
  convention_tables text[] := array[
    'board_types','rate_types','departments','revenue_codes','agencies','channels',
    'markets','segment_groups','segments','source_codes','reasons','cancellation_rules',
    'department_groups'
  ];
begin
  if to_regprocedure('public.has_hotel_role(uuid, text[])') is null then
    raise exception 'migration_prerequisite_missing: has_hotel_role — apply 20260720142531_front_office_role_authorization.sql first';
  end if;
  if to_regprocedure('public.is_hotel_member(uuid)') is null then
    raise exception 'migration_prerequisite_missing: is_hotel_member';
  end if;

  foreach t in array convention_tables loop
    if to_regclass(format('public.%I', t)) is null then
      continue; -- partial install: skip a table that was never created
    end if;
    execute format('alter table public.%I enable row level security', t);

    -- Read stays open to every member (recreate to be certain it exists).
    execute format('drop policy if exists "%s_select_member" on public.%I', t, t);
    execute format('create policy "%s_select_member" on public.%I for select to authenticated using (public.is_hotel_member(hotel_id))', t, t);

    -- Remove the broad member write policies AND my split policies (idempotent).
    execute format('drop policy if exists "%s_insert_member" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_member" on public.%I', t, t);
    execute format('drop policy if exists "%s_delete_member" on public.%I', t, t);
    execute format('drop policy if exists "%s_insert_mgr" on public.%I', t, t);
    execute format('drop policy if exists "%s_update_mgr" on public.%I', t, t);
    execute format('drop policy if exists "%s_delete_mgr" on public.%I', t, t);

    -- owner/manager-only writes.
    execute format($f$create policy "%s_insert_mgr" on public.%I for insert to authenticated with check (public.has_hotel_role(hotel_id, array['owner','manager']))$f$, t, t);
    execute format($f$create policy "%s_update_mgr" on public.%I for update to authenticated using (public.has_hotel_role(hotel_id, array['owner','manager'])) with check (public.has_hotel_role(hotel_id, array['owner','manager']))$f$, t, t);
    execute format($f$create policy "%s_delete_mgr" on public.%I for delete to authenticated using (public.has_hotel_role(hotel_id, array['owner','manager']))$f$, t, t);
  end loop;
end $$;

-- ── tax_rates — original policy names differ ("members can … tax rates") ──────
do $$
begin
  if to_regclass('public.tax_rates') is not null then
    alter table public.tax_rates enable row level security;
    drop policy if exists "members can insert tax rates" on public.tax_rates;
    drop policy if exists "members can update tax rates" on public.tax_rates;
    drop policy if exists "members can delete tax rates" on public.tax_rates;
    drop policy if exists "tax_rates_insert_mgr" on public.tax_rates;
    drop policy if exists "tax_rates_update_mgr" on public.tax_rates;
    drop policy if exists "tax_rates_delete_mgr" on public.tax_rates;
    -- Keep the existing "members can select tax rates" read policy as-is.
    create policy "tax_rates_insert_mgr" on public.tax_rates for insert to authenticated
      with check (public.has_hotel_role(hotel_id, array['owner','manager']));
    create policy "tax_rates_update_mgr" on public.tax_rates for update to authenticated
      using (public.has_hotel_role(hotel_id, array['owner','manager']))
      with check (public.has_hotel_role(hotel_id, array['owner','manager']));
    create policy "tax_rates_delete_mgr" on public.tax_rates for delete to authenticated
      using (public.has_hotel_role(hotel_id, array['owner','manager']));
  end if;
end $$;

-- ── payment_methods — original was a single "for all" member policy ──────────
do $$
begin
  if to_regclass('public.payment_methods') is not null then
    alter table public.payment_methods enable row level security;
    drop policy if exists "hotel members manage payment methods" on public.payment_methods;
    drop policy if exists "payment_methods_select_member" on public.payment_methods;
    drop policy if exists "payment_methods_insert_mgr" on public.payment_methods;
    drop policy if exists "payment_methods_update_mgr" on public.payment_methods;
    drop policy if exists "payment_methods_delete_mgr" on public.payment_methods;
    -- Read for every member (the reservation/payment forms select these).
    create policy "payment_methods_select_member" on public.payment_methods for select to authenticated
      using (public.is_hotel_member(hotel_id));
    create policy "payment_methods_insert_mgr" on public.payment_methods for insert to authenticated
      with check (public.has_hotel_role(hotel_id, array['owner','manager']));
    create policy "payment_methods_update_mgr" on public.payment_methods for update to authenticated
      using (public.has_hotel_role(hotel_id, array['owner','manager']))
      with check (public.has_hotel_role(hotel_id, array['owner','manager']));
    create policy "payment_methods_delete_mgr" on public.payment_methods for delete to authenticated
      using (public.has_hotel_role(hotel_id, array['owner','manager']));
  end if;
end $$;

commit;
