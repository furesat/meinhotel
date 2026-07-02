# AI_STATE

st: stable
phase: done
last: "made standalone Bar POS usable on mobile by replacing desktop sidebar overflow with mobile navigation and responsive panels"

chg:
- f: components/pos/bar-pos-shell.tsx
  a: edit
  n: "mobile uses 100dvh terminal frame, hides the desktop sidebar below lg, adds horizontal mobile section tabs, enables content scrolling, stacks desktop grids, and resizes product cards/payment/room/report/detail panels for phones"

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
- "Run authenticated mobile browser QA on a seeded hotel and capture screenshots; local browser automation is not configured in this container."
- "Replace remaining static Turkish Bar POS copy with a complete DE/EN/TR dictionary slice."
- "Add real split/tip/discount/printer/device APIs; current buttons are UI placeholders unless backed by existing POS actions."

avoid:
- "do not reintroduce fixed desktop-only POS grids/sidebar on small screens"
- "do not redirect Bar POS cash/card/room charge flows back to /reservations or /pos/checks for normal cashier operation"
- "do not show invented prices, products, table occupancy, stock warnings, trends or sales KPIs in production"
- "do not add /pos to sitemap; it is a protected operational route"
- "do not bypass RLS or active hotel scoping for POS orders/items/room charges"
