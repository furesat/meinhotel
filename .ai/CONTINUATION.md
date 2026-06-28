# AI_STATE

st: stable
phase: done
last: "added AI-to-AI compact dialect rule"

chg:
- f: AGENTS.md
  a: docs
  n: "Codex/Claude-style reports may use shortest documented auditable compact dialect"
- f: .ai/CONTINUATION.md
  a: docs
  n: "snapshot updated to latest useful state"

vfy:
- c: "npm run lint"
  r: pass
  n: "npm warns: Unknown env config http-proxy"

avoid:
- "compact dialect must be documented/auditable; no opaque secret language"
- "final chat: compact; report only changed/touched/failed/required items"
- "continuation: snapshot latest useful state; remove stale handoff notes"
- "do not add protected PMS routes to sitemap"
- "do not bypass Supabase Auth/RLS/tenant scoping"
- "do not commit secrets/service-role keys/passwords/API tokens"

notes:
- "Read first: AGENTS.md, .ai/CONTINUATION.md, git log, relevant files."
