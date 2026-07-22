-- ═══════════════════════════════════════════════════════════════════════════
-- POS DEFINITIONS admin RLS — owner/manager-only writes on pos_outlets/pos_tables
-- ═══════════════════════════════════════════════════════════════════════════
-- POS outlets and tables are administrative master data now edited exclusively
-- in Settings → POS Definitions. The original policies (202606210003_pos.sql /
-- 202606210004_...) granted `for all` to ANY hotel member (is_hotel_member),
-- so a non-manager could write these rows. This migration replaces those broad
-- policies with a split model:
--
--   • SELECT  → every hotel member (is_hotel_member) — the /bar-pos terminal and
--               the Quick Posting page read these rows, so read access is kept.
--   • INSERT/UPDATE/DELETE → owner or manager only, via the existing
--               public.has_hotel_role(hotel_id, array['owner','manager']) helper.
--
-- Additive, idempotent and PG-version-safe. Applied MANUALLY in the Supabase SQL
-- editor. NEVER applied to production as part of testing.
-- ═══════════════════════════════════════════════════════════════════════════

begin;

-- Refuse to run out of order.
do $$
begin
  if to_regclass('public.pos_outlets') is null then
    raise exception 'migration_prerequisite_missing: pos_outlets — apply 202606210003_pos.sql first';
  end if;
  if to_regclass('public.pos_tables') is null then
    raise exception 'migration_prerequisite_missing: pos_tables — apply 202606210004_master_data_currencies_payment_methods_pos_tables.sql first';
  end if;
  if to_regprocedure('public.has_hotel_role(uuid, text[])') is null then
    raise exception 'migration_prerequisite_missing: has_hotel_role — apply 20260720142531_front_office_role_authorization.sql first';
  end if;
  if to_regprocedure('public.is_hotel_member(uuid)') is null then
    raise exception 'migration_prerequisite_missing: is_hotel_member';
  end if;
end $$;

-- ── pos_outlets ─────────────────────────────────────────────────────────────
alter table public.pos_outlets enable row level security;
-- Remove the broad "any member may write" policy AND any prior split policies
-- (idempotent re-run).
drop policy if exists "hotel members manage pos outlets" on public.pos_outlets;
drop policy if exists "pos outlets read for members" on public.pos_outlets;
drop policy if exists "pos outlets insert managers" on public.pos_outlets;
drop policy if exists "pos outlets update managers" on public.pos_outlets;
drop policy if exists "pos outlets delete managers" on public.pos_outlets;

create policy "pos outlets read for members" on public.pos_outlets
  for select using (public.is_hotel_member(hotel_id));
create policy "pos outlets insert managers" on public.pos_outlets
  for insert with check (public.has_hotel_role(hotel_id, array['owner','manager']));
create policy "pos outlets update managers" on public.pos_outlets
  for update using (public.has_hotel_role(hotel_id, array['owner','manager']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager']));
create policy "pos outlets delete managers" on public.pos_outlets
  for delete using (public.has_hotel_role(hotel_id, array['owner','manager']));

-- ── pos_tables ──────────────────────────────────────────────────────────────
alter table public.pos_tables enable row level security;
drop policy if exists "hotel members manage pos tables" on public.pos_tables;
drop policy if exists "pos tables read for members" on public.pos_tables;
drop policy if exists "pos tables insert managers" on public.pos_tables;
drop policy if exists "pos tables update managers" on public.pos_tables;
drop policy if exists "pos tables delete managers" on public.pos_tables;

create policy "pos tables read for members" on public.pos_tables
  for select using (public.is_hotel_member(hotel_id));
create policy "pos tables insert managers" on public.pos_tables
  for insert with check (public.has_hotel_role(hotel_id, array['owner','manager']));
create policy "pos tables update managers" on public.pos_tables
  for update using (public.has_hotel_role(hotel_id, array['owner','manager']))
  with check (public.has_hotel_role(hotel_id, array['owner','manager']));
create policy "pos tables delete managers" on public.pos_tables
  for delete using (public.has_hotel_role(hotel_id, array['owner','manager']));

commit;
