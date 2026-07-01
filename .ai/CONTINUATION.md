# AI_STATE

st: stable
phase: done
last: "fixed localized app-shell sidebar grouping so the left menu remains visible after switching language"

chg:
- f: components/app-shell.tsx
  a: fix
  n: "sidebar section list now comes from the active dictionary instead of Turkish-only hardcoded labels"
- f: tests/app-shell-navigation.test.ts
  a: add
  n: "static regression guard for localized sidebar section grouping"
- f: AGENTS.md
  a: docs
  n: "records localized sidebar grouping fix"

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
- "No public/indexable app route changed; protected PMS shell only. No metadata change needed."
sitemap:
- "Checked app/sitemap.ts and app/robots.ts. Sitemap remains /login only; protected PMS routes stay excluded."
map:
- "No route, entry-point, or structural map change; .ai/MAP.md unchanged."
next: ["If more shell labels are localized later, move remaining Turkish hardcoded app-shell action labels into lib/i18n.ts for DE/EN/TR together."]
avoid:
- "do not add protected PMS routes to sitemap"
- "do not bypass Supabase Auth/RLS/tenant scoping"
- "do not leave app-shell navigation grouped by hardcoded source-language labels"
- "final chat: output only `done` for normal success or `devam` when split approval is needed unless the user asks for a report"
