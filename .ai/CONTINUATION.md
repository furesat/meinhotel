st: stable
phase: done
last: "Polished Bar POS room-charge, payment, reservations, Theme Studio, and light-mode UX without rebuilding POS logic."
chg:
- f: components/pos/bar/room-charge-screen.tsx
  a: fix
  n: "removed room-account policy block; room-charge target list now filters to checked-in reservations with room numbers; empty/guest selection state and process steps are more compact"
- f: components/pos/bar/payments-screen.tsx
  a: edit
  n: "added editable mixed-payment allocation lines with method/amount, live paid and remaining totals, fill-remaining, line removal, and zero-remaining completion guard"
- f: components/pos/bar/settings-screen.tsx
  a: edit
  n: "Theme Studio opens/closes from a settings action and remains collapsed by default while preserving presets/custom HEX/preview/save/reset"
- f: components/pos/bar/reservations-screen.tsx
  a: edit
  n: "in-house reservations table is denser with row cards and stronger room-charge CTA"
- f: app/globals.css
  a: edit
  n: "light-mode POS inputs/cards/buttons get subtle tactile separation and clearer elevation"
- f: lib/pos/bar-i18n.ts
  a: edit
  n: "added DE/EN/TR strings for in-house room targets, mixed payments, edit action, and Theme Studio open action; removed unused policy-copy keys"
- f: tests/bar-pos-ux.test.ts
  a: add
  n: "guards policy removal, checked-in room filtering, mixed-payment edit flow, collapsible Theme Studio, and new i18n keys"
- f: AGENTS.md
  a: docs
  n: "records the Bar POS operational UX polish pass"
vfy:
- c: "npm test"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run build"
  r: pass
- c: "git diff --check"
  r: pass
- c: "rg -n 'Zimmerkonto-Richtlinie|Barumsätze|Oda Hesabı Politikası|Room Charge Policy|policyTitle|policy1|policy2|policy3|policy4|policy5' components/pos/bar lib/pos app || true"
  r: pass
seo:
  route: "/bar-pos remains auth-protected and no public/indexable route changed"
map:
  route: "no route/entry-point structure change; .ai/MAP.md not required"
next:
- "If browser tooling is available later, take authenticated /bar-pos screenshots in light and dark mode for room-charge, payments, reservations, and settings."
avoid:
- "Do not add vacant rooms back to the room-charge posting target list."
- "Do not bypass existing quickSettlePosCheck/settleCheck flow for POS payment completion."
- "Do not make Theme Studio always-expanded again."
- "Do not add protected POS routes to sitemap."
