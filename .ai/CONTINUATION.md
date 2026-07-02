# AI_STATE

st: stable
phase: done
last: "optimistic UI for folio postings (product/manual charge/correction); housekeeping and POS were already optimistic; payments intentionally stay confirmation-first"

chg:
- f: components/front-office/folio-pending.tsx
  a: add
  n: "useOptimistic-based pending layer: provider + hook + pending row strip; reverts automatically when the form action's transition completes"
- f: components/front-office/product-charge-picker.tsx
  a: edit
  n: "form action wrapped: adds pending row (product name + client-side gross preview) before awaiting postFolioChargeFromProduct"
- f: components/front-office/folio-actions-panel.tsx
  a: edit
  n: "manual charge and correction forms wrapped the same way; amounts previewed with the shared displayToCents parser"
- f: components/front-office/reservation-detail.tsx
  a: edit
  n: "FolioTab composes PendingFolioProvider around forms + PendingFolioRows above the ledger"
- f: lib/validations/folio.ts
  a: edit
  n: "displayToCents exported for the client-side amount preview; server schema stays source of truth"
- f: lib/payments/i18n.ts
  a: edit
  n: "folioForm.posting label DE/EN/TR"
- f: tests/folio-optimistic.test.ts
  a: add
  n: "guards optimistic wiring, payments exclusion, row placement, money parsing, i18n coverage"

vfy:
- c: "npm test"
  r: pass
- c: "npm run typecheck"
  r: pass
- c: "npm run lint"
  r: pass
- c: "npm run build"
  r: pass

next: ["Remaining low-risk optimistic candidates if wanted: notes editing, reservation list tag toggles. Do NOT make payments/invoices/check-in-out/room assignment optimistic."]
avoid:
- "do not make payments, invoices, status transitions or availability-affecting actions optimistic"
- "do not fetch reservation detail context in a second await stage — keep the single parallel stage"
- "final chat: output only `done` for normal success or `devam` when split approval is needed unless the user asks for a report"
