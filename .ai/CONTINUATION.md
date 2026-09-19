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
- "Netlify site fureshotel (app.fures.tech): Supabase URL/anon key, SUPABASE_SERVICE_ROLE_KEY, NEXT_PUBLIC_SITE_URL, NEXT_PUBLIC_APP_HOST, NEXT_PUBLIC_WEBSITE_ROOT_DOMAIN=fures.tech, DEMO_USER_EMAIL, DEMO_HOTEL_ID."
- "OPEN: SUPABASE_SERVICE_ROLE_KEY is stored as a NON-secret variable. The Netlify API silently ignores the is_secret flag, so it must be re-entered once in the UI with Contains secret values + Functions/Runtime scope."
- "OPEN: wildcard *.fures.tech domain + registrar DNS before any website_domains row is marked verified."
vfy:
- c: "typecheck, lint, unit tests, next build"
  r: pass
- c: "Netlify production deploy serves functions again"
  r: pass
  n: "Deploy 6aaef7af (commit ba9a36e): plugin_state success, 1 function + 1 edge function, git build."
- c: "Demo hotel sellable window"
  r: pass
  n: "rate_calendar extended to 2027-09-30 (source demo_extension)."
risk:
- "The live site stays 404 until a deploy runs WITH the runtime; a zip/API deploy of .next reproduces the failure."
next:
- "After the deploy: set SUPABASE_SERVICE_ROLE_KEY, then open /hotel/alpin-panorama/de."
- "Add the wildcard *.fures.tech domain and flip website_domains.verified when DNS is live."
avoid:
- "Never expose the service-role key as a NEXT_PUBLIC_ variable, never add a SPA catch-all redirect, never deploy .next without the Next.js runtime."
