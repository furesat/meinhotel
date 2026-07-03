st: stable
phase: done
last: "Setup 04/05/06 — Departman Tanımları, Departman Grup Tanımları, Gelir Kodu Tanımları. New department_groups master table + Eptera-parity fields on departments and revenue_codes, all editable in /settings and connected (department → group + default revenue code; revenue code → department + tax). Builds on merged main (PR #104)."
chg:
- f: supabase/migrations/202607030001_department_groups_and_definition_fields.sql
  a: add
  n: "department_groups table (RLS + updated_at trigger, unique(hotel_id,name)); departments +department_group_id FK (on delete set null) + invoice_name/account_code/extra_code/department_group2/food+beverage_warehouse/pos_display_order/bkm_id + 7 pos/service toggles; revenue_codes +extra_code/tax2_percent/tax3_percent/accommodation_tax/discount_allowed(default true)/cash_register_type/revenue_main_group/invoice_revenue_group/tax_exemption_code. All nullable/defaulted — existing + seeded rows keep working."
- f: lib/validations/settings.ts
  a: edit
  n: "departmentGroupSchema(+update); departmentSchema/revenueCodeSchema extended with the new fields; added optionalPercent/optionalInt helpers"
- f: server/actions/settings.ts
  a: edit
  n: "createDepartmentGroupAction/update/delete; department + revenue-code action key lists extended (departmentKeys/revenueCodeKeys); BOOLEAN_DEFINITION_KEYS set drives checkbox parsing in valuesFor; DefinitionSection adds 'department-groups'"
- f: app/(app)/settings/page.tsx
  a: edit
  n: "new 'department-groups' section + nav label; loads department_groups; Departments form gains group select + all Eptera fields; new DepartmentGroups component; RevenueCodes form gains tax2/tax3/extra/main-group/invoice-group/cash-register/exemption + accommodation_tax/discount_allowed toggles"
- f: lib/settings-i18n.ts
  a: edit
  n: "DE/TR labels for all new department/revenue fields + sections.departmentGroups (en falls back to de via getSettingsStrings)"
- f: tests/definition-fields.test.ts
  a: add
  n: "department group name required; department coerces order/toggles/nulls + rejects non-uuid group link; revenue code tax2/tax3 bounds + exemption + discount flag"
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
- "Migration must be applied (supabase db push / migration) before these fields save against a real DB. departments/revenue_codes/department_groups are accessed untyped (as any) so no generated-type regen is needed; app typecheck/build already green."
next:
- "Optional: seed a default department-group set in the country pack + link seeded departments (only affects fresh hotels). Optional: consume new fields downstream (POS display order → POS ordering; printer_service/cloud_printer → KDS/printer routing; revenue tax2/tax3 → folio tax calc; discount_allowed → block discounts on that revenue). Continue Eptera definition screens (currencies detail, agencies parity, room types, etc.) with the same table+form pattern."
avoid:
- "New department/revenue columns must stay nullable/defaulted — never NOT NULL without default (breaks existing + seeded rows)."
- "Keep department_group_id ON DELETE SET NULL so deleting a group unlinks departments instead of failing."
- "Add new boolean form fields to BOOLEAN_DEFINITION_KEYS in server/actions/settings.ts or they parse as text."