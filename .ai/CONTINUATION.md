st: stable
phase: active
last: "Merged the hotel website platform onto the migrated production environment: rebased the website/CMS work onto main, pinned the Netlify Next.js runtime (a deploy without it published .next as static files and every route answered 'Page not found'), and made a missing SUPABASE_SERVICE_ROLE_KEY say so instead of 404."
chg:
- f: netlify.toml
  a: fix
  n: "Pin @netlify/plugin-nextjs and keep publish=.next; a runtime-less deploy has no server, middleware or Server Actions."
- f: package.json
  a: fix
  n: "Install the Next.js runtime as an exact devDependency so the build cannot skip it."
- f: app/site/[tenant]/[locale]/layout.tsx
  a: fix
  n: "Unconfigured deployment (no service-role key) renders an explanation instead of a bare 404."
- f: components/settings/website.tsx
  a: feat
  n: "Settings → Website warns when the public site cannot read data."
- f: tests/website-demo-seed.test.ts
  a: test
  n: "Regression guard: runtime pinned in netlify.toml AND package.json, no SPA catch-all."
- f: tests/docs-consistency.test.ts
  a: fix
  n: "The rolling snapshot is checked for shape, not for one past PR's title."
db:
- "No schema change in this step. Already applied earlier: 20260915120000 (website platform), 20260919120000 (demo hotel website seed), 20260919140000 (website-media storage bucket + policies)."
env:
- "Netlify site fureshotel (app.fures.tech) has NEXT_PUBLIC_SUPABASE_URL/ANON_KEY, NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_APP_HOST, DEMO_USER_EMAIL, DEMO_HOTEL_ID."
- "MISSING: SUPABASE_SERVICE_ROLE_KEY (server-only). Public hotel websites and the booking engine cannot read a tenant without it."
- "Optional for <slug>.fures.tech websites: NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN=fures.tech plus a wildcard *.fures.tech domain on the Netlify site."
vfy:
- c: "typecheck, lint, unit tests, next build"
  r: pass
- c: "Netlify production deploy serves functions again (plugin_state != none)"
  r: pending
  n: "Check the next deploy after this merge; the broken one was 6aaeec3d with zero functions."
risk:
- "The live site stays 404 until a deploy runs WITH the runtime; a zip/API deploy of .next reproduces the failure."
next:
- "After the deploy: set SUPABASE_SERVICE_ROLE_KEY, then open /hotel/alpin-panorama/de."
- "Add the wildcard *.fures.tech domain and flip website_domains.verified when DNS is live."
avoid:
- "Never expose the service-role key as a NEXT_PUBLIC_ variable, never add a SPA catch-all redirect, never deploy .next without the Next.js runtime."
