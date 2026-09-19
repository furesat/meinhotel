st: stable
phase: split
last: "Replaced misleading mock tour with a PIN-gated entry to the actual protected MeinHotel PMS using a dedicated demo Supabase user. Demo account/hotel provisioning and Netlify private env configuration are still required before visitors can enter."
chg:
- f: app/demo/page.tsx
  a: fix
  n: "Replace fictional UI with DE/EN/TR code-entry screen; noindex and fail-closed until configured."
- f: server/actions/demo.ts
  a: add
  n: "Use standard Supabase email/password sign-in with server-only demo credentials; verify account has exactly one membership for DEMO_HOTEL_ID, then redirect to the actual dashboard."
- f: app/(auth)/login/page.tsx
  a: edit
  n: "CTA now explicitly promises real PMS entry with a demo code."
- f: components/demo/demo-tour.tsx
  a: rm
  n: "Delete separate mock UI."
- f: tests/public-demo.test.ts
  a: edit
  n: "Cover PIN, real session, exact tenant membership, and unchanged PMS authorization."
- f: .ai/MAP.md
  a: docs
  n: "Replace the mock tour architecture with the real demo auth entry."
- f: README.md
  a: docs
  n: "Document required supported Auth user, separate sample tenant, private env and manual provisioning."
vfy:
- c: "GitHub CI typecheck and disposable PostgreSQL regression tests"
  r: skip
  n: "Checks need verification before release; no live demo credentials configured yet."
db:
- "Existing Supabase production has one real auth user/hotel. No demo account or demo hotel exists. Never use owner's session or hotel to make a public demo."
risk:
- "Demo user can operate only its sample tenant under the normal RLS, but visitors to a shared demo can change fictional data. Access code must be distributed deliberately; seed/reset only fake data."
- "Do not directly insert auth.users rows; create the dedicated demo user via supported Supabase Auth Users UI or Admin API."
next:
- "Verify PR CI and deploy of code; visit /demo to confirm it fails closed before provisioned."
- "User or supported administrator must create separate Supabase Auth demo user; then create a sample hotel via normal onboarding and seed fake data."
- "Set DEMO_USER_EMAIL, DEMO_USER_PASSWORD, DEMO_HOTEL_ID, DEMO_ACCESS_CODE privately on meinhotel-fures Netlify and redeploy; verify PIN login, tenant isolation and real PMS routes."
avoid:
- "Never expose owner credentials, live guest records or service-role keys. Do not loosen PMS auth, RLS or finance/booking rules."
