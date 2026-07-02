# AI_STATE

st: stable
phase: done
last: "Bar POS German catalog presentation: Turkish seeded/demo bar product names now resolve to localized display names through lib/pos/bar-demo.ts for DE/EN/TR; /bar-pos uses the localized enrichment name for matched real seeded products; product-detail upsells and stock/supply demo rows follow active language. No DB/data mutation and no route/SEO/sitemap change."

chg:
- f: lib/pos/bar-demo.ts
  a: edit
  n: "added CATALOG_NAME_TRANSLATIONS and localizeCatalogName; demo products, seeded catalog enrichment, pairings, upsell names, stock and supply sample rows can render German names while preserving source product keys"
- f: app/(pos)/bar-pos/page.tsx
  a: edit
  n: "uses extra.name from bar catalog enrichment for matched real seeded products instead of always displaying the stored Turkish source name"
- f: components/pos/bar/product-detail-screen.tsx
  a: edit
  n: "localized upsell lookup uses getDemoUpsellNames(data.language)"
- f: components/pos/bar/stock-screen.tsx
  a: edit
  n: "supply suggestions now receive active language like stock rows"
- f: tests/bar-pos-i18n.test.ts
  a: add
  n: "guards German product, pairing, upsell, stock and supply presentation names"

vfy:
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
- "No public/indexable route changed; /bar-pos remains protected and noindex."

next:
- "If user writes devam: continue with wider German pass for any remaining hardcoded Turkish labels outside the Bar POS catalog/data layer, then English polish if requested."

avoid:
- "Do not mutate existing product names in DB/migrations just for display localization; keep localized presentation in the i18n/catalog layer."
- "Do not add /bar-pos to sitemap; it is protected/noindex."
