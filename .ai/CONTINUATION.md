st: stable
phase: split
last: "Phase 1 of public hotel website request: added an indexable Fures Premium demo hotel website route and wired PMS Booking Engine settings to expose the matching hotel website entry link. The website search form routes into the existing same-domain /book/[slug] booking engine; no DB schema or auth changes."
chg:
- f: app/hotel/[slug]/page.tsx
  a: add
  n: "public slug-based hotel website route for /hotel/fures-premium with booking search form, SEO metadata and Hotel JSON-LD"
- f: lib/hotel-website/demo.ts
  a: add
  n: "verified demo content model for Fures Premium: 60-room mountain hotel in Zell am See, Austria; CSS/gradient visual placeholders only"
- f: components/settings/booking-engine.tsx
  a: edit
  n: "adds hotel website URL copy field and open-site action next to the existing booking engine link"
- f: app/sitemap.ts
  a: edit
  n: "adds /hotel/fures-premium as an indexable public page; protected PMS routes remain excluded"
- f: tests/hotel-website.test.ts
  a: add
  n: "guards same-domain booking wiring, Hotel JSON-LD, sitemap inclusion and PMS settings link"
- f: AGENTS.md
  a: docs
  n: "project facts/routes/SEO/recent changes updated for public hotel website phase 1"
- f: .ai/MAP.md
  a: docs
  n: "adds public hotel website and booking engine route areas"
vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: pass
seo:
- "/hotel/fures-premium has route metadata, canonical, Open Graph/Twitter metadata and Hotel JSON-LD. No hreflang yet."
map:
- ".ai/MAP.md updated because a public route area and lib/hotel-website were added."
next:
- "On user 'devam': phase 2 should replace CSS/gradient visual placeholders with generated workspace image assets (hero/gallery) or a deterministic asset strategy, then update page references/alt text."
- "Phase 3 should make the hotel website content data-driven from PMS hotelDefinition/theme settings (DE/EN/TR), not just the Fures demo object."
- "Phase 4 should add multilingual public website routing/hreflang and template controls in PMS settings if required."
avoid:
- "Do not add protected PMS routes to sitemap."
- "Do not invent real address/pricing/amenities beyond user-provided Fures Premium/Zell am See/60-room/ski+summer facts; mark unknowns to verify."
- "Do not use service-role secrets in public user-facing app code beyond existing booking-engine pattern."
