# AI_STATE

st: stable
phase: done
last: "added repeatable demo setup guidance and static demo-readiness smoke tests"

chg:
- f: docs/DEMO_SETUP.md
  a: add
  n: "safe operational checklist for clean Supabase demo setup through checkout verification"
- f: README.md
  a: docs
  n: "links demo setup before the existing operational demo flow"
- f: tests/demo-readiness.test.ts
  a: add
  n: "guards demo docs workflow coverage, required npm scripts, and tenant-scoped best-effort default seed posture"
- f: AGENTS.md
  a: docs
  n: "records repeatable demo setup and smoke coverage pass"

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
- "No public/indexable app route added; docs-only README/demo setup changes. Sitemap remains /login only."
map:
- "No route, entry-point, or structural map change; .ai/MAP.md unchanged."
next: ["Keep demo setup safe and authenticated; use docs/DEMO_SETUP.md before docs/DEMO_FLOW.md for future demos."]
avoid:
- "do not add new PMS modules"
- "do not bypass Supabase Auth/RLS/tenant scoping"
- "do not use service-role keys in app code"
- "do not add protected PMS routes to sitemap"
- "final chat: output only `done` for normal success or `devam` when split approval is needed"
