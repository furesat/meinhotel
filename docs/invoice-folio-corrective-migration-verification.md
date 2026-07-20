# Invoice / Folio corrective migration — owner verification

Corrective migration: **`supabase/migrations/20260719133927_invoice_folio_reconciliation_corrections.sql`**

This document explains why the corrective migration exists and how to verify it on a
**disposable** PostgreSQL database before you apply it in the Supabase SQL editor. It
uses no real credentials and never touches the production project.

## 1. Purpose

The corrective migration is an **additive** follow-up to
`202607170008_invoice_folio_reconciliation.sql`. It re-establishes the correct
invoice/folio reconciliation state and never rewrites financial history:

- Composite folio tenant foreign keys → restrictive **NO ACTION** delete behaviour
  (drops the incorrect composite `ON DELETE SET NULL` from the original 170008).
- `checkout_reservation` → `PT443 checkout_balance_due` now carries the authoritative
  open balance (cents) in `DETAIL`.
- `issue_invoice` → rejects non-invoice documents (`PT409` / `DETAIL = not_an_invoice`),
  supports standalone invoices (`reservation_id is null`) via initialized scalar
  stay-snapshot variables, and maps only the hotel-scoped idempotency-key unique
  violation to `PT431` (re-raising anything else).
- `create_credit_note` → rejects a legacy issued invoice whose frozen snapshot is
  incomplete (`legacy_invoice_snapshot_missing` / `PT422`) **before** consuming a
  number, and resolves unique violations by constraint name (never a raw `23505`).

It begins with an integrity **preflight** that aborts with `PT450`
(`invoice_folio_integrity_repair_required`) if any cross-hotel folio link exists, so a
corrupt tenant relationship can never be silently "repaired" during deploy.

## 2. Why the original 170008 was restored instead of edited

`202607170008_invoice_folio_reconciliation.sql` was already merged (PR #123, merge
commit `02d86b4`) and may already be deployed. Its constraints are created with
`IF NOT EXISTS` guards, so **editing it in place would not upgrade a database that
already ran it** — the composite constraints would already exist (with the wrong
`ON DELETE SET NULL`) and the guarded `add constraint` would be skipped.

Therefore 170008 is restored byte-for-byte to its merge-commit contents and the fixes
live only in the new corrective migration, which explicitly **drops and recreates** the
composite constraints. This works for both an already-upgraded database and a clean
install (the corrective migration sorts after 170008 by filename).

## 3. Disposable database setup (example)

Use a throwaway PostgreSQL 16/17 database (local, Docker, or a CI service). Example
with a local socket cluster:

```bash
export PMS_TEST_DATABASE_URL='postgresql:///pms_test'   # a DISPOSABLE database
```

The test harness (`supabase/tests/harness/bootstrap.sql` + `seed.sql`) provides the
Supabase-like `auth` schema, roles and seed rows.

## 4. Path A — upgrade from the original merged 170008

Simulates a database that already ran the original 170008, then applies the corrective
migration.

```bash
# 1. bootstrap + every migration THROUGH the original 170008 (skip the corrective file)
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" -f supabase/tests/harness/bootstrap.sql
for f in $(ls supabase/migrations/*.sql | sort); do
  case "$f" in *20260719133927_*) continue;; esac   # stop before the corrective migration
  psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" -f "$f"
done
```

Confirm the **original (incorrect)** composite FK state — invoice/payment composite FKs
carry `ON DELETE SET NULL` (`confdeltype = n`):

```sql
select conname, confdeltype, pg_get_constraintdef(oid)
from pg_constraint
where conname in (
  'folio_entries_hotel_invoice_fkey',
  'folio_entries_hotel_payment_fkey',
  'folio_entries_hotel_reservation_fkey'
)
order by conname;
```

Expected before correction:

| conname                                | confdeltype | note                    |
| -------------------------------------- | ----------- | ----------------------- |
| `folio_entries_hotel_invoice_fkey`     | `n`         | `... ON DELETE SET NULL` |
| `folio_entries_hotel_payment_fkey`     | `n`         | `... ON DELETE SET NULL` |
| `folio_entries_hotel_reservation_fkey` | `a`         | (no `ON DELETE`)         |

