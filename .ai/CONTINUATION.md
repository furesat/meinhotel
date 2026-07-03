st: stable
phase: active
last: "Setup 01 (Hotel Profile / Grundeinstellungen) + Setup 02 (Default Hotel Settings / Varsayılan Otel Ayarları) built as two new /settings sections, persisted in hotels.settings.hotelDefinition JSONB, connected to existing departments/revenue codes/room types/agencies/currencies. Setup 03 (Varsayılan Otel Ayarları 2) is the next phase — see below."
chg:
- f: lib/hotel-definition-i18n.ts
  a: add
  n: "DE/EN/TR strings for the profile + 9 default-settings groups (departments/general/online/notification/accounting/promotionAlerts/theme/sms/portal); DE is source of truth, EN/TR typed against it"
- f: lib/validations/hotel-definition.ts
  a: add
  n: "per-group Zod schemas + hotelDefinitionSchemas map + HOTEL_DEFINITION_GROUPS; optInt/optFloat null-empty helpers, optionalCurrency/Time/Date/Color/Json; enums OWNERSHIP_TYPES/KBS_MODES/BOARD_SPLIT_METHODS/DOOR_CARD_TYPES/PORTAL_VISIBILITY"
- f: server/actions/hotel-definition.ts
  a: add
  n: "single saveHotelDefinitionGroupAction reads hidden __group, validates via the schema map, deep-merges into settings.hotelDefinition[group] preserving posTheme/operations/other groups; redirects with ?section=&open=&message"
- f: components/settings/hotel-definition.tsx
  a: add
  n: "HotelProfileSection (card) + HotelDefaultsSection (native <details> accordion of 9 groups); connected selects for departments/revenue/room types/agencies/currency; server components only"
- f: app/(app)/settings/page.tsx
  a: edit
  n: "added hotel-profile + hotel-defaults sections + nav labels (labelSection now takes hd); reads ?open param; reuses already-loaded departments/revenueCodes/roomTypes/agencies/currencies"
- f: tests/hotel-definition.test.ts
  a: add
  n: "DE/EN/TR key parity, no empty label, group/schema coverage, number-coercion + null-empty + enum rejection + theme JSON validity"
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
- "No migration: all new fields live in hotels.settings.hotelDefinition (JSONB), same pattern as operational settings + posTheme. Promoting hot fields (star_rating, subdomain, lat/lng) to real columns is a later option."
next:
- "Setup 03 (Varsayılan Otel Ayarları 2): ~20 sub-sections, ~200 mostly-boolean settings — reservation required fields, default reservation, other reservation rules, reports, empty-room list, other ops, department settings 2 (comp/banquet/upsell/early-in/late-out/bonus/exchange-diff/park/credit-card/unused-cards/prepaid-transfer/bank-commission), guest settings, forecast, day-end, integrations (IPTV/door/AC/PayTV/signature), online-checkin/guest-app, contactless facilities, group hotel, call center, housekeeping, task mgmt, accounting/invoice (invoice line settings, city ledger, stock, account codes, front-office exchange). Build DATA-DRIVEN: field catalog {key,type,group,options,ref} → generic renderer + generic schema builder that plug into the SAME saveHotelDefinitionGroupAction. Reuse ref selects (department/revenue/room type/agency/currency). Add all keys to hotel-definition-i18n (DE/EN/TR) and extend the parity test."
avoid:
- "Do not add per-group server actions — extend the schema map + field catalog and reuse saveHotelDefinitionGroupAction."
- "Do not overwrite unrelated hotels.settings keys (posTheme, operational flags) — always merge."
- "Keep internal enum values English; translate only labels."
