# Supabase — migrations & deployment

All schema lives in [`migrations/`](./migrations) as timestamped SQL files. They
are written to be **idempotent and ordered**: every file uses `create table if
not exists`, `add column if not exists`, and `drop policy/trigger if exists`
before `create`, so the whole folder can be (re)applied safely.

The supported way to ship schema to production is the **Deploy Supabase
migrations** GitHub Actions workflow described below. Everything else on this
page (local CLI, dashboard SQL editor) is for development and diagnosis.

---

## 1. The deployment workflow

[`.github/workflows/deploy-supabase-migrations.yml`](../.github/workflows/deploy-supabase-migrations.yml)

- **Trigger:** `workflow_dispatch` only. There is deliberately **no** `push`,
  `pull_request` or `schedule` trigger — merging a migration never touches
  production by itself.
- **Branch guard:** the run aborts unless it was started from `refs/heads/main`.
- **Confirmation:** a required `confirmation` input must be exactly `APPLY`.
  Both the branch and the confirmation are checked in the very first step,
  *before* checkout and before any Supabase credential is referenced.
- **Concurrency:** group `supabase-production-migrations`,
  `cancel-in-progress: false` — two migration runs never overlap, and a running
  apply is never cancelled halfway.
- **CLI:** the version pinned in `package-lock.json` (installed with `npm ci`),
  invoked as `npx --no-install supabase`. Never a floating `latest`.
- **Commit:** both jobs check out `github.sha`, so plan and apply are guaranteed
  to be the same code.

### It applies EVERY pending migration

`supabase db push` applies **all** files in `supabase/migrations/` that the
remote project has not recorded yet, in timestamp order — not only the newest
feature's files (for example, not just the three commercial-pricing migrations).
Read the plan output before approving: if older migrations were never applied,
they will be applied too.

### Setup — the `production` GitHub Environment

1. Repository → **Settings → Environments → New environment** → name it exactly
   `production`.
2. Open it → tick **Required reviewers** → add at least one person. This is the
   approval gate that sits between plan and apply.
3. Optionally add a **wait timer**, and under **Deployment branches** restrict to
   `main`.

### Setup — the three required secrets

Add these as **repository secrets** (Settings → Secrets and variables → Actions)
or as environment secrets on `production`:

| Secret | What it is | Where to get it |
| --- | --- | --- |
| `SUPABASE_ACCESS_TOKEN` | Personal access token for the CLI | Supabase dashboard → Account → **Access Tokens** |
| `SUPABASE_PROJECT_REF` | Project reference (the ID in the project URL) | Project Settings → General → **Reference ID** |
| `SUPABASE_DB_PASSWORD` | Database password used to connect | Project Settings → Database (reset it there if unknown) |

The access token and the database password are credentials: they are passed to
the CLI through environment variables, never echoed, and GitHub masks them in
logs. The **project ref** is an identifier (already part of your project URL) and
*is* printed in the run summary so you can confirm which project was targeted.

### Running it

1. **Actions** → **Deploy Supabase migrations** → **Run workflow**.
2. Branch: `main` (anything else is rejected).
3. `confirmation`: type `APPLY`.
4. The **Plan pending migrations** job runs and writes a summary: project ref,
   commit SHA, `migration list` output, dry-run output, and whether the plan
   succeeded.
5. The **Apply pending migrations** job then waits for approval on the
   `production` Environment. Read the plan summary, then approve or reject.
6. On approval the apply job re-links, lists, **re-runs the dry run**, applies,
   lists again, and ends with a final dry run that must report the remote is up
   to date. The summary records the applied commit SHA.

### Why the plan runs before production approval

A reviewer needs to see *what would happen* before authorising a production
write. The plan job is read-only (`migration list` + `db push --dry-run`), so it
is safe to run unattended; the Environment approval is what stands between that
plan and the real `db push`.

The apply job **re-runs the plan itself** immediately before applying. An
approval can sit in the queue for hours and someone else may have changed the
database meanwhile — so the apply never trusts the earlier plan's output.

---

## 2. How Supabase migration history works

The remote project keeps a table, `supabase_migrations.schema_migrations`, listing
the migration **versions** (the timestamp prefix of each filename) it has already
run. `supabase db push` compares that list against `supabase/migrations/` and
applies only what is missing, oldest first.

`supabase migration list --linked` prints both sides:

```
   LOCAL          | REMOTE         | TIME (UTC)
  ----------------|----------------|------------
   20260730120000 | 20260730120000 | ...   ← applied on both
   20260731120000 |                | ...   ← pending: db push will apply it
                  | 20260615093000 | ...   ← on remote only: divergence
```

### When local and remote diverge

| Symptom in `migration list` | What it means |
| --- | --- |
| Version in **LOCAL** only | Normal — pending, `db push` will apply it. |
| Version in **REMOTE** only | The remote ran a migration this repo no longer has (file deleted/renamed, or SQL applied directly in the dashboard). |
| Same version, different file content | The file was **edited after** it was applied. Supabase tracks versions, not content, so `db push` will not re-run it. |

The workflow **stops** on divergence and shows the CLI output. It never repairs
anything automatically, because every repair asserts something about what the
database really contains — and only a human who has looked can assert that.

### Manual diagnosis

```bash
npm run db:migrations:status     # supabase migration list --linked
npm run db:migrations:plan       # supabase db push --linked --dry-run
```

Then, before changing anything:

1. Identify the exact versions that differ.
2. Inspect the real schema (dashboard → Database → Tables / SQL Editor, or
   `\d+ <table>` over psql) and decide, **per version**, whether its changes are
   already present.
3. Read the migration file(s) so you know precisely what "applied" would mean.

### Migration repair — a deliberate recovery step, never a reflex

Only after the inspection above, and only when you are certain of the real state:

```bash
# The schema changes ARE present, but the version is missing from history:
npx supabase migration repair --status applied <version>

# The version is recorded, but its changes are NOT present:
npx supabase migration repair --status reverted <version>
```

`migration repair` edits the **history table only** — it runs no SQL and undoes
nothing. Marking a version `applied` when it is not tells `db push` to skip real
work; marking it `reverted` when it was applied makes `db push` run it again.
Both are recoverable here only because these migrations are idempotent, and
neither replaces looking first.

Never run `supabase db reset` against production — it drops and rebuilds the
database.

---

## 3. Local equivalents

Link once, then use the npm scripts (each is exactly the plain CLI command, so
nothing hidden happens):

```bash
npx supabase link --project-ref <your-project-ref>

npm run db:migrations:status   # what is applied vs pending
npm run db:migrations:plan     # dry run: what WOULD be applied
npm run db:migrations:apply    # actually apply (same command the workflow runs)
```

Export `SUPABASE_ACCESS_TOKEN` and `SUPABASE_DB_PASSWORD` in your shell so the
CLI runs non-interactively, exactly as it does in CI.

### Dashboard fallback

Without the CLI: open the project → **SQL Editor** and run each pending file from
`migrations/` in filename order (oldest first). The `if exists` guards make
re-running safe. Note the dashboard does **not** update `schema_migrations`, so
afterwards `migration list` shows those versions as pending — precisely the
divergence case above, resolved with `migration repair --status applied
<version>`.

---

## 4. After applying

Regenerate typed DB types (optional):

```bash
SUPABASE_PROJECT_ID=<your-project-ref> npm run supabase:types
```

> New hotels are seeded with default master data in app code
> (`server/seed-hotel-defaults.ts`), not via SQL — so no seed migration is
> needed and the workflow never passes `--include-seed`. Existing hotels keep
> whatever data they already have.
