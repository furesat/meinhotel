# Commercial Pricing Data Map

Status: **living document**. Last: 2026-07-24. Money = integer cents; stay
semantics = `[check_in, check_out)`; every row carries `hotel_id` + RLS via
`public.is_hotel_member(hotel_id)`. Composite same-hotel FKs use
`(hotel_id, x_id) REFERENCES t(hotel_id, id)` against a `unique (hotel_id, id)`
target, mirroring `202607040001_reservation_classification_links.sql`.

## A. Existing tables reused (evolved)

| Table | Role | Change in this PR |
|---|---|---|
| `rate_plans` | **Price Code / Rate Code** | + commercial columns (group, commercial name, currency, price source, commission, tax behaviour, child age boundaries, exchange policy, visibility, markup, config version). Additive/nullable. **Canonical columns are reused, not duplicated:** refundability stays `is_refundable`, and the board/rate links stay `board_type_id` / `rate_type_id` — no `refundable`, `default_board_type_id` or `default_rate_type_id` alias exists (ADR-001). |
| `agencies` | Commercial partner | unchanged; extended by `agency_commercial_profiles` satellite. |
| `rate_calendar` | Hotel daily rates | unchanged (price source `hotel_daily`). |
| `age_bands` | Age classification | reused by resolver + contract child matrix. |
| `child_pricing_rules` | Plan child pricing | reused by rate engine (hotel-daily source). |
| `occupancy_pricing_rules` | Plan occupancy | reused. |
| `tax_rules`, `promotion_rules` | Tax/promo | reused. |
| `reservations` | Consumer | already has `rate_plan_id`, `agency_id`, `board_type_id`, `rate_type_id`, `market_id`, `segment_id`, `source_id`. + commercial columns added in Phase 7 (voucher, contract_id, payer, pricing_currency, exchange behaviour, manual_price_active, discount_active, pricing_note). |
| `reservation_pricing` / `reservation_night_prices` | Frozen snapshot ledger | source-config binding columns added in Phase 6/7. |

## B. New tables (this PR — migration `20260724120000_commercial_pricing_core.sql`)

### `rate_plan_groups`
`id, hotel_id, code, name, description, active, sort_order, parent_group_id`
(composite same-hotel self-FK), `created_at, updated_at`.
`unique (hotel_id, code)`, `unique (hotel_id, id)`.

### `rate_plans` (added columns)
`group_id` (composite → rate_plan_groups), `commercial_name`, `currency`,
`price_source` (`hotel_daily|contract_daily|derived`),
`is_online_only`, `b2c_visible`, `b2b_visible`,
`channel_visibility jsonb`, `commission_type` (`percent|fixed|none`),
`commission_value`, `commission_included`, `max_commission_cents`,
`tax_included`, `tax_add_behavior`, `accommodation_component`,
`default_market_id`, `default_segment_id`,
`infant_max_age`, `small_child_max_age`, `older_child_max_age`,
`children_sorted_by_age`, `markup_percent`, `markup_fixed_cents`,
`exchange_rate_type` (`booking_date|check_in_date|business_date|fixed`),
`fixed_exchange_rate`, `commercial_notes`, `config_version`, `updated_at`.

### `rate_plan_agencies` (M2M)
`id, hotel_id, rate_plan_id, agency_id` (both composite same-hotel FKs),
`is_default, priority, valid_from, valid_to, active, created_at, updated_at`.
`unique (hotel_id, rate_plan_id, agency_id)`; partial unique index enforcing at
most one **active** `is_default` price code per agency — created *after* the
backfill so the upgrade can never violate it. **Backfill:** every existing
`rate_plans.agency_id` becomes a link row. An agency with exactly ONE legacy
plan gets that plan as its default; an agency with SEVERAL legacy plans gets all
of them as **non-default** plus a `backfill_default_conflict` audit row, so the
owner chooses — the migration never picks a default arbitrarily.

### `agency_commercial_profiles` (1:1 satellite of `agencies`)
`agency_id` PK (composite → agencies), `hotel_id`, defaults: `default_rate_plan_id`,
`default_contract_id`, `default_room_type_id`, `default_board_type_id`,
`default_rate_type_id`, `default_market_id`, `default_segment_id`,
`default_source_id`, `default_nationality`, `default_reservation_status`,
`default_payer` (`guest|agency|company`), `default_payment_type`,
`default_currency`, `default_check_in_time`, `default_check_out_time`,
`manual_price_default`, `child_defaults jsonb`; accounting: `agency_group`,
`sales_rep`, `stop_sale_email`, `invoice_contact`, `invoice_frequency`,
`invoice_payment_day`, `payment_policy`, `free_accommodation_policy`,
`open_account_active`, `credit_limit_cents`, `total_risk_limit_cents`,
`upper_risk_limit_cents`, `commission_percent`, `commission_included`,
`quota_warning_mode`, `default_allotment_ref`, `active`, `notes`,
`created_at, updated_at`.

