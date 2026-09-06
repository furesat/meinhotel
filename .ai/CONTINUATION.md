st: stable
phase: done
last: "Contextual reception product charges based on latest main eac7c342 after merged PRs #151–153. Draft PR #154 open; never merge."
prior_merged: "Branch RESTARTED off origin/main after PR #139 MERGED (occupant context persistence + primary GuestPicker convergence; migration 20260725130000_reservation_occupant_context.sql). The earlier commercial work — merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation', last additive migration 20260724120000_commercial_pricing_core.sql — is untouched."
chg:
- "Sticky F2 charge / F3 payment / F4 invoice controls in guest account; native details expansion and focus."
- "Same-context product posting reuses authenticated schema and transaction RPC, with exact-payload retries and pending lock."
- "Five new DOM tests; dialog coverage extended; audit follow-up preserves Claude's money/folio changes."
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
  n: "0 errors; existing command-palette dependency warning."
- c: "npm run build"
  r: pass
- c: "node --import tsx --test --test-concurrency=1 tests/*.test.ts"
  r: pass
  n: "945 tests: 862 passed, 83 DB-dependent skipped locally. Real PostgreSQL CI pending."
risk:
- "Authenticated Windows/native-dialog visual acceptance remains manual."
- "Closing/reloading loses the local operation intent; check folio before a new charge after an uncertain response."
- "Existing capped signed folio sum is not a complete total; see audit next priorities."
next:
- "Verify required PostgreSQL CI on Draft PR #154; do not merge."
avoid:
- "No production mutation, new SQL, weakened authorization, accounting, idempotency or test gates."
