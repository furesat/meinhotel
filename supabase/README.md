# Supabase migrations & deployment

All database schema changes live in [`migrations/`](./migrations) as ordered,
timestamped SQL files. Treat that folder and
`supabase_migrations.schema_migrations` as one deployment ledger.

## Normal deployment

Preferred path:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

`db push` applies only pending files and records each version in
`supabase_migrations.schema_migrations`.

For dashboard-only deployment, run pending files in filename order. If SQL is
applied manually, the matching migration-history version must also be reconciled.
Do not leave a database where the schema changed but the history did not.

## Production incident: history/schema drift

On 2026-09-05 the connected production database was verified to have a split
state:

- recorded migration history stopped at `20260722130000`;
- some later pricing DDL already existed because SQL had been pasted manually;
- other later dependencies were absent;
- later corrective migrations therefore had not reached production.

The visible failure was on `reservation_night_prices`. Its touch trigger still
executed `touch_reservation_pricing_updated_at()`. That function assigns
`NEW.updated_by`, but `reservation_night_prices` has no `updated_by` column.
Every night UPDATE could therefore abort with PostgreSQL `42703`:

```text
record "new" has no field "updated_by"
```

Accommodation posting updates a night row after creating the folio movement, so
the transaction rolled back completely. The operator saw what looked like a page
refresh while nights stayed `unposted` and no folio charge survived.

## Canonical catch-up range

The repair was not just five pricing migrations. The production schema and
history had to be reconciled through the complete repository chain after
`20260722130000`:

1. `20260722140000_pos_atomic_basket.sql`
2. `202607230001_reservation_pricing_snapshot.sql`
3. `202607230002_reservation_pricing_completion_phase1.sql`
4. `20260723120000_pos_atomic_basket_accounting_correction.sql`
5. `20260724120000_commercial_pricing_core.sql`
6. `20260725120000_reference_definitions_admin_rls.sql`
7. `20260725130000_reservation_occupant_context.sql`
8. `20260725140000_reservation_occupant_context_hardening.sql`
9. `20260726120000_reservation_occupant_update.sql`
10. `20260730120000_reservation_commercial_pricing.sql`
11. `20260731120000_reservation_pricing_trusted_commit.sql`
12. `20260801120000_pricing_snapshot_append_only.sql`

Production history is now canonical through `20260801120000`.

The next migration, `20260801130000_verify_pricing_production_deployment.sql`, is
part of this PR. Its SQL was executed directly against production and passed, but
its migration-history row is intentionally **not** recorded before this PR is
merged. That keeps the production migration ledger from getting ahead of the
`main` branch. Normal deployment after merge will run the idempotent checkpoint
and record `20260801130000` itself.

## Verification checkpoint

`20260801130000_verify_pricing_production_deployment.sql` is the final checkpoint.
It is forward-only and idempotent. It creates no new business model. It repairs
the known bad night-price touch trigger, then refuses to complete unless the
expected production schema and privilege boundaries exist.

It verifies:

- POS atomic basket capability is at the corrected version;
- commercial pricing core tables exist;
- reference-definition manager-write RLS exists;
- reservation occupant context, hardening and edit RPCs exist;
- pricing/posting tables, status columns and RPCs exist;
- `reservation_pricing_snapshots` and its append-only trigger exist;
- the browser-callable `save_reservation_commercial_pricing` function is gone;
- the night-price trigger executes `touch_reservation_night_prices_updated_at()`;
- `anon` and `authenticated` cannot execute trusted pricing internals.

A missing dependency raises `migration_prerequisite_missing` and names the
historical migration to replay. A deployment is not considered healthy merely
because its history table has a high version. The verification migration itself
must pass.

## Inspect history vs schema

```sql
select version, name
from supabase_migrations.schema_migrations
order by version;
```

Useful schema checks:

```sql
select
  to_regclass('public.reservation_pricing') as reservation_pricing,
  to_regclass('public.reservation_night_prices') as reservation_night_prices,
  to_regclass('public.reservation_pricing_snapshots') as reservation_pricing_snapshots,
  to_regclass('public.reservation_occupants') as reservation_occupants,
  to_regclass('public.agency_contracts') as agency_contracts;

select t.tgname, p.proname as executes
from pg_trigger t
join pg_proc p on p.oid = t.tgfoid
where t.tgrelid = 'public.reservation_night_prices'::regclass
  and not t.tgisinternal;
```

The touch trigger must point to `touch_reservation_night_prices_updated_at`, not
the reservation-pricing header function.

## Rules going forward

1. Never edit a migration that may already have run. Add a new forward-only
   corrective migration.
2. Never paste production DDL without reconciling migration history.
3. Apply missing migrations in filename order. Later files intentionally harden
   and correct earlier objects.
4. A skipped database test is not a pass.
5. Run `20260801130000_verify_pricing_production_deployment.sql` as the final
   deployment check for this incident class.
6. Keep trusted financial/pricing RPCs inaccessible to `anon` and
   `authenticated` unless a migration explicitly documents otherwise.
7. Never record a migration version in production before that migration exists on
   the branch used for deployment.

## Regression coverage

- `tests/pricing-posting-db.test.ts` reproduces the `42703` posting failure on the
  historical broken trigger and proves posting works after catch-up.
- `supabase/tests/pricing_posting_regression.sql` covers single-night/full-stay
  posting, idempotency and transaction rollback.
- `tests/production-migration-chain.test.ts` pins the full dependency sentinels so
  the verification migration cannot silently shrink back to a partial check.

After schema changes, regenerate Supabase types when the CLI/project connection
is available:

```bash
SUPABASE_PROJECT_ID=<project-ref> npm run supabase:types
```
