# AI_STATE

st: stable
phase: split
last: "phase 1 rebuilt `/pos` as a protected standalone luxury Hotel Bar POS terminal UI and hid normal PMS chrome on POS routes"

chg:
- f: app/(app)/pos/page.tsx
  a: edit
  n: "loads active hotel/user, PMS products, open POS checks/items, POS tables and in-house reservations; maps them into a standalone Aurora-style Bar POS screen with safe demo fallback only when live POS/menu data is missing"
- f: components/pos/bar-pos-shell.tsx
  a: add
  n: "premium dark/gold touchscreen POS shell with internal sidebar, top bar, order grid, active order, table map, room charge, payment/receipt, reports/stock/settings and product detail sections"
- f: components/pos/bar-pos-types.ts
  a: add
  n: "typed adapter contract between PMS data and the standalone POS UI"
- f: components/pos/bar-pos-utils.ts
  a: add
  n: "money formatting and order total helpers for the POS UI"
- f: components/app-shell.tsx
  a: edit
  n: "keeps `/pos` protected by the `(app)` layout but bypasses normal PMS sidebar/header chrome so the POS feels like a dedicated terminal"
- f: .ai/MAP.md
  a: docs
  n: "records `/pos` standalone shell behavior and new POS view adapter files"

seo:
- "/pos is protected and marked noindex; sitemap unchanged and still only indexes /login"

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
- "Phase 2: wire touchscreen actions inside the new shell to existing POS server actions/open check flows without regressing optimistic check editing."
- "Phase 3: add backend menu metadata for images, modifiers, allergens, recipes, stock levels, printers/devices, discounts, tips and split payments instead of UI-only fallback fields."
- "Phase 4: run visual QA in a browser at 1440x1080 and capture screenshots when browser tooling is available."
avoid:
- "do not add /pos to sitemap; it is a protected operational route"
- "do not bypass RLS or active hotel scoping for POS orders/items/room charges"
- "payments/invoices/room-charge settlement must remain confirmation-first"
