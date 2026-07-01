# MeinHotel demo setup

Use this checklist to prepare a clean, repeatable demo environment without bypassing Auth, RLS, or tenant isolation.

## Preconditions

- Supabase project is ready and current migrations from `supabase/migrations/` are applied.
- `.env.local` uses only safe public app values: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and optionally `NEXT_PUBLIC_SITE_URL` / `SUPABASE_PROJECT_ID` for local tooling.
- The demo operator signs in as a normal authenticated Supabase user. Do not create fake users with service-role keys and do not run app workflows with a service-role key.

## Tenant and default master data

1. Start the app with `npm run dev` and sign in at `/login`.
2. Create the hotel tenant through the normal in-app onboarding prompt.
3. Hotel creation calls the existing default seeding path for editable hotel-owned master data such as taxes, departments, revenue codes, products, POS outlets, currencies, and payment methods. Treat this as best-effort convenience data, not a production one-click setup.
4. If the defaults are incomplete in the target Supabase project, finish the missing setup manually in the app before the demo.

## Inventory setup

1. Open **Rooms → Room categories** and create the room categories needed for the demo.
2. Open **Rooms** and create a small deterministic room set, for example room numbers that are easy to narrate.
3. Keep demo rooms active and avoid `out_of_order` unless you specifically want to show availability blocking.
4. Confirm **Room Rack** and **Housekeeping** show the expected rooms before creating stays.

## Repeatable demo workflow

1. Create a reservation from **Reservations** or **Reception** with a primary guest, stay dates, adults/children, and a confirmed status.
2. Assign an available room during creation or from **Available rooms** / reservation edit.
3. Add additional occupants if the demo includes multi-guest guest cards.
4. Check in the reservation. This should create or update the default room stay and guest cards for the primary and additional occupants.
5. Complete the guest card / registration details for the primary guest and any additional occupants you want to show.
6. Open the reservation folio and post a charge from an existing product or revenue setup.
7. Record a payment with an existing payment method.
8. Check out the reservation.
9. Verify the operating state:
   - **Dashboard** figures are plausible for the demo date.
   - **Room Rack** no longer shows the room as in-house after checkout.
   - **Housekeeping** marks the checked-out room dirty unless `auto_dirty_on_checkout` is explicitly disabled in hotel settings.
   - **Folio / payments / receipts / revenue or folio-operation reports** reflect the posted charge and payment.

## Reset guidance

For a fully clean demo, use a fresh Supabase project or reset the database with the Supabase CLI, apply migrations again, then repeat this checklist through the normal authenticated app flow. Do not reset by inserting cross-tenant data manually or by disabling RLS.
