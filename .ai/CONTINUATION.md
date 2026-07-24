st: stable
phase: split
last: "PR #137 (feat(pricing): add agency-contract commercial pricing foundation) review round 5 / Part A: contract-status CHECK now matches the state machine (draft/archived may omit a price code), invoice line totals are range-checked in numeric before any narrowing cast, reservation-invoice creation is operation-idempotent on the canonical pms_txn_idem_claim/_complete registry (replay + conflict + concurrent collapse + bulk batch child keys), strict header allow-list with a hotel-currency policy, negative lines confined to accommodation, zero_price_approved_by FK to auth.users, and documentation drift corrected + machine-checked. Prior round 4: bulk invoice path moved onto the atomic RPC (no orphan draft, retryable), the RPC now validates every submitted item and recomputes line_gross_cents server-side, zero-price approval is server-stamped from auth.uid()/clock_timestamp(), contract status changes go through a canonical audited transition trigger (exactly one audit row per change), the audit helper's misleading service_role grant is removed (wrapper-only), and a structural regression test discovers every reservation-invoice path. DB suite CP1..CP20 + upgrade harness green on real PG16. Prior round 3: audit made internal/non-forgeable (entity+reservation validation, owner/manager, trusted approve_agency_contract wrapper), agency-profile default_contract FK + agency-match trigger, approved/active contracts require a price code, age_bands + seed_rate_demo_data locked down, authorized zero-price (reason/approver/approved_at + clearing trigger + 0-amount check), decimal-exact convertCents (no float pass-through), real rate-plan candidate trace, typed child-band error, agency_contract_scopes consumed fail-closed by the resolver, and transactional invoice creation via create_reservation_invoice_atomic. DB suite CP1..CP17 + upgrade harness green on real PG16."
chg:
- f: docs/adr-001-commercial-price-code.md
  a: add
  n: "ADR: evolve rate_plans into the Price Code/Rate Code entity; no competing rate_codes table"
- f: docs/commercial-pricing-architecture.md + docs/commercial-pricing-data-map.md + docs/commercial-pricing-acceptance.md
  a: add
  n: "architecture (commercial chain + trusted write boundary), data map (tables/backfills), acceptance matrix with honest per-criterion state"
- f: lib/reservation-pricing/child-ages.ts
  a: add
  n: "deriveReservationChildAges: occupant age_at_checkin -> DOB vs check-in -> explicit -> configured fallback; reports unknownCount; never invents an age"
- f: server/actions/reservation-pricing.ts
  a: fix
  n: "automatic pricing builds real child inputs from occupants and blocks confirmation on unknown ages (translated); validates nightly payload before the RPC"
- f: server/actions/invoices.ts
  a: fix
  n: "invoice rate-engine fallback derives child ages; returns null (static base) when ages unknown instead of pricing zero children"
- f: lib/commercial-pricing/errors.ts
  a: add
  n: "typed CommercialPricingError with TR/DE/EN messages; safeCommercialMessage never echoes raw SQL"
- f: lib/commercial-pricing/validate-nights.ts
  a: add
  n: "hardened nightly-payload validator (array/object/keys/dates/cents/duplicate/missing/source/arithmetic)"
- f: lib/commercial-pricing/{types,resolver,child-matrix,currency,night-calc}.ts
  a: add
  n: "deterministic resolver: candidate ladder + ranking + equal-priority conflict; ordinal child matrix; occupancy scenarios; exchange policy; end-to-end quote + explainable trace"
- f: lib/auth/permissions.ts
  a: edit
  n: "canonical matrix gains rates.*/contract.*/agency.*/reservation.reprice/reservation.pricing_post/pricing.audit_read"
- f: supabase/migrations/20260724120000_commercial_pricing_core.sql
  a: add
  n: "ADDITIVE: rate_plan_groups, rate_plans commercial columns, rate_plan_agencies m2m + backfill + one-default-per-agency, agency_commercial_profiles, agency_contracts (+scopes/rules), contract_rate_periods, contract_child_price_rules, commercial_pricing_audit; same-hotel composite FKs; role-aware fail-closed RLS; append-only audit"
- f: supabase/tests/commercial_pricing.sql + tests/commercial-pricing-db.test.ts
  a: add
  n: "CP1..CP9 DB assertions (install/composite-FK/RLS/tenant/backfill/default-unique/checks/audit); Node runner skips without PMS_TEST_DATABASE_URL"
- f: tests/{child-ages,commercial-pricing-validate,commercial-resolver,commercial-pricing-migration}.test.ts
  a: add
  n: "13 + 13 + 28 + 1 pure/source-text tests"
