st: unstable
phase: active
last: "PR #149: fixed CI fixture setup against the POS security guards; PostgreSQL CI verification pending."
pr: "149, fix/ci-required-gate-hardening; do not merge or create another branch/PR."
root_cause:
- "Run 33967561425 step 8: 902 tests, 894 pass, 8 fail, 0 skip; exited 1 normally, no timeout."
- "First failure: pms-reservation-integration.test.ts POS room settlement fixture had no auth.uid(), raising pos_forbidden."
- "Other failures: missing POS fixture actors, non-hex UUIDs in two SQL fixtures, and security product fixture omitted canonical price_gross_cents."
chg:
- "Fixture actors are transaction-local; settled checks follow the real payment lifecycle; outlet rejection scenarios retain unavailable/cross-hotel state."
- "UUID fixture guard and all existing assertions retained; ci.yml unchanged."
vfy:
- c: "npm ci"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "node --import tsx --test tests/uuid-fixtures.test.ts"
  r: pass
- c: "git diff --check"
  r: pass
- c: "Full PostgreSQL suite"
  r: pending
  n: "Local environment denies user mapping/ptrace/socket operations; use this PR's disposable PostgreSQL 16 Actions service for real DB verification."
next:
- "Follow the new Actions run; inspect any failures and fix them until both required checks succeed."
avoid:
- "No skip/removal/relaxed assertions, timeout increase, gate weakening, production DB changes or merge."
