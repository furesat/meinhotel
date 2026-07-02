st: stable
phase: done
last: "Refined Bar POS light-mode Theme Studio visuals without changing POS logic or persistence."
chg:
- f: lib/pos/theme.ts
  a: edit
  n: "light palette now derives ivory/pearl themed surfaces, stronger borders/glows, receipt surface, active shadows and chart accents from the selected safe accent"
- f: app/globals.css
  a: edit
  n: "light /bar-pos remap now uses themed receipt surface plus premium page, topbar, sidebar, main, input and scrollbar depth treatments"
- f: components/pos/bar/settings-screen.tsx
  a: edit
  n: "Theme Studio live preview now participates in light-mode remapping and shows selected category, chart bars, focus, receipt CTA and stronger themed elevation"
- f: tests/pos-theme.test.ts
  a: edit
  n: "unit coverage guards light-mode layered surfaces, receipt variable and themed chart/active elevation outputs"
vfy:
- c: "npm test"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run build"
  r: pass
- c: "sed -n '1,140p' app/sitemap.ts && sed -n '1,140p' app/robots.ts"
  r: pass
seo:
  route: "/bar-pos remains protected; no public/indexable route changed"
map:
  route: "no route/entry-point structure change; .ai/MAP.md not required"
next:
- "If further visual tuning is requested, start with authenticated browser screenshots for /bar-pos light mode presets."
avoid:
- "Do not change hotels.settings.posTheme persistence shape."
- "Do not alter POS order/table/payment/room-charge/report logic for styling-only follow-ups."
- "Do not add protected POS routes to sitemap."
