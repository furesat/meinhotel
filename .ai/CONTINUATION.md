st: stable
phase: done
last: "Reservation classification & rules master data (markets, segment groups, segments, source codes, reasons, cancellation & option rules) added as 6 collapsible /settings sections, connected to Setup 03 reservation defaults (resDefMarket/resDefSegment/resDefSource now reference the real tables). Also addressed PR #105 review: decimal step on percent/rate fields, DB-level same-hotel guard for department/segment group FKs. On PR #105 branch."
chg:
- f: supabase/migrations/202607030002_reservation_classification.sql
  a: add
  n: "markets, segment_groups, segments (composite FK (hotel_id,segment_group_id)->segment_groups(hotel_id,id) ON DELETE SET NULL (col)), source_codes (category check), reasons (reason_type check aligned to reservation reason toggles), cancellation_rules (penalty_type/value/days). RLS+triggers+indexes via shared DO loop."
- f: supabase/migrations/202607030001_department_groups_and_definition_fields.sql
  a: edit
  n: "review fix: department_groups +unique(hotel_id,id); departments group FK made composite (hotel_id,department_group_id)->department_groups(hotel_id,id) ON DELETE SET NULL (department_group_id) so a department can only reference a group in its own hotel"
- f: lib/validations/settings.ts
  a: edit
  n: "market/segmentGroup/segment/sourceCode/reason/cancellationRule schemas (+updates); SOURCE_CATEGORIES/REASON_TYPES/PENALTY_TYPES enums; optionalNumber helper"
- f: server/actions/settings.ts
  a: edit
  n: "18 CRUD actions for the 6 tables via generic insert/update/deleteOrDeactivate; DefinitionSection extended"
- f: app/(app)/settings/page.tsx
  a: edit
  n: "6 collapsible sections (Markets/SegmentGroups/Segments/SourceCodes/Reasons/CancellationRules) + nav + parallel loaders; passes markets/segments/sources to Setup 03 renderer; review fix: step=\"any\" on tax2/tax3/exchange_rate/commission_percent/rate_percent + Field gained step prop"
- f: lib/settings-i18n.ts
  a: edit
  n: "DE/TR section + field labels + enums (sourceCategories/reasonTypes/penaltyTypes)"
- f: lib/validations/hotel-definition-fields.ts + lib/hotel-definition-i18n.ts + components/settings/hotel-defaults-2.tsx
  a: edit
  n: "FieldType +market/segment/source ref types; resDefSegment->segment, resDefSource->source, +resDefMarket(market) in reservationDefaults; DE/EN/TR resDefMarket label; renderer RefData +markets/segments/sources + switch cases"
- f: tests/reservation-classification.test.ts
  a: add
  n: "schema coercion/enum/uuid coverage + asserts Setup 03 reservationDefaults uses market/segment/source ref types and resDefMarket has DE/EN/TR labels"
vfy:
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm test"
  r: pass
- c: "npm run build"
  r: pass
db:
- "Apply migrations 202607030001 (amended) + 202607030002 before saving against a real DB. Composite FKs use PG15 'ON DELETE SET NULL (col)' syntax (Supabase is PG15+). Tables accessed untyped (as any) — no generated-type regen needed."
next:
- "Reasons/cancellation-rules are defined + typed to match the reservation toggles (reason_type ∈ cancellation/room_change/upgrade/downgrade/late_checkout/early_checkout/no_show/queue/discount; use-cancel-rules-table -> cancellation_rules). Enforcing them at reservation time lands with the reservation-card / booking phase. Consider seeding a small default market/segment/source/reason set in the country pack."
avoid:
- "Keep new FK columns nullable so ON DELETE SET NULL (col) is valid; composite FK target needs the unique(hotel_id,id)."
- "Reservation default market/segment/source store UUIDs referencing markets/segments/source_codes — keep those ref types in the Setup 03 renderer's RefData."
- "Do not touch branding/logo again (done); do not rework unrelated definition pages."