# AI_STATE

st: stable
phase: done
last: "cut the folio posting wait: parallelized the posting action's queries and collapsed the reservations page query waterfall to one stage"

chg:
- f: server/actions/folio.ts
  a: edit
  n: "postFolioChargeFromProduct runs the reservation guard and product lookup in parallel instead of sequentially"
- f: app/(app)/reservations/page.tsx
  a: edit
  n: "list queries, hotel-wide balance queries and the selected reservation's detail queries now fire as one parallel stage keyed on the URL param; previously three sequential stages, and this page is the redirect target of every folio posting"

vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: pass

next: ["If posting still feels slow, the remaining costs are the auth round trip + full page re-render; consider client-side optimistic folio rows or narrowing the guests/payments list queries."]
avoid:
- "do not fetch reservation detail context in a second await stage — keep the single parallel stage"
- "final chat: output only `done` for normal success or `devam` when split approval is needed unless the user asks for a report"
