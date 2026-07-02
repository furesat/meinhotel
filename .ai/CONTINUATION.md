# AI_STATE

st: stable
phase: done
last: "country dropdown with auto-applied country defaults on save, plus owner-gated add-member-by-email with extended role catalog"

chg:
- f: lib/countries.ts
  a: add
  n: "ISO 3166-1 alpha-2 code list + getCountryOptions(language) localized via Intl.DisplayNames; server-side only (client Intl output differs per browser → hydration risk)"
- f: app/(app)/settings/page.tsx
  a: edit
  n: "property country is a localized dropdown; Team section gains add-member-by-email form and extended role options with localized labels"
- f: components/create-hotel-form.tsx
  a: edit
  n: "country free-text input replaced with localized country dropdown"
- f: server/actions/settings.ts
  a: edit
  n: "updatePropertySettingsAction now auto-applies the saved country's default pack (insert-missing-only); new addMemberByEmailAction calls add_hotel_member_by_email RPC, owner-gated"
- f: lib/validations/settings.ts
  a: edit
  n: "country validated as ISO alpha-2; MEMBER_ROLES catalog (owner/manager/front_office/housekeeping/accounting/staff); memberAddSchema"
- f: supabase/migrations/202607020001_team_roles_member_add.sql
  a: add
  n: "extends hotel_members role check to the wider catalog; SECURITY DEFINER add_hotel_member_by_email(hotel,email,role) — owner-only, target user must already be registered, upserts membership"
- f: lib/settings-i18n.ts
  a: edit
  n: "team add/permissions strings and role labels DE/TR"
- f: tests/team-and-countries.test.ts
  a: add
  n: "guards country list/options, migration security posture, role catalog alignment, owner gating in action layer"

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
- "New migration 202607020001 must be applied to Supabase before the team add form works; role update cast in settings.ts notes regenerating types via npm run supabase:types."
auth:
- "Member insertion only via SECURITY DEFINER add_hotel_member_by_email (owner-checked, auth.uid()); no client INSERT policy added on hotel_members. Role enforcement today: owner gates settings/team; other roles operational. Fine-grained per-role permissions are a later phase."
next: ["If per-role permissions are requested, gate specific server actions on MEMBER_ROLES instead of the owner/non-owner split.", "TURKEY_DEFAULTS pack in getCountryDefaults('TR') when Turkish tax rates are provided."]
avoid:
- "do not add INSERT policies on hotel_members for authenticated clients"
- "do not compute Intl country names in client components (hydration mismatch)"
- "do not make seedHotelDefaults overwrite existing rows — insert-missing-only"
- "final chat: output only `done` for normal success or `devam` when split approval is needed unless the user asks for a report"
