st: stable
phase: blocked
last: "Netlify connection recovered: created dedicated meinhotel-fures project (ID 2152b01e-1436-4ca9-a033-4b5dcfb00d8f) and upserted public Supabase URL/anon key and app.fures.tech host/site URL. Code is merged, but new site has no deploy or connected repository; DNS/Auth cutover not performed."
chg:
- f: lib/website/hostname.ts
  a: fix
  n: "Reserve app.fures.tech as app host so it never resolves as a hotel website."
- f: middleware.ts
  a: fix
  n: "Treat *.netlify.app as app deployment hosts."
- f: tests/website-routing.test.ts
  a: test
  n: "Assert new domain and Netlify hosts route to the protected PMS."
- f: netlify.toml
  a: cfg
  n: "Use Netlify OpenNext auto runtime with npm run build and .next."
- f: README.md
  a: docs
  n: "Record Netlify separate-site, public env, DNS and Supabase Auth cutover steps."
vfy:
- c: "GitHub source inspection and pure host routing test coverage"
  r: pass
- c: "npm run typecheck && npm run lint && npm test && npm run build"
  r: skip
  n: "Private repository is available through connector only; no runnable checkout available in this session. Verify via CI before production cutover."
- c: "Netlify project/DNS/deploy"
  r: fail
  n: "Netlify project now exists and env upserts were accepted, but deploy-site action returned a local source-directory CLI instruction; GitHub checkout is unavailable in this runtime, and domain settings/repo linking are not exposed by the connector."
db:
- "Existing Supabase MeinHotel project ACTIVE_HEALTHY, 69 public tables with RLS. Do not create a second Supabase project for hostname switch."
- "Applied reviewed read-only 202609070001_reception_read_models.sql to production via Supabase migration API under generated version 20260919112730 (reception_read_models_for_current_pms). Both RPCs exist; authenticated execute granted, anon denied; 69 public tables have RLS. Local migration file has an older version name, so reconcile migration history with Supabase CLI before a future full db push."
- "Auth Site URL / allowed redirect domains must be changed with Supabase Auth management settings after Netlify site is reachable, not by SQL."
risk:
- "app.fures.tech DNS and HTTPS not verified; leave old Vercel instance and portfolio link unchanged until smoke tests pass."
- "Supabase advisor warnings exist; do not alter financial RPC grants or RLS without a separate audited migration."
next:
- "Existing dedicated Netlify project: meinhotel-fures (2152b01e-1436-4ca9-a033-4b5dcfb00d8f). Link GitHub furesat/meinhotel main to THIS site, run its first deploy, verify public env vars were persisted, add app.fures.tech and DNS."
- "Run CI and check build/deploy logs; check login, sign-up callback, tenant isolation and app routes on both hosts."
- "Set Supabase Auth Site URL/redirect allowlist; after successful live tests switch Fures portfolio MeinHotel link to app.fures.tech."
avoid:
- "Do not merge unrelated draft reception PRs or change database schema for a domain cutover."
- "Do not set service role key in NEXT_PUBLIC_* or move the Fures marketing site onto the PMS Netlify project."
