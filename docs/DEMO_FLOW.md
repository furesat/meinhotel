# MeinHotel demo flow

Use this as the compact internal path for a reliable PMS MVP demo.

## Before the demo

- Use a Supabase project with current migrations applied.
- Sign in with a normal authenticated user.
- Do not use service-role keys in the app.

## Flow

1. **Create hotel**
   - Log in and create the hotel tenant when prompted.
   - Confirm the dashboard opens for the active hotel.

2. **Create room categories and rooms**
   - Open **Rooms** and **Room categories**.
   - Add the room types needed for the demo.
   - Add active rooms with clear room numbers and housekeeping status.

3. **Create reservation**
   - Open **Reservations** or **Reception**.
   - Create a reservation with primary guest, dates, adults/children, and status.
   - Leave the room empty only if you want to demonstrate later assignment.

4. **Assign room**
   - Open **Available rooms** or edit the reservation.
   - Assign an available active room for the stay dates.
   - Verify the reservation still opens and the Room Rack reflects the assigned room.

5. **Check in**
   - Change the reservation from confirmed to checked in.
   - The default room stay should be in-house and active occupants should be in-house.

6. **Complete guest card**
   - Open the registration / guest-card flow for the reservation or room occupant.
   - Complete required primary guest fields.
   - Add child/adult occupant details when demonstrating multi-guest stays.

7. **Post folio charge**
   - Open the reservation folio.
   - Post a simple charge using existing products/revenue setup.
   - Verify the folio balance updates.

8. **Record payment**
   - Record a payment for the folio balance.
   - Verify payment status and receipt view where relevant.

9. **Check out**
   - Change the reservation from checked in to checked out.
   - Verify room stay is departed and active stay guests are departed.

10. **Verify operating state**
    - Dashboard: arrivals/departures/in-house figures are plausible for the demo date.
    - Room Rack: the room no longer appears as in-house after checkout.
    - Housekeeping: checkout marks the room dirty unless hotel settings disable automatic dirty-on-checkout.
    - Reports / folio operations: posted charges and payments are visible where applicable.

## Do not demo as finished enterprise scope

- No public booking engine.
- No channel manager.
- No certified fiscalization provider by default.
- No night audit or enterprise multi-property operations.
