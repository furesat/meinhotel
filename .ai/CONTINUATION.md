st: stable
phase: active
last: "Added /demo passwordless fictional read-only product tour with DE/EN/TR navigation and sample reservations, reception, room rack, housekeeping, finance and prices. Login now links to tour. Normal Supabase-backed PMS remains authenticated."
chg:
- f: app/demo/page.tsx
  a: add
  n: "Public noindex product tour entry; app language from existing locale cookie."
- f: components/demo/demo-tour.tsx
  a: add
  n: "Isolated view-only client tour with fictional in-memory example data. No PMS data/API/actions."
- f: middleware.ts
  a: fix
  n: "Allow only exact /demo before session lookup; all existing live PMS routes still require auth."
- f: app/(auth)/login/page.tsx
  a: edit
  n: "Visible passwordless demonstration link in German, English and Turkish."
- f: tests/public-demo.test.ts
  a: add
  n: "Regression coverage for exact public route, fake-data isolation and login CTA."
- f: .ai/MAP.md
  a: docs
  n: "Map public tour and auth boundary."
- f: README.md
  a: docs
  n: "State tour limitations; no live data, user accounts or RLS changes."
vfy:
- c: "Repository-level static isolation checks"
  r: pass
- c: "GitHub CI (typecheck and PostgreSQL regression)"
  r: skip
  n: "Pending PR checks; do not claim a live Netlify demo before published deploy."
risk:
- "This is a view-only fictional tour, not access to live PMS modules or a complete writable sandbox. Keep this distinction visible to visitors."
- "No changes to the Supabase project, live reservations, business rules, service-role keys or RLS."
next:
- "Check PR CI and resolve failures, merge after verified tests, inspect Netlify deploy, then test /demo logged out over HTTPS on the active domain."
- "If the owner needs a fully interactive PMS demo, create a separate seeded demo tenant with dedicated limited credentials and a reset strategy in a later phase; never share a real hotel membership or production customer data."
avoid:
- "Never bypass /dashboard, /reception, /reservations or other real PMS auth to implement a demo."
