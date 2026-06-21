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

## After applying

Regenerate typed DB types (optional):
```bash
SUPABASE_PROJECT_ID=<your-project-ref> npm run supabase:types
```

> Note: new hotels are seeded with default master data in app code
> (`server/seed-hotel-defaults.ts`), not via SQL — so no seed migration is
> needed. Existing hotels keep whatever data they already have.
