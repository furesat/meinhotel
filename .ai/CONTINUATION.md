st: stable
phase: done
last: "Full start-to-end audit of the hotel-definition / classification work (Setup 01–06 + reservation classification). No app bugs found (typecheck/lint/161 tests/build all green; data paths, i18n parity and Setup-03 wiring verified). Fixed one real robustness gap: the same-hotel composite FKs used Postgres-15-only ON DELETE SET NULL (col) syntax, which would fail the manual migration on older Postgres. Now plain composite FKs (default NO ACTION) — same-hotel guard kept, works on all Postgres versions; deleting an in-use group is caught by deleteOrDeactivateDefinition and deactivates it instead."
chg:
- f: supabase/migrations/202607030001_department_groups_and_definition_fields.sql
  a: fix
  n: "departments→department_groups composite FK: dropped ON DELETE SET NULL (department_group_id) → default NO ACTION (version-independent)"
- f: supabase/migrations/202607030002_reservation_classification.sql
  a: fix
  n: "segments→segment_groups composite FK: dropped ON DELETE SET NULL (segment_group_id) → default NO ACTION"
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
- "Apply migrations 202607030001 + 202607030002 in Supabase (order matters; both idempotent). FKs now work on any Postgres version — no PG15 requirement."
audit-notes:
- "No bugs: formString returns '' so empty numerics → null (no coerce-to-0); Setup-03 field keys globally unique (no duplicate id collisions); refs object passes all 11 lists incl. markets/segments/sources; nav labels + all 6 classification sections wired; DE/EN/TR settings parity enforced + tested."
- "By design (not bugs): classification tables + reservation-default market/segment/source dropdowns are empty until the user adds records (offered seeding as optional next step); reasons/cancellation-rules are typed to match the reservation toggles but enforced at reservation time in the booking phase; Rooms/Team sections kept their existing compact layout (not collapsed)."
seed:
- "Classification defaults now seeded via the country pack: DEFAULT_MARKETS/SEGMENT_GROUPS/SEGMENTS/SOURCE_CODES/REASONS/CANCELLATION_RULES in lib/defaults/master-data.ts, applied in seedHotelDefaults (best-effort trySync; segments linked to groups by name). Runs on hotel create, property save and the 'apply country defaults' button — so backfills existing hotels too once migrations are applied."
next:
- "Pricing tables (Standart Pansiyon Fiyatları / Paket Grubu) or room-supporting defs (bed type / view / location / room-type groups)."
avoid:
- "Do not reintroduce ON DELETE SET NULL (col) — keep FKs version-independent."
- "Keep new definition columns nullable/defaulted; composite FK target needs unique(hotel_id,id)."