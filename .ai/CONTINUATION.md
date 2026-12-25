st: stable
phase: active
last: "Sales readiness: full walk-through as a new Austrian hotel (sign-up → rooms → prices → booking → check-in → payment → invoice → check-out → night audit → website booking); everything that blocked a sale in the code is fixed on this branch."
chg:
- f: supabase/migrations/20261224120000_austrian_default_pack_corrections.sql
  a: add
  n: "food VAT 10 %, bar prices; only untouched seed rows"
- f: supabase/migrations/20261224130000_guest_erasure.sql
  a: add
  n: "erase_guest_data (Art. 17): two stages, register kept seven years"
- f: supabase/migrations/20261224140000_role_bound_table_writes.sql
  a: add
  n: "table writes limited by role, not only by hotel"
- f: supabase/migrations/20261224150000_website_booking_price.sql
  a: add
  n: "accepted online price is stored with the reservation, per night"
- f: server/reservation-pricing/
  a: fix
  n: "every new reservation is priced on save from the hotel's daily rates"
- f: docs/go-live.md
  a: docs
  n: "what only the owner can do before the first sale"
vfy:
- c: "npm run typecheck && npm run lint && npm test && npm run build"
  r: pass
- c: "database tests on a throwaway PostgreSQL 16 (all files with PMS_TEST_DATABASE_URL)"
  r: pass
- c: "browser, local production build: account flow, desk, cash, invoice, night audit, website booking desktop + phone; contrast of 50 screens in both themes; phone tour TR/EN"
  r: pass
- c: "live system: PR #189 merged 2026-12-25, 4 migrations applied, public pages and booking search opened on desktop + phone"
  r: pass
- c: "live system signed in (desk, cash, invoice, night audit, mails)"
  r: skip
next:
- "Owner: docs/go-live.md. The certified RKSV signer (FiscalizationProvider adapter) is the one missing piece of code; it needs the provider account."
- "Online bookings made before 20261224150000 have no price in the reservation: open the Preise tab once and save."
- "Optional: confirmation e-mail for reservations made at the desk; hint when an overpaid guest checks out; double opt-in mail for the newsletter."
avoid:
- "Do not overwrite an agreed price automatically; do not change issued invoices."
- "Do not promise anything on hotel websites that the hotel has not stated (best price, free cancellation)."
- "Do not print stored instants or ISO dates raw; do not read more than 1,000 rows without fetchAllRows."
dep: "RESEND_API_KEY + MAIL_FROM (account and booking mails), SUPABASE_SERVICE_ROLE_KEY (prices on save, websites)"
