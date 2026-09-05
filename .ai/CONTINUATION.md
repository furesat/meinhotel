st: unstable
phase: active
last: "PR #149: PostgreSQL regression suite green locally (902/902); required gate unchanged."
pr: "149, fix/ci-required-gate-hardening; do not merge or create another branch/PR."
prior_merged: "Branch RESTARTED off origin/main after PR #139 MERGED (occupant context persistence + primary GuestPicker convergence; migration 20260725130000_reservation_occupant_context.sql). The earlier commercial work — merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation', last additive migration 20260724120000_commercial_pricing_core.sql — is untouched."
root_cause:
- "Run 33974476970 job 101328653500 step 8: 902 tests, 896 pass, 6 fail, 0 skip; exited 1 normally, no timeout."
- "First failure: pos_atomic_basket.sql:165 raised folio_idempotency_key_required (PT400) instead of the asserted PT403 — pms_valid_idem_token requires 8..200 chars and the fixture key 'bsk-xrc' is 7."
- "Same 7-char cause in pos_atomic_product_items.sql ('atk-s1' etc.) and quick_posting.sql ('qp-ok-1')."
- "pos_security_integrity.sql:90 raised rpc_role_forbidden: pos_guard_check_write() writes the cash/card payments row with the CALLER's privileges, but public.payments has no authenticated INSERT policy — POS cash/card settlement was broken for EVERY browser role, not only staff."
- "Behind those: RAISE with a bare % in pos_atomic_basket.sql (BASKET12) and a 4-group UUID literal in pos_atomic_product_items.sql:209."
- "docs-consistency 180/186 failed because the previous snapshot dropped the prior_merged line."
chg:
- "Fixture idempotency keys lengthened to satisfy the production 8-char minimum; no assertion relaxed."
- "New migration 20260905160000_pos_settlement_ledger_trusted_writer.sql: the ledger insert moves to an AFTER UPDATE SECURITY DEFINER trigger; enforce_payment_authz accepts only that marked row; payments stays closed to direct authenticated INSERT."
- "BASKET12 uses %% ; the malformed UUID literal is corrected; ci.yml untouched, gate still required."
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "timeout --signal=TERM 20m npx tsx --test --test-concurrency=1 tests/*.test.ts (PostgreSQL 16)"
  r: pass
  n: "902 tests, 902 pass, 0 fail, 0 skipped, exit 0."
next:
- "Confirm the Actions run for the pushed commit: both 'Typecheck and PostgreSQL regression tests' and 'CI required gate'."
- "Owner must apply 20260905160000_pos_settlement_ledger_trusted_writer.sql in the Supabase SQL editor."
avoid:
- "No skip/removal/relaxed assertions, timeout increase, gate weakening, or merge."
