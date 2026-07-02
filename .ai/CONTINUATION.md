# AI_STATE

st: stable
phase: done
last: "made standalone Bar POS operations fast and no-redirect for add, close, void and room-charge transfer"

chg:
- f: server/actions/pos.ts
  a: add
  n: "quickOpenPosCheck, quickSettlePosCheck and quickVoidPosCheck return JSON-style results; settlement logic remains tenant scoped, RLS-aware, double-submit guarded and room folio posting stays atomic"
- f: components/pos/bar-pos-shell.tsx
  a: edit
  n: "standalone POS keeps check/items in local state; product taps optimistically add items through quick actions; +/-/remove sync without full page navigation; cash/card close, void and room-charge transfer complete inside POS"
- f: app/(app)/pos/page.tsx
  a: edit
  n: "adapter passes product_id on order rows and check-in/check-out metadata on room-charge cards"
- f: components/pos/bar-pos-types.ts
  a: edit
  n: "Bar POS item and room types include productId/checkIn/checkOut fields"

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
- "Replace remaining static Turkish Bar POS copy with a complete DE/EN/TR dictionary slice."
- "Add real split/tip/discount/printer/device APIs; current buttons are UI placeholders unless backed by existing POS actions."
- "Run authenticated browser QA against a seeded Supabase hotel and capture a screenshot when a real session is available."

avoid:
- "do not redirect Bar POS cash/card/room charge flows back to /reservations or /pos/checks for normal cashier operation"
- "do not show invented prices, products, table occupancy, stock warnings, trends or sales KPIs in production"
- "do not add /pos to sitemap; it is a protected operational route"
- "do not bypass RLS or active hotel scoping for POS orders/items/room charges"
- "payments/invoices/room-charge settlement must remain confirmation-first and server-enforced"
