st: stable
phase: split
last: "PMS integrity audit phase 1: removed fictional POS sales; prevented unverified allergen/stock claims; separated complete daily payment totals from recent history; aligned dashboard/payment clocks with hotel timezone; repaired booking query and desktop gallery."
chg:
- f: components/pos/bar/reports-screen.tsx
  a: fix
  n: "Real daily data even on zero-sales days."
- f: components/pos/bar/product-detail-screen.tsx, lib/pos/bar-i18n.ts, app/(pos)/bar-pos/page.tsx
  a: fix
  n: "Unverified allergen/stock labels in DE/EN/TR; no name-derived allergen facts; fail on check query errors."
- f: app/(app)/payments/page.tsx, lib/payments/daily-summary.ts
  a: fix
  n: "Paged daily totals independent of recent list; fail closed on query failure."
- f: app/(app)/dashboard/page.tsx, components/dashboard/dashboard-screen.tsx
  a: fix
  n: "Hotel-local clock, date and shift."
- f: components/website/booking-bar.tsx, components/website/room-gallery.tsx
  a: fix
  n: "Preserve room/rate query, expose all photos."
- f: tests/pms-integrity-audit.test.ts, tests/website-room-gallery-dom.test.ts, tests/website-booking-bar-dom.test.ts
  a: add
  n: "Regression tests for financial pagination, zero sales, labels, room links and gallery."
vfy:
- c: "GitHub CI typecheck and PostgreSQL regression suite"
  r: skip
- c: "Authenticated browser visual and end-to-end testing"
  r: skip
next:
- "Verify CI and real demo screens; investigate POS stock/settings placeholders, mixed tender accounting, PMS mobile/dark/light UI, reservation/calendar/housekeeping workflows, billing/folio, night audit, rate engine, and roles."
- "Prior image work: verify Netlify asset deploy, data-only seed, live image mapping; preserve tenant photos. Older editorial layouts and Turkish copy remain."
avoid:
- "Do not merge until CI passes. Never treat demo content as verified operational data."
- "Do not overwrite concurrent main changes or tenant-provided photos."
