st: stable
phase: done
last: "Rebuilt the Bar POS floor layout editor into a zoomable mini floor-planner: fixed-size world canvas scaled inside an internal scroll viewport (no more horizontal shell overflow), rotation handles + rotation-aware anchored resize, undo/redo draft history, per-kind property inspector in the right panel, per-area walls/dividers/zones/labels, booth shape, zone tones, unsaved-changes guards."
chg:
- f: components/pos/bar/tables-screen.tsx
  a: edit
  n: "service vs edit mode split; 1040×640 world canvas with zoom/fit + internal scroll; pointer drag/resize/rotate with 15° snap and px grid snap; undo/redo; keyboard shortcuts (arrows, R, Del, Ctrl+Z/D, Esc); inspector per object kind; delete/discard confirmations; elements filtered per area"
- f: lib/pos/bar-types.ts
  a: edit
  n: "booth shape; element area/tone/fontSize; style union +glass/rail/plant; layout version 1|2"
- f: server/actions/pos.ts
  a: edit
  n: "sanitizer persists new fields (area/tone/fontSize/styles/booth), table w/h clamp 4–72, writes version 2"
- f: app/(pos)/bar-pos/page.tsx
  a: edit
  n: "runtime migration: legacy v1 elements default to area 'salon'; parses tone/fontSize/extended styles; demo shape cycle includes booth"
- f: lib/pos/bar-i18n.ts
  a: edit
  n: "~40 new editor keys in TR/DE/EN (undo/redo, grid vs snap, zoom/fit, thickness/length, tones, help copy, unsaved warnings)"
- f: components/pos/bar/icons.tsx
  a: edit
  n: "added plus/minus/map/edit (previously referenced but missing) + redo/grid/magnet/rotate/zoomIn/zoomOut/frame/lock/unlock/trash/copy/chair/wall/layers"
- f: app/globals.css
  a: edit
  n: "theme-aware editor vars: --pos-table-surface/-inset, --pos-canvas-grid/-bg, --pos-chair-fill, --pos-wall-fill for dark + light"
- f: tests/bar-pos-ux.test.ts
  a: edit
  n: "static coverage for new shape set, v2 sanitizer, per-area elements, zoom/rotate/undo/unsaved-guard markers, new i18n keys ×3"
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
- c: "browser harness (real BarPosApp bundled with mock bootstrap, Chromium): 46/46 steps — no horizontal overflow at 1366/1440/1536/1680/1920 in service+edit+zoomed+light, drag/rotate/resize handles, aspect lock, undo/redo, save persistence incl. rotation, unsaved+delete confirms, keyboard shortcuts"
  r: pass
seo:
  route: "/bar-pos remains auth-protected; no public/indexable route changed"
map:
  route: "no route/entry-point structure change"
next:
- "Optional authenticated QA on a real hotel: save/reload layouts per area in dark+light, touch device drag check."
avoid:
- "Do not reintroduce manual room-charge transfer categories or room-account policy blocks."
- "Do not force no-table sales back to table_label 'Bar'."
- "Do not add protected POS routes to sitemap."
- "Keep element.area default 'salon' when parsing legacy layouts (v1 payloads had global elements)."
