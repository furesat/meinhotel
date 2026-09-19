st: stable
phase: active
last: "Created isolated fictional Alpin Panorama Grand Resort DEMO with 80 rooms, 5 categories and types, 5 rate plans, 60 fictional guests, 48 sample reservations, 90 days of prices, POS tables and Austrian sample master settings. The demo user has exactly one hotel membership. A dedicated real PMS demo sign-in now uses the user's existing Supabase Auth password with the configured demo email and hotel ID."
chg:
- f: server/actions/demo.ts
  a: fix
  n: "Visitors enter dedicated demo Supabase account password; real Supabase Auth, exactly-one membership and configured sample hotel must match before /dashboard."
- f: app/demo/page.tsx
  a: fix
  n: "No second server-side demo password or access code is required."
- f: tests/public-demo.test.ts
  a: test
  n: "Cover absence of extra secrets and real PMS tenant membership verification."
- f: README.md
  a: docs
  n: "Document seeded hotel and existing demo account password workflow."
- f: .ai/MAP.md
  a: docs
  n: "Update public demo auth entry mapping."
db:
- "Fictional hotel created through create_hotel_with_owner with transaction-local auth.uid set to the dedicated demo user; no change to the owner's separate hotel."
- "80 rooms, 5 room categories/types, 5 board/rate plans, 90-day example rate_calendar and POS master settings. 60 fictional guests and 48 fictional reservations."
- "No actual legal identity, IBAN or tax ID in the fictional hotel; example tax values and prices are not official fiscal advice."
env:
- "Netlify meinHotel site holds DEMO_USER_EMAIL and DEMO_HOTEL_ID. DEMO_ACCESS_CODE from earlier iteration is obsolete and should be deleted. Do not store the actual demo account password in Netlify."
vfy:
- c: "Supabase isolation and seeded row counts"
  r: pass
- c: "GitHub PR CI, merged deploy and external login"
  r: skip
  n: "Confirm with tools after merging, and ask user to refresh /dashboard to see newly seeded sample hotel."
risk:
- "Shared demo user has owner role on its OWN fictional hotel, can change/delete sample data and show such edits to other visitors. Periodic demo reset recommended."
next:
- "Verify PR CI and Netlify production deployment."
- "Open /demo with existing dedicated demo account password and verify /dashboard lists Alpin Panorama Grand Resort."
avoid:
- "Never add demo user to the real hotel, expose owner credentials, weaken RLS or present fictional rates as real commercial offers."
