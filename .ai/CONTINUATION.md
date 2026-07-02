# AI_STATE

st: stable
phase: done
last: "fixed Bar POS PR review blockers and removed fabricated production POS data"

chg:
- f: app/(app)/pos/page.tsx
  a: fix
  n: "removed hardcoded fallback menu/orders/tables/KPIs; loads active outlet; keeps products/checks/tables scoped to active hotel; maps item description fallback and stored line gross/tax data"
- f: components/pos/bar-pos-shell.tsx
  a: fix
  n: "category filtering no longer duplicates products; product taps submit to addPosItemFromProductAction when an open check exists; open-check, void and cash settlement controls call existing POS server actions; report/stock fake signals replaced with empty states"
- f: components/pos/bar-pos-types.ts
  a: edit
  n: "order item adapter now carries lineGrossCents/taxRate and Bar POS data carries language/outlet id"
- f: components/pos/bar-pos-utils.ts
  a: fix
  n: "order totals are gross POS totals with derived tax and no invented service/discount"
- f: components/app-shell.tsx
  a: fix
  n: "only exact /pos bypasses PMS chrome; /pos/checks/[id] keeps legacy shell"

seo:
- "/pos remains protected and noindex; no public/indexable route changed"

map:
- ".ai/MAP.md unchanged because route structure/entry points did not change"

vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: pass
  n: "passes with existing Supabase Edge Runtime warning from middleware import trace"

next:
- "Move remaining standalone Bar POS shell labels into a complete DE/EN/TR dictionary slice before broad localization rollout."
- "Wire +/-/remove quantity controls in the standalone shell to quick POS item actions or link them clearly to /pos/checks/[id]."
- "Add real backend fields for product images/modifiers/allergens/recipe stock/printers/devices/tips/split payments instead of UI-only unavailable states."

avoid:
- "do not show invented prices, products, table occupancy, stock warnings, trends or sales KPIs in production"
- "do not add /pos to sitemap; it is a protected operational route"
- "do not bypass RLS or active hotel scoping for POS orders/items/room charges"
- "payments/invoices/room-charge settlement must remain confirmation-first"
