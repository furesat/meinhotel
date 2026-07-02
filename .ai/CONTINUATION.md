# AI_STATE

st: stable
phase: done
last: "Bar POS premium visual pass: deeper near-black/gold token set (bg #070503, gold #d6a852/#f2c76b, layered --pos-card-surface/-shadow tokens, --pos-glass), custom stroke-SVG icon system in components/pos/bar/icons.tsx (PosIcon UI set + DrinkIcon product glyphs) replacing ALL emoji, layered PosCard/PosButton (gold gradient / dark glass / deep red) with hover-active-disabled states, PosMetricCard extracted to primitives, atmospheric floor map (blueprint grid, vignette, serif area headline, seat markers around tables), textured receipt paper, refined topbar (hairline gold highlight, glass search) and sidebar (gold left-bar active state, glass status footer). No logic changes; both themes still work."

chg:
- f: app/(pos)/layout.tsx + app/(pos)/bar-pos/page.tsx
  a: add
  n: "dedicated full-screen POS route outside the PMS shell; server loader maps products/pos_tables/open checks/in-house reservations/folio balances/today's settled sales into a serializable bootstrap; auto-runs seedHotelDefaults when the hotel has no bar products/tables/outlet"
- f: components/pos/bar/*
  a: add
  n: "client terminal: pos-shell (sidebar+topbar+clock), primitives, bar-pos-app (cart, controller, server calls), order/product-detail/tables/room-charge/payments/reports/stock/settings/reservations screens, receipt-preview"
- f: lib/pos/bar-types.ts + lib/pos/bar-i18n.ts + lib/pos/bar-demo.ts
  a: add
  n: "shared types, TR/DE/EN strings, catalog enrichment by product name (icons/descriptions/modifiers), last-resort sample data (badged 'Örnek veri')"
- f: lib/defaults/master-data.ts + server/seed-hotel-defaults.ts
  a: edit
  n: "bar menu best sellers (32 products with category) + bar floor plan (Salon/Terrace/VIP/Bar tables) in the default pack; seeder writes products.category and links tables to the BAR outlet"
- f: server/actions/pos.ts
  a: edit
  n: "settle logic extracted to settlePosCheckCore (used by form action AND new JSON quick actions); new quickOpenPosCheck (auto-provisions BAR outlet), quickSettlePosCheck, quickVoidPosCheck, quickMovePosCheck, quickSyncBarMenu; revalidates /bar-pos"
- f: components/app-shell.tsx + lib/i18n.ts + lib/pos-i18n.ts + app/(app)/pos/page.tsx
  a: edit
  n: "nav.barPos entry (finance section) → /bar-pos; gold 'Bar POS terminalini aç' button on the legacy /pos admin page"
- f: app/globals.css
  a: edit
  n: ".bar-pos scope: dark charcoal/gold tokens, serif brand class, receipt paper, scrollbars; appended last so PMS dark-theme element overrides can't restyle it"

vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: pass
- c: "playwright screenshots of all 9 screens via temporary (deleted) /pos-preview harness"
  r: pass

next:
- "backend candidates: pos_tables.area/status columns (Rezerve/Hesap Bekliyor persistence), check merge/split, refund flow, e-invoice, shift sessions table, inventory/recipe tables, tip persistence, split-payment persistence (pos_check_payments)"
avoid:
- "money-critical settle logic lives ONCE in settlePosCheckCore — do not fork it"
- "tips are display-only; service charge/discount post as real check lines only at completion"
- "do not put /bar-pos into the (app) route group — it must stay outside the PMS shell"