Apply the corrective migration and re-check:

```bash
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" \
  -f supabase/migrations/20260719133927_invoice_folio_reconciliation_corrections.sql
```

Expected after correction:

| foreign key                                    | confdeltype | meaning     |
| ---------------------------------------------- | ----------- | ----------- |
| composite `folio_entries_hotel_invoice_fkey`   | `a`         | NO ACTION   |
| composite `folio_entries_hotel_payment_fkey`   | `a`         | NO ACTION   |
| composite `folio_entries_hotel_reservation_fkey` | `a`       | NO ACTION   |
| single-column `folio_entries_invoice_id_fkey`  | `n`         | SET NULL    |
| single-column `folio_entries_payment_id_fkey`  | `n`         | SET NULL    |

No composite FK definition may contain `ON DELETE SET NULL`. The single-column
invoice/payment FKs must still contain it — they remain responsible for nulling **only**
the linked id when a parent row is deleted.

Then run the SQL proof (after applying the harness grants + seed):

```bash
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" -f supabase/tests/invoice_folio.sql
```

Expect `ALL INVOICE FOLIO DO-BLOCK TESTS COMPLETED` and the `I1..I8` PASS notices.

## 5. Path B — clean installation

```bash
# fresh disposable database, apply EVERY migration in filename order
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" -f supabase/tests/harness/bootstrap.sql
for f in $(ls supabase/migrations/*.sql | sort); do
  psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" -f "$f"
done
```

Expected migration count: **38** (the 37 historical migrations + the corrective one).

Grants + seed, then the SQL proof and the full test suite:

```bash
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" \
  -c "grant all on all tables in schema public to anon, authenticated, service_role;
      grant all on all sequences in schema public to anon, authenticated, service_role;"
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" -f supabase/tests/harness/seed.sql
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" -f supabase/tests/invoice_folio.sql
PMS_TEST_DATABASE_URL="$PMS_TEST_DATABASE_URL" npm test
```

## 6. Second-execution idempotency check

Run the corrective migration a **second** time and confirm nothing drifts:

```bash
psql -v ON_ERROR_STOP=1 "$PMS_TEST_DATABASE_URL" \
  -f supabase/migrations/20260719133927_invoice_folio_reconciliation_corrections.sql
```

Expected: it exits successfully; the composite FK definitions are unchanged; the
`issue_invoice`, `create_credit_note` and `checkout_reservation` signatures are
unchanged; no duplicate constraints, triggers, indexes or policies are created; data is
unchanged.

## 7. Static checks

```bash
npm run typecheck
npm run lint
npm run build
git diff --check
```

## 8. Production execution order (owner applies manually after review)

> Do **not** apply anything to production automatically. Apply migrations in the
> Supabase SQL editor after review, in the order below.

- If production currently has migrations only through `202607170007`:
  1. Apply `202607170008_invoice_folio_reconciliation.sql`.
  2. Apply `20260719133927_invoice_folio_reconciliation_corrections.sql`.
- If production already has the original merged `202607170008`:
  1. Apply only `20260719133927_invoice_folio_reconciliation_corrections.sql`.

Do **not** reapply `202607170005`, `202607170006` or `202607170007`. Do **not** modify
migration history manually. No environment-variable changes are required.

## 9. Interpreting failures / rollback

Every migration is wrapped in a single transaction, so any failure rolls the whole
migration back — the database is never left half-applied.

- **`PT450 invoice_folio_integrity_repair_required: <ids>`** — the preflight found a
  cross-hotel folio link. This is intentional: the corrective migration will not repair
  or delete financial data. Investigate the listed `folio_entries` ids and correct the
  underlying tenant relationship deliberately (a separate, reviewed data fix), then
  re-run the migration.
- **A composite FK `add constraint` fails on a foreign-key violation** — same root
  cause as above (cross-hotel data); the preflight should have caught it first. Do not
  weaken the constraint; fix the data.
- Any other error rolls back with a normal PostgreSQL message; nothing is committed.

This document describes verification against a disposable database only. **The
production Supabase database has not been modified.**
