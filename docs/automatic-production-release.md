# Automatic SQL and production release

## Why SQL was not reliably automatic

The repository only had test CI. `supabase/config.toml` enables migrations for a
linked integration/CLI but does not itself execute them. Vercel's separate Git
deployment could publish application code before SQL was installed.

Production history was inspected read-only on 2026-09-06. Its final migration was
`20260905191951_pos_settlement_ledger_trusted_writer`, while the repository called
it `20260905160000_pos_settlement_ledger_trusted_writer.sql`. The stored statement
was compared with the repository SQL: only the outer `begin;` / `commit;` wrapper
differed. This PR renames the file to the already-applied version, without changing
its SQL or touching the live history. The capability's original provenance string
inside SQL deliberately remains unchanged. Other database environments that used
the old version require a reviewed history reconciliation before using this flow;
the automation will stop on that mismatch instead of reapplying SQL.

## One-time setup before merging

In GitHub → repository Settings → Environments, create `production`.
Allow deployment only from `main`. For fully automatic releases, do not configure
a required human reviewer on that environment. Keep PR review on the branch.

Add these **environment secrets** (never commit values or paste them into chat):

| Name | Source |
| --- | --- |
| `SUPABASE_ACCESS_TOKEN` | Supabase account access token authorized for this project |
| `SUPABASE_DB_PASSWORD` | Production Supabase database password |
| `VERCEL_TOKEN` | Vercel token authorized for the existing project/team |

Add these **environment variables**:

| Name | Source |
| --- | --- |
| `SUPABASE_PROJECT_ID` | Production project's reference in Supabase project settings |
| `VERCEL_ORG_ID` | Existing Vercel team/account ID |
| `VERCEL_PROJECT_ID` | Existing Vercel project ID |

Keep the existing production app variables in Vercel, including
`NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`. The release downloads
the production build configuration and verifies the app's Supabase URL matches
`SUPABASE_PROJECT_ID` before any migration. It also checks Vercel project/team IDs.
Deployment and database administration credentials are stripped from build child
environments. Do not add those credentials to Vercel's app environment.

Use this workflow as the single production migration/deployment writer. If an
independent Supabase GitHub integration has “Deploy to production” enabled, disable
that setting when activating this workflow; do not run two migration writers.
Keep Vercel's production branch set to `main`; `vercel.json` disables only its
independent Git-triggered `main` deployment. PR previews remain enabled, but need
an isolated preview database for SQL changes. This workflow does not provision it.

**Without the secrets/variables, the release fails visibly and the existing live
version stays in place.** The repository connector cannot read or write GitHub
secrets or administer these environment settings. Their presence and the first
live release must be verified by a repository administrator; this PR does not
claim activation merely because its tests passed.

## Every subsequent release

1. Add forward-only, backward-compatible SQL with `supabase migration new NAME`.
   Commit migrations with application changes; do not apply them through SQL Editor.
2. Merge the reviewed PR to `main`.
3. CI runs TypeScript and the full suite against disposable PostgreSQL, plus checks
   the pinned Supabase/Vercel release CLIs without production credentials.
4. The serialized `production` job checks the exact commit is still current main,
   pulls the existing Vercel production settings, verifies targets, and builds.
5. After another current-main check, Supabase links, performs strict `db push
   --dry-run`, then `db push --linked --yes`. Already-recorded versions are skipped
   by Supabase. No automatic repair, reset, include-all, seed, or swallowed errors.
6. The job records migration history, checks main again, then publishes that
   prebuilt artifact with `vercel deploy --prebuilt --prod`.

Main runs are not automatically cancelled while SQL is executing. A shared
production concurrency group prevents overlapping releases. An outdated commit
fails closed before SQL or deployment; the newer main run owns the next release.
A commit can still arrive during a remote operation. Successful migrations must
therefore remain compatible with the currently live app. No automatic down SQL.

## Failure and recovery

- Test/build/configuration failure: no production SQL or application publication.
- History mismatch or SQL failure: no application publication. Inspect the failed
  migration and actual database history; add a forward correction. Never blindly
  use `migration repair` or `--include-all`.
- Deployment failure after SQL: the old application remains live with the new,
  backward-compatible schema. Re-run CI on current main; completed migrations skip.
- Rapid merges or a cancelled pending job: the newest run includes the entire
  migration directory, so it catches up all pending migrations.
- After fixing credentials/configuration: Actions → CI → Run workflow → `main`.
  This repeats the same regression gate; there is no manual SQL bypass.

Inspect the **Migrate SQL and deploy production** job and its summary. A green
test gate alone is not a successful production release. GitHub's existing workflow
notifications report failures; no external notification service is configured.

The first production run is an activation check: verify history has no pending
versions, the release job is green, the Vercel deployment is the expected commit,
and the authenticated PMS opens. No production SQL or deployment was executed as
part of preparing this PR. The separate reception PR #155 remains independent;
merge this automation first after the one-time setup.

## References

- [Supabase automated environments](https://supabase.com/docs/guides/deployment/managing-environments)
- [Supabase db push and migration history](https://supabase.com/docs/reference/cli/supabase-db-push)
- [Vercel branch deployment configuration](https://vercel.com/docs/project-configuration/git-configuration)
- [Vercel prebuilt deployments](https://vercel.com/docs/cli/deploy)
