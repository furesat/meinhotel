st: stable
phase: active
last: "Completion pass from main 58a0cd0 after merged #154: all-date search, complete account snapshot, contextual invoices and guided settlement. Draft PR/checks pending; never merge."
prior_merged: "Branch RESTARTED off origin/main after PR #139 MERGED (occupant context persistence + primary GuestPicker convergence; migration 20260725130000_reservation_occupant_context.sql). The earlier commercial work — merged PR #137 'feat(pricing): add agency-contract commercial pricing foundation', last additive migration 20260724120000_commercial_pricing_core.sql — is untouched."
chg:
- "Read-only reception search/account RPCs with RLS/session and finance-role checks. Migration must precede app deployment."
- "All-date paged search with response/scope invalidation; complete signed folio aggregation separate from preview."
- "Inline invoice review/recipient save/authorized issue, unsaved-recipient guard, safe reception return paths."
- "Guided account closure and major-unit invoice line editors; existing financial transactions unchanged."
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
  n: "Existing command-palette dependency warning only."
- c: "npm run build"
  r: pass
- c: "full local test suite"
  r: pass
  n: "Final counts and real PostgreSQL outcome recorded in Draft PR checks; DB-dependent cases skipped locally."
db:
- "202609070001_reception_read_models.sql adds read-only RPCs; apply through normal migration process before app deployment. No production DB mutation performed."
risk:
- "Authenticated Windows/native-dialog visual acceptance unavailable in this environment; remains manual."
- "Settlement explains unbilled extras; it does not add an automatic ledger-to-invoice posting mechanism."
next:
- "Verify required PostgreSQL CI on the Draft PR and update its results. Do not merge."
avoid:
- "No weakening of RLS, permissions, invoice/VAT/fiscalization/idempotency or reservation state rules."
