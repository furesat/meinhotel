# AI_STATE

st: stable
phase: done
last: "POS Theme Studio integration pass: selected hotel POS theme now drives deeper accent states across /bar-pos, including sidebar/topbar, settings Theme Studio draft state, buttons, selected tabs/cards, tables, payment choices, room-charge choices, chart bars, icons, focus rings, badges, receipt modal actions, and light-mode remapping. Persistence shape remains hotels.settings.posTheme."

chg:
- f: lib/pos/theme.ts
  a: edit
  n: "adds stronger semantic active/chart variables and full light-mode POS variables derived from each safe accent"
- f: app/globals.css
  a: edit
  n: "light mode now remaps .pos-theme-root to generated light variables; old fixed gold card/glyph/background accents replaced with theme variables"
- f: components/pos/bar/pos-shell.tsx
  a: edit
  n: "topbar and active sidebar item use active/accent/focus variables instead of fixed gold rgba styling"
- f: components/pos/bar/primitives.tsx
  a: edit
  n: "chips, badges, metric cards, glyphs and section marks use semantic accent variables"
- f: components/pos/bar/settings-screen.tsx
  a: edit
  n: "Theme Studio applies the draft theme locally before save; selected preset/custom controls, preview and save controls visibly change per preset"
- f: components/pos/bar/order-screen.tsx + active-order-panel.tsx + product-detail-screen.tsx
  a: edit
  n: "order/product accents, prices, hover/focus and primary action states read theme variables"
- f: components/pos/bar/tables-screen.tsx
  a: edit
  n: "floor grid, area label, selected tables and table glows use theme variables"
- f: components/pos/bar/room-charge-screen.tsx + payments-screen.tsx + receipt-preview.tsx
  a: edit
  n: "selected rooms, transfer categories, payment methods, split/tip choices, receipt actions and focus states use theme variables"
- f: components/pos/bar/reports-screen.tsx + stock-screen.tsx + reservations-screen.tsx
  a: edit
  n: "report chart bars, KPI/icon accents, stock/reservation highlights use theme variables"
- f: tests/pos-theme.test.ts
  a: edit
  n: "guards generated light-mode variables and distinct preset accents in dark and light palettes"

vfy:
- c: "rg -n \"gold|amber|yellow|bg-yellow|text-yellow|border-yellow|ring-yellow|#D6A852|#d6a852|#f2c76b|#F2C76B|#d4af37|#D4AF37|#B87333|rgba\\(214|var\\(--gold\\)|pos-gold\" components/pos/bar app/(pos) lib/pos app/globals.css"
  r: pass
- c: "rg -n \"text-amber|bg-amber|border-amber|from-amber|to-yellow|ring-amber|text-yellow|bg-yellow|border-yellow|from-yellow|to-amber\" components/pos/bar app/(pos)"
  r: pass
- c: "npm test"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run build"
  r: pass
- c: "sed -n '1,120p' app/sitemap.ts && sed -n '1,120p' app/robots.ts"
  r: pass

seo:
- "No public/indexable route changed; /bar-pos remains protected and noindex. Sitemap remains /login only and robots still references /sitemap.xml."

db:
- "No persistence or migration change; hotels.settings.posTheme remains the only storage."

next:
- "If an authenticated Supabase demo environment is available, manually compare all presets in dark and light modes in /bar-pos → Ayarlar → Tema."

avoid:
- "Do not reintroduce fixed gold/yellow/amber styling for selected POS states; use semantic --pos-accent* variables."
- "Do not add /bar-pos to sitemap; it is protected/noindex."
