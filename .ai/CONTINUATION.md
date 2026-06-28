# AI_STATE

st: stable
phase: done
last: "added Silent Chat Output Rule and Minimal PR Output Rule"

chg:
- f: AGENTS.md
  a: docs
  n: "final chat defaults to only `done` or `devam`; failure output uses compact blocked/cmd/need format"
- f: AGENTS.md
  a: docs
  n: "normal PR bodies default to empty or `done`; details stay in commits, diffs, checks, and handoff state"
- f: .ai/CONTINUATION.md
  a: docs
  n: "overwritten as latest compact auditable snapshot"

vfy:
- c: "npm run lint"
  r: pass
  n: "npm warns: Unknown env config http-proxy"

avoid:
- "final chat: output only `done` for normal success or `devam` when split approval is needed"
- "final chat failure format only: blocked/cmd/need"
- "do not print unchanged SEO/sitemap/routes/AGENTS/continuation/tests/commit/PR status in chat"
- "PR body: empty or `done` for normal success unless detailed body is explicitly required by risk/failure/user request"
- "continuation: overwrite latest useful compact snapshot; no endless history or client-style reports"
- "do not add protected PMS routes to sitemap"
- "do not bypass Supabase Auth/RLS/tenant scoping"
- "do not commit secrets/service-role keys/passwords/API tokens"

notes:
- "Read first: AGENTS.md, .ai/CONTINUATION.md, git log, relevant files."
