st: stable
phase: split
last: "Phase 1 of Fures Premium public hotel website completed: root route is now an SEO-ready public sample hotel landing page with generated SVG assets and an integrated booking-search form that submits to the existing `/book/fures-premium` booking engine route."
chg:
- f: app/page.tsx
  a: add
  n: "Public Fures Premium Zell am See landing page with hero, room/experience sections, booking widget, page metadata, OG/Twitter and Hotel JSON-LD."
- f: public/fures/alpine-hero.svg
  a: add
  n: "Generated alpine hotel hero illustration."
- f: public/fures/spa-suite.svg
  a: add
  n: "Generated suite/spa illustration."
- f: public/fures/ski-summer.svg
  a: add
  n: "Generated ski/summer activity illustration."
- f: public/fures/dining.svg
  a: add
  n: "Generated restaurant illustration."
- f: middleware.ts
  a: edit
  n: "Allows `/` as a public unauthenticated marketing route while keeping PMS routes protected."
- f: app/sitemap.ts
  a: edit
  n: "Indexes `/` alongside `/login`; protected PMS routes remain excluded."
- f: app/layout.tsx
  a: edit
  n: "Adds metadataBase from NEXT_PUBLIC_SITE_URL fallback for absolute social metadata resolution."
- f: tests/fures-marketing.test.ts
  a: add
  n: "Static regression coverage for landing page SEO, booking-engine wiring, generated assets and public indexing."
- f: tests/sitemap.test.ts
  a: edit
  n: "Updated sitemap expectation for public marketing root."
- f: AGENTS.md
  a: docs
  n: "Project facts updated for public root marketing route, SEO/sitemap and known next steps."
- f: .ai/MAP.md
  a: docs
  n: "Route/asset map updated for root landing page and generated Fures assets."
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
- c: "npm run start + curl -fsS http://localhost:3000/"
  r: pass
risk:
- "Screenshot not captured: container has no local browser/screenshot utility available; HTML smoke via `next start` + `curl` passed."
seo:
- "`/` has unique title/description/canonical, OG/Twitter metadata and Hotel JSON-LD. No hreflang yet because Phase 1 is German-only sample content."
sitemap:
- "`/` added to app/sitemap.ts. `/book/fures-premium` intentionally not indexed yet because it depends on a real hotel profile slug/settings in the database; keep booking-engine pages public but do not index sample slug until seeded/configured."
next:
- "Phase 2: seed/configure a real `fures-premium` hotel profile/booking settings and sample PMS inventory/rates so `/book/fures-premium` returns live options instead of requiring manual setup."
- "Phase 3: expand public website depth (rooms detail, spa, restaurant, winter/summer landing sections), add multilingual DE/EN/TR public content if desired, and consider hreflang."
- "Phase 4: replace/augment SVG placeholders with production-approved brand/photo assets if real hotel media is provided."
avoid:
- "Do not bypass existing `/book/[slug]` booking engine or tenant/RLS patterns."
- "Do not index protected PMS routes."
- "Do not claim `/book/fures-premium` has live availability until the hotel slug/settings/rates exist in the database."
