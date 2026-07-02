st: stable
phase: done
last: "Upgraded Bar POS table layout edit mode into a richer LEGO-style floor builder with pointer drag/resize, modular object metadata and persisted shape/rotation/layer/lock properties."
chg:
- f: components/pos/bar/tables-screen.tsx
  a: edit
  n: "layout edit mode now has a large scrollable grid canvas, pointer drag-to-move, visible resize handles, keyboard nudge/delete/duplicate shortcuts, snap/chair toggles, and an inspector for dimensions, rotation, zone, z-index, lock and object style"
- f: lib/pos/bar-types.ts
  a: edit
  n: "floor tables/elements now carry optional rotation, zIndex and locked metadata; elements also support style/opacity; oval table shape added"
- f: app/(pos)/bar-pos/page.tsx
  a: edit
  n: "saved table layouts reload rotation, layer, lock and style metadata and include oval shape defaults"
- f: server/actions/pos.ts
  a: edit
  n: "quickUpdatePosTableLayout sanitizes and persists new layout metadata while preserving hotel.settings"
- f: lib/pos/bar-i18n.ts
  a: edit
  n: "DE/EN/TR strings added for width, height, rotation, layer, lock, snap, chair visibility and object style controls"
- f: tests/bar-pos-ux.test.ts
  a: edit
  n: "static coverage now guards pointer drag/resize handles, snap controls, oval shape and persisted metadata"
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
- c: "rg -n 'ZIMMERKONTO-RICHTLINIE|ODA HESABI POLİTİKASI|AKTARIM KATEGORİSİ|BUCHUNGSKATEGORIE|Bar Harcaması|Minibar|Diğer Harcamalar|postingCategory|barCharge|minibar|otherCharge|name=\"posting-category\"' components/pos/bar lib/pos || true"
  r: pass
seo:
  route: "/bar-pos remains auth-protected; no public/indexable route changed"
map:
  route: "no route/entry-point structure change; .ai/MAP.md not required"
next:
- "Optional browser QA: use an authenticated hotel to drag, resize, rotate, lock, duplicate, save and reload a /bar-pos layout in dark/light mode."
avoid:
- "Do not reintroduce manual room-charge transfer categories or room-account policy blocks."
- "Do not force no-table sales back to table_label 'Bar'."
- "Do not add protected POS routes to sitemap."