### `agency_contracts`
`id, hotel_id, agency_id` (composite), `contract_code`, `contract_name`,
`contract_rate_plan_id` (composite → rate_plans), `rate_type_id`,
`default_board_type_id`, `default_room_type_id`, `currency`, `market_id`,
`nationality`, `stay_start, stay_end, sales_start, sales_end`,
`status` (`draft|approved|active|inactive|archived`), `priority`,
`commission_type`, `commission_value`, `commission_included`,
`max_commission_cents`, `tax_included`, `vat_included`, `fixed_price`,
`transaction_date`, `notes`, `version`, `created_by, updated_by`,
`created_at, updated_at`. `unique (hotel_id, contract_code)`,
`unique (hotel_id, id)`.

### `agency_contract_scopes`
Normalized applicability rows: `id, hotel_id, contract_id` (composite),
`scope_type` (`market|nationality|room_type|board|rate_type|source|agency`),
`ref_id uuid`, `ref_text text`, `include boolean`, plus numeric constraint rows
folded into contract columns (min/max persons, min/max stay, min/max advance,
release days, weekday masks, CTA/CTD/stop-sell). Weekday masks + numeric
constraints live on `agency_contracts` too (see contract rules columns).

### `contract_rate_periods`
`id, hotel_id, contract_id` (composite), `rate_plan_id`, `room_type_id`,
`board_type_id`, `market_id`, `nationality`, `sales_start, sales_end`,
`stay_start, stay_end`, `currency`, `priority`, `base_occupancy`,
`single_cents, double_cents, triple_cents, quad_cents`,
`extra_bed_cents, extra_adult_cents` (all **nullable**: NULL = not configured,
which is distinct from a real 0), `allow_zero_price`, `zero_price_reason`,
`zero_price_approved_by` (FK → `auth.users`), `zero_price_approved_at`,
`is_fixed`, `approval_status` (`draft|approved|active|archived`; only
approved/active are selectable for automatic pricing), `source`, `version`,
`notes`, `created_at, updated_at`. A real 0 amount requires an owner/manager
approval that the database stamps itself.

### `contract_child_price_rules` (ordinal + age-band matrix)
`id, hotel_id, contract_id` (composite), `rate_plan_id`, `room_type_id`,
`board_type_id`, `age_band_id`, `child_ordinal_from, child_ordinal_to`
(1..N; NULL = any), `single_adult_context boolean`,
`pricing_kind` (`free|fixed|percent_of_base|percent_of_adult|meal_only`),
`value_cents`, `percentage`, `applies_per` (`night|stay`),
`board_included boolean`, `priority`, `active`, `created_at, updated_at`.

### `commercial_pricing_audit` (append-only)
`id, hotel_id, entity_type, entity_id, reservation_id, action, old_values jsonb,
new_values jsonb, affected_dates jsonb, financial_diff_cents, reason, user_id,
correlation_key, created_at`. **No** insert/update/delete policy at all: rows are
written only by the SECURITY DEFINER `record_commercial_pricing_audit()` (wrapper-
only, stamps `user_id = auth.uid()`, validates entity/reservation against the
hotel). Read is restricted to owner/manager/accounting.

## C. Backfills

- `rate_plans.agency_id` → `rate_plan_agencies` link rows (idempotent, guarded
  by `not exists`); default granted only when the agency has exactly one legacy
  plan, otherwise a `backfill_default_conflict` audit row is recorded.
- Existing `rate_plans` rows get `currency = coalesce(currency, hotel currency)`
  and `price_source = 'hotel_daily'` so they keep pricing off `rate_calendar`.
- Existing generic (no-agency) plans keep `b2c_visible = true` so booking engine
  + Google keep working; agency-linked plans default `b2c_visible = false`.

## D. Deferred to later phases (documented, not yet migrated)

- `pricing_adjustment_rules` (+ scopes + compatibility) — Phase 4.
- `pricing_policies` (cancellation/option/payment) + `stop_sale_rules` — Phase 5.
- reservation commercial columns + snapshot source-binding columns — Phase 7/6.4
  (partially: audit + resolver already reference them by name).

## E. Cross-tenant + money invariants

- Every commercial FK that crosses tables is a same-hotel composite FK.
- Every money column is `integer` cents with a `>= 0` (or signed for audit diff)
  check; percentages are `numeric(6,3)`; exchange rate is `numeric(18,8)`.
- RLS `select` = `is_hotel_member`; `insert/update/delete` = role-aware
  `has_hotel_role(hotel_id, array['owner','manager'])`. **This hardening is
  already included in this PR**, and it also replaces the previous broad
  any-member write policies on the pre-existing rate tables (`rate_plans`,
  `rate_calendar`, `child_pricing_rules`, `occupancy_pricing_rules`,
  `promotion_rules`, `tax_rules`, `age_bands`). `seed_rate_demo_data` no longer
  has `authenticated` EXECUTE.
