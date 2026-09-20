st: stable
phase: active
last: "Rebuilt the tenant websites as an editorial 'Modern Alpine Minimalism' design: new palette/typography tokens, a transparent-over-hero navigation with a full-screen mobile menu, a 14-chapter home page, a generic editorial content model (website_stories) with new Wellness/Kulinarik/Sommer/Winter/Erlebnisse/Anreise/FAQ pages, localized URL slugs, real 'ab €' prices from the rate calendar, a working newsletter sign-up, and the demo hotel's full German/English content seeded (42 stories + 16 section headlines)."
chg:
- f: app/globals.css
  a: feat
  n: "Website design tokens: charcoal/cream/stone/forest/wood/copper, 8→128 spacing rhythm, fluid display type, scroll-reveal, parallax with iOS and reduced-motion guards."
- f: lib/website/routes.ts
  a: feat
  n: "Localized URL segments (de /zimmer-suiten, en /rooms-suites, tr /odalar-suitler). websiteHref localizes, middleware canonicalizes; booking-token and /p/ URLs never translate."
- f: lib/website/stories.ts
  a: feat
  n: "ONE model for every editorial block (experience/testimonial/season/wellness/culinary/journey/faq/highlight) instead of eight tables."
- f: lib/website/config.ts
  a: feat
  n: "content.sections.<key> per-section copy + content.stats; brand defaults switched to the Alpine palette and Cormorant/Inter."
- f: components/website/artwork.tsx
  a: feat
  n: "Generated Alpine scene in the tenant's own colours for any photo slot the hotel has not filled — nothing is fetched or invented from the network."
- f: components/website/sections.tsx
  a: feat
  n: "Hero, Intro+stats, PanoramaBreak, SplitChapter, Seasons, ExperienceGrid, Location, Testimonials, Moments, ClosingCta, Faq — each renders null when the hotel has no content for it."
- f: components/website/site-header.tsx
  a: feat
  n: "Transparent over a hero, solid cream after 80px, centred menu, DE/EN/TR, Anfragen + Jetzt buchen, full-screen mobile menu with Escape and scroll lock."
- f: server/actions/website-newsletter.ts
  a: feat
  n: "Real sign-up: tenant resolved server-side, zod + honeypot + rate limit, stored PENDING (no confirmation mail is claimed)."
- f: supabase/migrations/20260920090000_website_stories.sql
  a: feat
  n: "website_stories + website_subscribers (RLS, same-hotel unique) and website_from_prices() for the 'ab €' figure."
db:
- "APPLIED to production: website_stories (+ unique constraint (hotel_id,kind,slug) — a PARTIAL index cannot back ON CONFLICT), website_subscribers (+ unique (hotel_id,email)), function website_from_prices(uuid,date,date). File: supabase/migrations/20260920090000_website_stories.sql."
- "APPLIED to production: the demo hotel's editorial content — 42 website_stories rows and content.sections/stats. File: supabase/migrations/20260920100000_demo_hotel_editorial_content.sql. It also set the demo site locales to [de,en]: Turkish story copy does not exist yet and a page that falls back mid-sentence reads worse than one not offered in that language."
- "Earlier and already applied: 20260915120000 (platform), 20260919120000 (demo seed), 20260919140000 (website-media bucket)."
env:
- "No new variable. OPEN: SUPABASE_SERVICE_ROLE_KEY must be re-entered ONCE in the Netlify UI as 'Contains secret values' (the API silently ignores the flag)."
- "OPEN: wildcard *.fures.tech + registrar DNS before any website_domains row is marked verified. fures.tech NS = registrar-servers.com (Namecheap), apex belongs to the separate 'furestech' Netlify project, and Namecheap e-mail forwarding (MX eforward1-5) would break if the zone moved to Netlify DNS."
vfy:
- c: "typecheck, lint, 980 unit tests, next build"
  r: pass
- c: "website_from_prices against the demo hotel"
  r: pass
  n: "STD 145.20 … PAN 519.20 EUR, straight from the same rate_calendar the engine sells from."
- c: "Seeded content readable back from production"
  r: pass
  n: "wellness 6, culinary 4, season 2, highlight 11, experience 6, testimonial 3, journey 4, faq 6; 16 section keys, 4 stats."
risk:
- "The demo hotel has ZERO photographs (website_media is empty), so every image slot currently renders the generated artwork. The design is built for photography and will only look finished once the owner uploads some in Settings → Website."
next:
- "UNFINISHED: rooms / hotel / offers / gallery / facilities / contact still use the OLD card layout. They get a solid header for now (layout.tsx onHeroPage); rebuild them on Hero + the new sections."
- "UNFINISHED: room detail page (quick facts, grouped amenities, gallery, related rooms), Settings → Website editor for the stories (right now they are only editable in SQL), DOM tests for the header/newsletter, Turkish story copy."
- "Check origin/main before merging — the owner is editing main in parallel."
avoid:
- "Never expose the service-role key as NEXT_PUBLIC_, never add a SPA catch-all redirect, never deploy .next without the Next.js runtime."
- "Never write an unverified third-party image URL into a hotel's production page — use the artwork fallback and let the hotel upload."
