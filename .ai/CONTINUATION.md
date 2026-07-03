st: stable
phase: done
last: "Hotel definition settings — Setup 01 (Hotel Profile), Setup 02 (Default Hotel Settings) and Setup 03 (Varsayılan Otel Ayarları 2, ~200 settings across 21 groups) built as new /settings sections. All persist in hotels.settings.hotelDefinition JSONB and connect to real definitions (departments, revenue codes, room types, agencies, board/rate types, payment methods, currencies). Setup 03 is data-driven from a field catalog that generates both Zod schemas and the UI, all sharing one save action."
chg:
- f: lib/hotel-definition-i18n.ts
  a: add
  n: "DE/EN/TR strings: profile + 9 default groups (typed HotelDefinitionStrings) AND a self-contained Setup03Strings dict (title/subtitle/groups/labels-by-field-key/opts-by-option-value) with getSetup03Strings"
- f: lib/validations/hotel-definition.ts
  a: add
  n: "Setup 01/02 per-group Zod schemas + hotelDefinitionSchemas map; exports sharedFieldHelpers so the Setup-03 catalog reuses trimmed/checkbox/optInt/optionalUuid/etc."
- f: lib/validations/hotel-definition-fields.ts
  a: add
  n: "Setup 03 field catalog SETUP03_CATALOG (21 groups) + FieldType/FieldDef; buildGroupSchema turns a field list into a ZodObject; setup03Schemas + SETUP03_GROUPS. Reference field types (department/revenue/roomType/agency/boardType/rateType/paymentMethod) store definition UUIDs; currency stores a code"
- f: server/actions/hotel-definition.ts
  a: add
  n: "single saveHotelDefinitionGroupAction over allSchemas = {...core, ...setup03}; reads hidden __group, validates, deep-merges into settings.hotelDefinition[group] preserving other keys; sectionFor routes profile→hotel-profile, setup03 groups→hotel-defaults-2, else hotel-defaults; redirects ?section=&open=&message"
- f: components/settings/hotel-definition.tsx
  a: add
  n: "HotelProfileSection (card) + HotelDefaultsSection (9-panel <details> accordion) with connected ref selects"
- f: components/settings/hotel-defaults-2.tsx
  a: add
  n: "HotelDefaults2Section — generic renderer that maps SETUP03_CATALOG to an accordion; one <Field> switch handles toggle/text/number/email/time/date/textarea/currency/select + all ref types"
- f: app/(app)/settings/page.tsx
  a: edit
  n: "added hotel-profile / hotel-defaults / hotel-defaults-2 sections + nav labels; reuses already-loaded departments/revenueCodes/roomTypes/agencies/boardTypes/rateTypes/paymentMethods/currencies; reads ?open param"
- f: tests/hotel-definition.test.ts
  a: add
  n: "DE/EN/TR key parity for both dicts, no empty label, every catalog field has a label, every group has title+schema, every select option translated, catalog-built schema coerces toggles/refs/selects + rejects bad enum/uuid"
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
- "No migration: everything lives in hotels.settings.hotelDefinition (JSONB), same pattern as operational settings + posTheme. Promoting hot profile fields (star_rating, subdomain, lat/lng) to real columns is a later option."
map:
  route: "no route/entry-point change; new sub-sections inside existing /settings"
next:
- "Optional: authenticated QA against a real hotel (save/reload each group in DE/EN/TR). Optional: wire selected defaults into the actual flows that consume them (reservation create → default room type/board/rate/agency; day-end checklist → dayEnd toggles; invoice render → invoiceLines toggles). Add later Eptera screens by extending SETUP03_CATALOG + labels only."
avoid:
- "Do not add per-group server actions — extend the catalog + labels and reuse saveHotelDefinitionGroupAction."
- "Do not overwrite unrelated hotels.settings keys (posTheme, operational flags) — always merge."
- "Keep internal enum/field-key values English; translate only labels/options. Every new catalog field key needs a DE/EN/TR label or the parity test fails."
