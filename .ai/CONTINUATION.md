st: stable
phase: complete
last: "PR #149 MERGED (c1b3070). PostgreSQL regression suite is the CI gate; POS settlement ledger defect fixed in code AND applied to production Supabase."
pr: "149 merged; branch fix/ci-required-gate-hardening can be deleted. Start new work from origin/main."
prior_merged: "Branch RESTARTED off origin/main after PR #139 MERGED (occupant context persistence + primary GuestPicker convergence; migration 20260725130000_reservation_occupant_context.sql). The earlier commercial work — merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation', last additive migration 20260724120000_commercial_pricing_core.sql — is untouched."
root_cause:
- "Run 33974476970 step 8: 902 tests, 896 pass, 6 fail. Four distinct causes, none of them the gate."
- "pms_valid_idem_token requires 8..200 chars; fixture keys 'bsk-xrc'/'atk-s1'/'qp-ok-1' were 6-7 chars, so PT400 fired before the asserted PT403/PT422 could."
- "REAL PRODUCTION DEFECT: pos_guard_check_write() inserted the cash/card ledger row from a BEFORE UPDATE trigger running with the CALLER's privileges, but public.payments has RLS on with NO authenticated INSERT policy. POS cash/card settlement was broken for EVERY browser role (staff hit rpc_role_forbidden first; all others hit RLS)."
- "RAISE with a bare % in BASKET12; a 4-group UUID literal in pos_atomic_product_items.sql."
- "docs-consistency 180/186 failed because a prior snapshot dropped the prior_merged line."
chg:
- "Fixture idempotency keys lengthened to the production minimum; no assertion relaxed, no test skipped."
- "Migration 20260905160000_pos_settlement_ledger_trusted_writer.sql: ledger insert moved to pos_settlement_write_ledger(), an AFTER UPDATE SECURITY DEFINER trigger owned by postgres. enforce_payment_authz() accepts only that marked row. public.payments stays closed to direct authenticated INSERT."
- "pos_guard_check_write() stays INVOKER so its current_user room-settlement control keeps working."
- "ci.yml untouched: the PostgreSQL suite remains the CI required gate."
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "timeout --signal=TERM 20m npx tsx --test --test-concurrency=1 tests/*.test.ts (PostgreSQL 16)"
  r: pass
  n: "902 tests, 902 pass, 0 fail, 0 skipped, exit 0."
- c: "Supabase production migration + rolled-back smoke test"
  r: pass
  n: "capability v3; cash settlement writes exactly 1 ledger row; re-settle blocked (pos_check_not_open); forged marker + direct INSERT still refused by RLS; advisors unchanged (82 WARN/2 INFO, no new finding)."
prod_db:
- "kfyollhoxqgdbseptnjg: 20260905160000 applied. application_capabilities.pos_security_integrity = 3."
- "public.pos_settlement_write_ledger() exists, SECURITY DEFINER, owner postgres, search_path=public,pg_temp, EXECUTE revoked from anon/authenticated."
known_limits:
- "main is NOT protected. This session cannot configure branch protection or rulesets: the GitHub MCP server exposes no protection/ruleset tool, and direct REST returns 403 'GitHub access is not enabled for this session'. Requires the repo owner in the GitHub UI (Settings -> Rules -> Rulesets, or Settings -> Branches), requiring the check named exactly 'CI required gate'."
next:
- "Owner: make 'CI required gate' a required status check for main."
- "Resume feature work (booking-engine roadmap) from origin/main."
avoid:
- "No skip/removal/relaxed assertions, no timeout increase, no gate weakening."
