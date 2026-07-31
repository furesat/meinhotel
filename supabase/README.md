# Supabase — migrations & deployment

All schema lives in [`migrations/`](./migrations) as timestamped SQL files. They
are written to be **idempotent and ordered**: every file uses `create table if
not exists`, `add column if not exists`, and `drop policy/trigger if exists`
before `create`, so the whole folder can be (re)applied safely.

## Why the GitHub auto-sync didn't run

The Supabase GitHub integration only applies migrations when the repo contains a
valid [`config.toml`](./config.toml). It was missing — it is now added, so the
integration can pick up `supabase/migrations/` on the connected branch.

Note on the **Free plan**: per-PR *preview* databases (Supabase Branching) are a
paid feature. Automatic migration deployment to your **production** database via
the GitHub integration still works on Free once `config.toml` exists and the
project is connected in the dashboard.

## Apply the migrations (pick one)

### Option A — Supabase Dashboard (no tooling, works on Free)
1. Open your project → **SQL Editor**.
2. Run each pending file in `migrations/` **in filename order** (oldest first).
   Already-applied files are safe to re-run thanks to the `if exists` guards.
3. The most recent feature migrations are:
   - `202606210001_rate_engine_invoice_link.sql`
   - `202606210002_folio_pos_ready.sql`
   - `202606210003_pos.sql`
   - `202606210004_master_data_currencies_payment_methods_pos_tables.sql`

### Option B — Supabase CLI (recommended, tracks state)
```bash
supabase link --project-ref <your-project-ref>
supabase db push
```
`db push` records applied files in `supabase_migrations.schema_migrations` and
only runs the pending ones.

### Option C — GitHub integration (automatic, going forward)
Dashboard → **Project Settings → Integrations → GitHub** → connect this repo and
the production branch, with the Supabase directory set to `supabase`. New pushes
then apply pending migrations automatically.

## Manual SQL first, GitHub integration later → the history/schema mismatch

**This bit the pricing stack in production. Read it before pasting SQL into the
SQL editor again.**

The Supabase GitHub integration decides what to run by comparing the files in
`supabase/migrations/` against the rows in `supabase_migrations.schema_migrations`.
That table is the *only* thing it looks at. It never inspects the actual schema.

So when SQL is executed by hand in the SQL editor **before** the integration is
connected, two things become true at once:

* the schema objects **exist** (tables, functions, triggers — whatever was pasted), and
* the migration history **does not record them**.

Turning the integration on afterwards does not reconcile that. It sees an old
high-water mark and, depending on how the connection is set up, either replays
files against objects that already exist or (as happened here) considers the gap
someone else's problem and simply never runs them. Either way the corrections
that later migrations make to *earlier* objects never reach the database.

### What that looked like here

Recorded history ended at `20260722130000`, yet `reservation_pricing` and
`reservation_night_prices` already existed from hand-run DDL. These five files
were therefore never applied:

- `202607230001_reservation_pricing_snapshot.sql`
- `202607230002_reservation_pricing_completion_phase1.sql`
- `20260730120000_reservation_commercial_pricing.sql`
- `20260731120000_reservation_pricing_trusted_commit.sql`
- `20260801120000_pricing_snapshot_append_only.sql`

The damage was not the missing features — it was a **fix that never landed**.
`202607230001` gave `reservation_night_prices` a trigger executing
`touch_reservation_pricing_updated_at()`, and that function assigns
`NEW.updated_by`. `reservation_night_prices` has no `updated_by` column, so every
`UPDATE` on it aborted with:

```
42703  record "new" has no field "updated_by"
```

Posting an accommodation night ends in exactly such an `UPDATE`
(`set posting_status='posted', folio_entry_id=…`), so **every posting rolled back**:
nights stayed `unposted`, every `folio_entry_id` stayed `null`, and "Post full
stay" merely refreshed the page without creating a folio charge.
`20260731120000` already contained the fix — it had just never been applied.

### Inspect the migration history

```sql
-- What Supabase believes has been applied, newest last.
select version, name
  from supabase_migrations.schema_migrations
 order by version;

-- The high-water mark the GitHub integration compares against.
select max(version) as recorded_high_water_mark
  from supabase_migrations.schema_migrations;
```

Compare that list against `ls supabase/migrations/`. Anything present in the repo
and absent from the query is **pending**, no matter what the schema looks like.

To see whether the schema and the history disagree, ask the schema directly:

```sql
-- Objects the "missing" migrations were supposed to create.
select to_regclass('public.reservation_pricing')            as reservation_pricing,
       to_regclass('public.reservation_night_prices')       as night_prices,
       to_regclass('public.reservation_pricing_snapshots')  as snapshots;

-- The trigger that caused the outage: it must point at the NIGHT function.
select t.tgname, p.proname as executes
  from pg_trigger t join pg_proc p on p.oid = t.tgfoid
 where t.tgrelid = 'public.reservation_night_prices'::regclass
   and not t.tgisinternal;
```

