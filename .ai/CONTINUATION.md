st: stable
phase: done
last: "Removed manual Bar POS room-charge category selection, added hotel-scoped floor layout editing, and enabled labeled no-table sales."
chg:
- f: components/pos/bar/room-charge-screen.tsx
  a: fix
  n: "manual transfer category selector is removed; policy block remains gone; room targets still filter to checked-in reservations with room numbers"
- f: lib/pos/bar-types.ts
  a: edit
  n: "adds BarPosFloorLayout, layout elements and table shapes round/square/rectangle/banquet/highTop/sofa"
- f: app/(pos)/bar-pos/page.tsx
  a: edit
  n: "loads hotels.settings.posTableLayout, merges it with real/demo pos tables, and exposes layout to the terminal"
- f: server/actions/pos.ts
  a: edit
  n: "quickUpdatePosTableLayout validates/sanitizes table layout and stores it in hotels.settings.posTableLayout while preserving existing settings"
- f: components/pos/bar/tables-screen.tsx
  a: edit
  n: "layout edit mode can add/duplicate/delete/nudge tables, edit name/capacity/shape, add walls/zones, save/discard, and open quick no-table sales"
- f: components/pos/bar/active-order-panel.tsx + components/pos/bar/bar-pos-app.tsx
  a: edit
  n: "no-table sales use localized preset/custom labels and default to s.order.walkIn instead of forcing table_label 'Bar'"
- f: lib/pos/bar-i18n.ts
  a: edit
  n: "DE/EN/TR strings added for layout editor, table shapes, quick/no-table sales and custom labels; unused room-charge category keys removed"
- f: tests/bar-pos-ux.test.ts
  a: edit
  n: "covers removed category selector, settings-backed floor layout/shapes, and no-table labeled sale flow"
- f: AGENTS.md
  a: docs
  n: "records Bar POS floor layout and no-table sales pass"
vfy:
- c: "npm test"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run build"
  r: pass
- c: "git diff --check"
  r: pass
- c: "rg -n 'postingCategory|barCharge|minibar|otherCharge|name="posting-category"|Zimmerkonto-Richtlinie|Room Charge Policy|Oda Hesabı Politikası' components/pos/bar lib/pos app || true"
  r: pass
seo:
  route: "/bar-pos remains auth-protected and no public/indexable route changed"
map:
  route: "no route/entry-point structure change; .ai/MAP.md not required"
next:
- "If browser tooling is available later, screenshot-test /bar-pos table layout editor and no-table sale flow in light/dark mode."
avoid:
- "Do not reintroduce manual room-charge transfer categories in the Bar POS."
- "Do not store floor layout outside hotels.settings.posTableLayout without a deliberate migration."
- "Do not force no-table sales back to table_label 'Bar'."
- "Do not add protected POS routes to sitemap."
