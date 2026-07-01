# AI_STATE

st: stable
phase: done
last: "stabilized demo docs, app-shell i18n, dependency pins, and core workflow safety tests"

chg:
- f: README.md
  a: docs
  n: "describes current demo-ready PMS core and honest MVP limits"
- f: docs/DEMO_FLOW.md
  a: add
  n: "compact operational demo path for create hotel through checkout verification"
- f: lib/i18n.ts
  a: edit
  n: "app-shell navigation labels and sections are keyed for DE/EN/TR"
- f: components/app-shell.tsx
  a: edit
  n: "uses i18n nav keys and language-aware clock locale"
- f: lib/reservations/stay-sync.ts
  a: add
  n: "pure reservation-to-room-stay/stay-guest mapping helpers"
- f: server/actions/reservations.ts
  a: edit
  n: "uses shared stay-sync helpers; removes duplicate unreachable return"
- f: package.json
  a: cfg
  n: "pins latest/ranged dependency declarations to lockfile-resolved exact versions"
- f: package-lock.json
  a: cfg
  n: "keeps npm lock metadata consistent with package.json"
- f: tests/reservation-stay-sync.test.ts
  a: add
  n: "guards room stay, stay guest, guest card, and room-clearing workflow expectations"
- f: tests/sitemap.test.ts
  a: add
  n: "guards protected PMS route exclusion from sitemap"
- f: AGENTS.md
  a: docs
  n: "records current stabilization pass and removes stale README env note"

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
- "No public/indexable app route added; README documents protected PMS posture. Sitemap remains /login only."

next: ["Keep future demo work inside existing PMS modules; do not add protected PMS routes to sitemap."]
avoid:
- "do not add new PMS modules"
- "do not bypass Supabase Auth/RLS/tenant scoping"
- "do not use service-role keys in app code"
- "do not add protected PMS routes to sitemap"
- "final chat: output only `done` for normal success or `devam` when split approval is needed"