A table that exists while its migration is unrecorded is the mismatch.

### Inspect the Supabase deployment log

* **Dashboard → Project Settings → Integrations → GitHub** — each push shows a
  deployment entry with the files it applied and the SQL error that stopped it.
  A run that applied *zero* files while the repo clearly has pending ones is the
  history mismatch, not a no-op.
* **Dashboard → Logs → Postgres** — the actual `ERROR:` lines. The signature of
  this bug is `record "new" has no field "updated_by"` on
  `reservation_night_prices`.
* **GitHub → Actions / the Supabase check on the commit** — the integration
  surfaces failures there too; a red check names the first file that failed.
* CLI equivalent: `supabase migration list --linked` prints local vs remote side
  by side, which is the fastest way to see the gap.

### Why the historical files must be replayed in timestamp order

Do **not** try to hand-write a single "catch-up" script. The files are ordered on
purpose:

1. **Later files correct earlier ones.** `20260731120000` repairs a trigger that
   `202607230001` created. Skipping the earlier file and running only the later
   one leaves a database that never had the object the fix targets; skipping the
   later one leaves the defect in place. Only the full sequence produces the
   intended end state.
2. **Each file asserts its own prerequisites.** They raise
   `migration_prerequisite_missing: <object> — replay <file> first`, so an
   out-of-order attempt fails loudly and names the file to run, instead of
   half-applying.
3. **They are all idempotent.** `create table if not exists`,
   `add column if not exists`, `create or replace function`,
   `drop trigger if exists` before `create trigger`, and guarded
   `alter table … add constraint`. Replaying a file whose objects already exist is
   a no-op — which is exactly what makes replaying the whole range safe on a
   database that was partly built by hand.

Practical recipe for a database in this state:

```bash
# 1. Replay every file the history is missing, oldest first, in the SQL editor
#    or with the CLI. Both are safe: the files are idempotent.
supabase link --project-ref <your-project-ref>
supabase db push            # records each file in schema_migrations as it goes

# 2. Confirm the end state (see below).
```

If you replay by hand in the SQL editor, also insert the version rows so the
history stops lying:

```sql
insert into supabase_migrations.schema_migrations(version)
values ('202607230001'), ('202607230002'), ('20260730120000'),
       ('20260731120000'), ('20260801120000'), ('20260801130000')
on conflict do nothing;
```

### How the verification migration proves the final production state

`20260801130000_verify_pricing_production_deployment.sql` is the checkpoint that
turns *"the history table looks fine"* into *"the schema really is what the code
expects"*. It adds no business objects. It:

1. **repairs** `touch_reservation_night_prices_updated_at()` and its trigger so the
   function only ever touches `updated_at` — the actual production defect, fixed
   even on a database that skipped `20260731120000`;
2. **asserts** that every object the five skipped files were meant to create is
   present — the pricing tables and audit table, `post_reservation_accommodation_night`,
   `post_full_reservation_stay`, the `agreement_status` / `posting_status` columns,
   the commercial columns, `reservation_pricing_snapshots`,
   `pms_commit_reservation_pricing_internal`,
   `pms_create_reservation_with_pricing_internal`, the append-only snapshot
   trigger, and the withdrawal of the browser-callable
   `save_reservation_commercial_pricing`;
3. **asserts** the night-price trigger really executes
   `touch_reservation_night_prices_updated_at` (not the header function) — the one
   check that would have caught the outage;
4. **asserts** `anon` and `authenticated` cannot execute the trusted internal
   pricing RPCs. This one deliberately does *not* self-heal: a stray `EXECUTE`
   grant means the privilege matrix of `20260731120000` / `20260801120000` never
   ran, and silently patching a single grant would hide the rest of that gap.

Every failure raises `migration_prerequisite_missing: <object> — replay <file>
first`, so a half-deployed database refuses the migration and tells you which
historical file to run. Applying it cleanly is therefore positive proof that the
pricing stack in production matches this repository.

It is idempotent: run it as often as you like, including as the last step of
every future deployment.

Regression cover: `tests/pricing-posting-db.test.ts` reproduces the real broken
production state (migrations only up to `202607230002`), asserts the 42703
failure, replays the remaining files and proves posting then creates folio
charges; `supabase/tests/pricing_posting_regression.sql` proves single-night and
full-stay posting, idempotency and full rollback on failure.

## After applying

Regenerate typed DB types (optional):
```bash
SUPABASE_PROJECT_ID=<your-project-ref> npm run supabase:types
```

> Note: new hotels are seeded with default master data in app code
> (`server/seed-hotel-defaults.ts`), not via SQL — so no seed migration is
> needed. Existing hotels keep whatever data they already have.
