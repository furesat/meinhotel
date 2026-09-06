st: stable
phase: done
last: "Front desk daily queue + contextual account implemented from main ff5f5cb (PR #150 merged). Draft PR #151 open; never merge."
prior_merged: "Branch RESTARTED off origin/main after PR #139 MERGED (occupant context persistence + primary GuestPicker convergence; migration 20260725130000_reservation_occupant_context.sql). The earlier commercial work — merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation', last additive migration 20260724120000_commercial_pricing_core.sql — is untouched."
chg:
- "Reception date boundary includes today departures and overdue checked-in guests; default dense searchable daily desk."
- "Account drawer reads canonical checkout balance, invoices, linked payments and unbilled preview; retains safe financial actions and roles."
- "F3/F4 contextual dialog focus, safe status return paths, payment invalidation, stable request key and pending form lock."
- "17-operation audit and before/after estimates in docs/front-office-ux-audit.md; new pure/DOM tests."
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
  n: "0 errors; existing command-palette hook dependency warning."
- c: "npm run build"
  r: pass
- c: "node --import tsx --test --test-concurrency=1 tests/*.test.ts"
  r: pass
  n: "919 tests: 836 passed, 0 failed, 83 DB-dependent skipped locally; not a PostgreSQL pass."
- c: "local disposable PostgreSQL 16 startup"
  r: blocked
  n: "Environment denies chown/runuser; use unchanged GitHub PostgreSQL CI gate. No production database used."
risk:
- "Unbilled folio/draft totals differ from canonical issued-invoice balance. Shown separately, desk checkout conservatively requires review. Domain reconciliation remains next priority."
- "Counts are code-derived estimates. Authenticated Windows browser acceptance at 1366x768 and 1920x1080 remains manual."
next:
- "See PR #151 checks for real PostgreSQL CI result; authenticated Windows acceptance remains next."
avoid:
- "No merge, production mutation, RLS/permission/accounting/VAT/fiscal/idempotency weakening or regression test skips."
