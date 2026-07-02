# AI_STATE

st: stable
phase: done
last: "fixed React #418 hydration errors on /dashboard: time/locale-derived text now renders only after mount"

chg:
- f: components/dashboard/dashboard-screen.tsx
  a: fix
  n: "greeting/date/clock/shift header renders a stable placeholder until mounted; was computed from `now ?? new Date()` so server (UTC) and client text diverged"
- f: components/app-shell.tsx
  a: fix
  n: "top-bar `today` date moved from render-time Intl.format(new Date()) into the clock effect; Node vs Safari ICU/timezone output differed"
- f: lib/defaults/master-data.ts
  a: add
  n: "adds DEFAULT_ROOM_TYPES, DEFAULT_AGE_BANDS, DEFAULT_RATE_PLANS and the AUSTRIA_DEFAULTS country pack + getCountryDefaults(country); AT is the only pack and the fallback until TR is added"
- f: server/seed-hotel-defaults.ts
  a: edit
  n: "seed is now country-aware and row-level idempotent (inserts only missing codes/names per table), so it doubles as a backfill for existing hotels; also seeds room_types, age_bands, rate_plans linked to board types/departments/taxes"
- f: server/actions/hotel.ts
  a: edit
  n: "passes hotel country into seedHotelDefaults on creation"
- f: server/actions/settings.ts
  a: add
  n: "applyCountryDefaultsAction backfills the country pack for the current hotel (Fourès Hotel use case)"
- f: app/(app)/settings/page.tsx
  a: edit
  n: "property section gets a 'load country defaults' card/button"
- f: lib/settings-i18n.ts
  a: edit
  n: "defaultsSeed strings DE/TR (file pattern is DE/TR with DE fallback)"
- f: tests/master-data.test.ts
  a: edit
  n: "guards linkage: rate plan meal_plan ⊆ board type codes, room type capacity sanity, age bands cover 0–99 gap-free, Austria pack shape, country resolution"
- f: tests/demo-readiness.test.ts
  a: edit
  n: "seed guard updated to country-pack architecture (getCountryDefaults + defaults.* usage)"

vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: pass

db:
- "No schema change. reservation statuses stay a fixed server-enforced enum; guest VIP/blacklist stay guest flags; invoice_sequences stay lazily created per hotel/year — none of these need seed rows."
next: ["Add a TURKEY_DEFAULTS pack in lib/defaults/master-data.ts (taxes/currency/timezone) and return it from getCountryDefaults('TR') when Turkey defaults are specified."]
avoid:
- "do not make seedHotelDefaults overwrite existing rows — it must stay insert-missing-only"
- "do not fork seeding logic per country; add packs in getCountryDefaults"
- "do not bypass Supabase Auth/RLS/tenant scoping"
- "final chat: output only `done` for normal success or `devam` when split approval is needed unless the user asks for a report"