- f: tests/pos-atomic-basket.test.ts
  a: edit
  n: "relax brittle 'correction is the newest migration file' to 'forward-only after its original' so later additive migrations are allowed"
migrations:
- "20260724120000_commercial_pricing_core.sql (additive; owner applies manually in Supabase SQL editor)"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
  n: "568 pass / 0 fail / 65 skipped (DB-integration suites skip without PMS_TEST_DATABASE_URL)"
- c: "npm run build"
  r: pass
- c: "git diff --check"
  r: pass
- c: "real PostgreSQL 16: bootstrap + all migrations + seed + supabase/tests/commercial_pricing.sql"
  r: pass
  n: "CP1..CP9 all PASS; migration re-applied 3x (idempotent), no data duplicated; run via Node harness with PMS_TEST_DATABASE_URL too (1 pass)"
next:
- "Phase 4 pricing_adjustment_rules (discounts/supplements/packages + scopes + compatibility)"
- "Phase 5 pricing_policies (cancellation/option/payment) + stop_sale_rules"
- "Phase 6.4 wire a trusted server RPC that reloads commercial data, runs calculateCommercialQuote, and persists a snapshot bound to source ids/versions/fingerprint/resolver version"
- "Phase 7 reservation integration: agency-driven defaults, commercial fields, atomic create-with-pricing, rebuilt Pricing tab (nightly commercial grid)"
- "Phase 8 repricing impact + date reconciliation; Phase 9 posted-folio-first invoice reconciliation deepening"
- "Phase 10 commercial pricing admin UX (price codes/contracts/periods/child matrix/agencies)"
- "Phase 12 audit timeline UI; Phase 13 capability/readiness gate; Phase 14 full TR/DE/EN across new UI"
- "Phase 15 remaining browser/component acceptance tests + more DB cases (overlap/date-change/replay)"
avoid:
- "Do NOT modify already-merged migrations; only additive migrations."
- "Do NOT let a reservation manual override mutate agency/price-code/contract config."
- "Do NOT add a competing rate_codes table (see ADR-001) — reservations use rate_plan_id only."
- "Do NOT claim the whole commercial system is complete — UI (7,10), policies (4,5), repricing (8) and the trusted save RPC (6.4) are not built yet."
- "Do NOT let agency-private plans leak into public/B2C search (resolver planHasAnyAgencyLink + b2c_visible backfill)."
risk:
- "Blocking automatic pricing on unknown child ages is intentional and will require receptionists to enter child ages before auto-confirming (safe: never underprices)."
- "New commercial tables are accessed untyped ((from('x' as never) as any)); do not regenerate types."
db_target:
- "project ref kfyollhoxqgdbseptnjg (name: meinhotel, eu-west-1, PG 17.6, ACTIVE_HEALTHY) — the ONLY project on the account; holds real data (1 hotel, 2 reservations, 3 guests, 5 rate plans, 0 invoices) and backs the deployed app, so treat it as the live/production project."
- "connection: Supabase MCP (apply_migration / execute_sql) as role postgres (non-superuser). No direct psql, no CLI, no DB URL available in this environment."
db_migration_status:
- "local files 54 | recorded applied 49 | missing 5 | remote-only 0 | divergent 0 | duplicate version prefixes 0"
- "APPLIED in this task: 20260722120000_pos_definitions_admin_rls, 20260722130000_pos_atomic_product_items (both verified; recorded under their TRUE repo versions because apply_migration auto-timestamps)."
- "STILL UNAPPLIED (apply in EXACTLY this order): 20260722140000_pos_atomic_basket.sql, 202607230001_reservation_pricing_snapshot.sql, 202607230002_reservation_pricing_completion_phase1.sql, 20260723120000_pos_atomic_basket_accounting_correction.sql, 20260724120000_commercial_pricing_core.sql"
- "The full 47->54 upgrade path was dry-run end-to-end on disposable PostgreSQL with seeded data: all 7 apply cleanly and idempotently. Remote had NO partial/divergent objects from any of them."
- "Resume note: the only transport is pasting each file verbatim into Supabase apply_migration (no psql/CLI/URL here), so the remaining 5 need either another session or the owner running them in the Supabase SQL editor in the order above. After each, set schema_migrations.version to the file's own prefix."
pr: "Branch claude/agency-contract-commercial-pricing-miosfo; PR #137 'feat(pricing): add agency-contract commercial pricing foundation' — foundation slice, not the whole 15-phase system."
