st: stable
phase: done
last: "Tightened Bar POS floor layout editor after review: added divider/label elements, element selection/editing and table/element resize controls."
chg:
- f: components/pos/bar/tables-screen.tsx
  a: edit
  n: "layout edit mode now supports dividers and labels in addition to walls/zones; layout elements can be selected, renamed, nudged, resized and deleted; tables can be resized from the detail panel"
- f: lib/pos/bar-i18n.ts
  a: edit
  n: "DE/EN/TR strings added for divider/label/element and resize controls"
- f: tests/bar-pos-ux.test.ts
  a: edit
  n: "static regression checks cover divider/label/resize editor controls and all new i18n keys"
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
- "If browser tooling is available later, screenshot-test the table layout editor in light/dark mode."
avoid:
- "Do not reintroduce manual room-charge transfer categories or room-account policy blocks."
- "Do not force no-table sales back to table_label 'Bar'."
- "Do not add protected POS routes to sitemap."
