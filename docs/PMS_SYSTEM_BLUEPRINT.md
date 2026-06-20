# PMS System Blueprint

_Last updated: 2026-06-20_

## 1. Architecture principle

MeinHotel must behave as one connected PMS ecosystem, not a set of parallel CRUD screens. Every operational screen reads from the same tenant-scoped Supabase tables through RLS-aware clients, and every write remains behind Server Actions. New modules must extend the existing source of truth instead of introducing duplicate tables or duplicate calculations.

Core chain:

`Hotel → Settings → Definitions → Room Categories → Rooms → Board Types → Rate Types → Departments → Revenue Codes → Products → Agencies → Reservations → Guests → Calendar → Room Rack → Housekeeping → Folio → Invoices → Payments → Dashboard → Reports`

## 2. Complete dependency map

### Hotel / Tenant

USES:
- Supabase Auth user identity.
- `hotels` and `hotel_members`.

UPDATES:
- Protected shell context.
- Settings defaults.
- All tenant-scoped module queries.

TRIGGERS:
- Hotel onboarding through `create_hotel_with_owner(...)` only.

OPENS:
- PMS app shell after membership exists.

DEPENDS ON:
- Auth session.
- RLS helper `is_hotel_member(...)`.

### Settings Hub

USES:
- Hotel property/billing/operation columns.
- Tax rates, room categories, rooms, board types, rate types, departments, revenue codes, products, agencies, channels, hotel members.

UPDATES:
- Master data only.
- Dashboard/calendar/room rack/reservations/invoices cache via revalidation.

TRIGGERS:
- No daily operations.
- Owner-only team role/removal changes.

OPENS:
- Configuration workspaces for property, billing, definitions, users, operations, channels, KBS/e-invoice placeholders.

DEPENDS ON:
- Current hotel membership.
- Settings validation schemas.
- Existing tenant master data tables.

### Definitions / Master Data

USES:
- Tax rates.
- Departments.
- Revenue codes.
- Products.
- Agencies/channels.
- Board/rate types.

UPDATES:
- Reservation selectable metadata.
- Folio posting classification.
- Invoice tax source snapshots.

TRIGGERS:
- Definition create/update/delete-or-deactivate Server Actions.

OPENS:
- Settings definition sections only.

DEPENDS ON:
- Settings Hub ownership of master data.
- RLS membership.

### Room Categories / Room Types

USES:
- Hotel tenant.
- Occupancy/base pricing/category code metadata.

UPDATES:
- Rooms display.
- Calendar grouping.
- Room Rack grouping.
- Reservation room selection.

TRIGGERS:
- No operational action; configuration only.

OPENS:
- Room setup screens.

DEPENDS ON:
- Settings/rooms management.
- Tenant constraints.

### Rooms

USES:
- Room categories.
- Housekeeping status column.
- Floor/number/capacity metadata.

UPDATES:
- Calendar rows.
- Room Rack cards.
- Housekeeping board.
- Reservation assignment choices.
- Dashboard room counts.

TRIGGERS:
- Housekeeping quick/bulk status updates.
- Checkout makes room dirty through reservation workflow.

OPENS:
- Reservation create flow from a room/date.
- Room operational views.

DEPENDS ON:
- Room Categories.
- Reservation availability engine.

### Board Types

USES:
- Hotel master definitions.

UPDATES:
- Reservation metadata.
- Future package/meal calculation rules.

TRIGGERS:
- Configuration changes only.

OPENS:
- Reservation selectors.

DEPENDS ON:
- Settings Hub.

### Rate Types

USES:
- Hotel currency.
- Agency defaults.

UPDATES:
- Reservation pricing metadata.
- Future rate rules.

TRIGGERS:
- Configuration changes only.

OPENS:
- Reservation selectors.

DEPENDS ON:
- Settings Hub.

### Departments

USES:
- Revenue codes.

UPDATES:
- Folio/report classification.
- Product defaults.

TRIGGERS:
- Configuration changes only.

OPENS:
- Folio operations reporting filters.

DEPENDS ON:
- Settings Hub.

### Revenue Codes

USES:
- Departments.
- Tax rates.

UPDATES:
- Folio charge classification.
- Product posting defaults.
- Financial reports.

TRIGGERS:
- Configuration changes only.

OPENS:
- Quick posting/product setup.

DEPENDS ON:
- Tax configuration.

### Products

USES:
- Departments.
- Revenue codes.
- Tax rates.

UPDATES:
- Folio charges when posted.
- Invoice item generation inputs.

TRIGGERS:
- Product posting to folio through folio Server Actions.

OPENS:
- Article picker / quick posting.

DEPENDS ON:
- Settings definitions.

### Agencies / Channels

USES:
- Rate types.
- Reservation source/channel metadata.

UPDATES:
- Reservation agency/source fields.
- Future commission/reporting views.

TRIGGERS:
- Configuration changes only.

OPENS:
- Reservation selectors.
- Report filters.

DEPENDS ON:
- Settings definitions.

### Reservations

USES:
- Guests.
- Rooms.
- Room categories.
- Board types.
- Rate types.
- Agencies.
- Availability engine.
- Folio summary for operational balance checks.

UPDATES:
- Calendar occupancy bars.
- Room Rack current/arrival/departure state.
- Dashboard arrivals/departures/in-house/occupancy.
- Guest read-only history.
- Housekeeping through checkout-to-dirty.
- Folio workspace context.

TRIGGERS:
- Create/edit/delete.
- Confirm/cancel/no-show/check-in/check-out.
- Add/remove additional guest.
- Optional folio creation/opening.

OPENS:
- Reservation Workspace.
- Guest Workspace.
- Folio Workspace.
- Invoice/Payment actions through Folio context.

DEPENDS ON:
- Master data definitions.
- Room availability rules.
- Guest CRM records.
- Server-side status workflow.

### Guests / CRM

USES:
- Guest profile table.
- Reservations for read-only history and current/upcoming/past derived state.

UPDATES:
- Reservation guest selectors.
- Reservation display names.
- Dashboard VIP/upcoming birthday widgets.

TRIGGERS:
- Guest profile create/update/delete.
- No history writes; history is derived from reservations.

OPENS:
- Guest Workspace.
- Reservation history links.

DEPENDS ON:
- Reservations for history.
- Guest table as the only CRM source.

### Calendar / Room Plan

USES:
- Rooms.
- Room categories.
- Reservations overlapping visible date range.
- Guests for labels/VIP/warnings.
- Folio balance summaries.

UPDATES:
- Nothing financial directly.
- Opens reservation flows and housekeeping/status actions through existing Server Actions.

TRIGGERS:
- Click opens summary.
- Double click opens Reservation Workspace.
- Right click/long press opens standardized action menu.
- Drag creates reservation with room/date defaults.

OPENS:
- Reservation Workspace.
- Folio Workspace.
- Guest Workspace.
- Payment/Invoice actions through Folio context.

DEPENDS ON:
- Reservation source of truth.
- Rooms source of truth.
- Folio balance helper.

### Room Rack

USES:
- Rooms.
- Room categories.
- Reservations.
- Guests.
- Housekeeping status.
- Folio balance summaries.

UPDATES:
- Reservation check-in/check-out through status actions.
- Housekeeping through status actions.

TRIGGERS:
- Check In.
- Check Out.
- Open reservation/folio/payment/invoice/quick posting.

OPENS:
- Reservation Workspace.
- Folio Workspace.
- Calendar creation flow.

DEPENDS ON:
- Rooms and reservations as sources of truth.
- Folio for balance.

### Housekeeping

USES:
- Rooms housekeeping status.
- Reservations to derive occupied, arrival today, departure today, next arrival.
- Guests for current guest labels.

UPDATES:
- Rooms housekeeping status only.
- Dashboard/Room Rack/Calendar room state via revalidation.

TRIGGERS:
- Single room status update.
- Bulk status update.
- Checkout marks room dirty from reservation workflow.

OPENS:
- Room/Reservation operational context.

DEPENDS ON:
- Rooms table as housekeeping source.
- Reservation occupancy derivation.

### Folio

USES:
- Reservations.
- Folio entries.
- Payments.
- Invoices and invoice items for account statement context.
- Products/revenue codes/departments/tax rates for postings.

UPDATES:
- Folio entries append-only.
- Balance calculations.
- Dashboard revenue/open-balance aggregates.

TRIGGERS:
- Charge posting.
- Discount/refund/transfer/split entries.
- Payment entry linkage.
- Invoice generation from folio context.

OPENS:
- Invoice creation.
- Payment recording.
- Folio PDF/account statement.

DEPENDS ON:
- Folio ledger as financial center.
- Append-only entries and payments.

### Invoices

USES:
- Folio/invoice items as generation inputs.
- Guest/company recipient data for snapshot.
- Tax rates for snapshot.

UPDATES:
- Invoice status/number/pdf snapshots.
- Does not edit folio entries or payments.

TRIGGERS:
- Draft creation.
- Issue invoice with sequence number.
- Credit-note flow.

OPENS:
- Invoice detail.
- PDF route.
- Payment form for settlement.

DEPENDS ON:
- Folio totals and invoice items.
- Invoice sequence RPC.

### Payments

USES:
- Reservation and/or invoice context.
- Fiscalization settings.
- Payment methods.

UPDATES:
- Payments append-only table.
- Folio payment/refund view via shared folio helpers.
- Dashboard payment aggregates.

TRIGGERS:
- Record payment.
- Record refund as correction.
- Receipt view.

OPENS:
- Internal receipt.
- Linked reservation/invoice.

DEPENDS ON:
- Folio as financial account context.
- Append-only database trigger.

### Dashboard

USES:
- Rooms.
- Reservations.
- Guests.
- Folio/payments/invoices for financial widgets.

UPDATES:
- Nothing; aggregation only.

TRIGGERS:
- Revalidation from operational writes.

OPENS:
- Reservation, Room Rack, Calendar, Housekeeping, Guest, Folio/payment/invoice drilldowns.

DEPENDS ON:
- Shared metric/date helpers.
- Hotel-local date calculation.

### Reports

USES:
- Folio entries.
- Payments.
- Reservations.
- Departments/revenue codes/agencies/guest nationality.

UPDATES:
- Nothing; read-only reporting only.

TRIGGERS:
- Filter changes.

OPENS:
- Operational report screens.

DEPENDS ON:
- Folio ledger and master data.

### Team / Users

USES:
- Hotel members.
- Current auth user.

UPDATES:
- Membership roles/removals only.

TRIGGERS:
- Owner-only role update/remove actions.

OPENS:
- Settings team section.

DEPENDS ON:
- Auth and current hotel.

## 3. Single source of truth

| Information | Only source of truth | Never duplicate in |
| --- | --- | --- |
| Hotel identity, timezone, currency | `hotels` | module-local constants |
| Team membership/role | `hotel_members` | Settings UI state |
| Guest birthday/passport/nationality/contact/VIP/blacklist/preferences | `guests` | reservations, folios, invoices |
| Guest stay history | derived from `reservations` | guest history table/cache |
| Room identity/floor/category | `rooms` + `room_categories` | housekeeping/calendar copies |
| Housekeeping status | `rooms.housekeeping_status` | Settings, Reservation, Calendar, Room Rack |
| Reservation status/arrival/departure/room/guest/source | `reservations` | Calendar, Room Rack, Dashboard |
| Additional reservation guests | `reservation_guests` | notes/free text |
| Availability | availability engine + reservation exclusion constraint + room OOO status | Calendar or Room Rack local rules |
| Board/rate/agency/channel definitions | definition tables | reservation labels copied into UI state |
| Product/department/revenue/tax defaults | definition tables | folio/invoice ad hoc constants |
| Folio balance | calculated from folio entries, invoices/items, payments via shared folio helper | reservations, calendar page-local math |
| Invoice total/number/status | `invoices` + `invoice_items` snapshots | reservations or payments |
| Payments/refunds | append-only `payments` | invoices or reservations |
| Dashboard metrics | derived aggregations | stored dashboard table |

## 4. Operational flow

### Reservation flow

1. User selects guest, dates, optional room, agency, board type, rate type, source, notes, and pricing context.
2. Server Action validates dates/status and checks availability.
3. Database exclusion constraint remains the final double-booking guard.
4. Reservation changes revalidate Calendar, Room Rack, Dashboard, Guests, Housekeeping, and financial context when relevant.
5. Calendar and Room Rack only render reservation state; they do not own it.

### Check-in flow

1. Reservation must be eligible for `checked_in`.
2. Room assignment and room availability are validated.
3. Reservation status changes to `checked_in`.
4. Room becomes operationally occupied by deriving current stay from reservation dates/status.
5. Dashboard, Housekeeping, Room Rack, Calendar, Guests, and Reservations revalidate.

### Check-out flow

1. Reservation must be `checked_in`.
2. Open balance is checked from the folio calculation; UI may require explicit confirmation.
3. Invoice warning is shown when the account is not cleanly settled/invoiced.
4. Reservation status changes to `checked_out`.
5. Room housekeeping status becomes `dirty`.
6. Dashboard departure/in-house counts, Room Rack, Housekeeping, Calendar, and Guest history update through revalidation.

### Calendar flow

- Click: summary.
- Double click: Reservation Workspace.
- Right click / mobile long press: standard reservation context menu.
- Drag cells: reservation creation defaults.
- Calendar never edits finance directly.

### Room Rack flow

- Shows occupancy, availability, housekeeping, arrival/departure, balance, guest, and VIP/warning indicators.
- Actions route to canonical Server Actions or workspaces: check-in, check-out, open reservation, open folio, payment, invoice, quick posting.

### Housekeeping flow

- Board derives occupancy/arrival/departure from reservations.
- Board writes only `rooms.housekeeping_status`.
- Checkout-to-dirty remains triggered by reservation status change.

## 5. Financial flow

Canonical chain:

`Reservation → Folio → Invoice → Payment`

Rules:

- Reservation opens financial context but does not own payments or invoice totals.
- Folio is the account ledger and the only place to calculate running balance.
- Invoice is generated from folio/invoice item context and freezes recipient/tax/number/status/pdf snapshots.
- Invoice must not mutate folio entries or payments.
- Payment rows are append-only; corrections are refunds.
- Payment affects folio balance and dashboard financial aggregates only.

## 6. Context menu standard

Every reservation surface (Reservations, Calendar, Room Rack, Dashboard drilldowns, Guest history) should converge on the same actions:

- Open Reservation
- Open Folio
- Open Guest
- Open Invoice
- Record Payment
- Refund
- Check In
- Check Out
- Move Room
- Change Dates
- No Show
- Cancel
- Add Note

Desktop uses right click. Mobile uses long press or an explicit overflow button when long press is unreliable.

## 7. Mobile and workspace rules

- Validate at 390px, 430px, and 768px.
- No mandatory wide tables without card fallback or horizontal scroll.
- Right-side workspaces open only on demand and must not squeeze primary operational grids.
- Sticky filters/toolbars must respect safe-area insets.
- Context menus need touch alternatives.
- Operational screens should keep the sidebar closed-friendly full-width layout.

## 8. Performance rules

Targets for warm, tenant-scoped views:

- Calendar: less than 300ms server data work for normal date windows.
- Reservations: less than 300ms server data work for normal lists.
- Folio: less than 300ms for one reservation/account.
- Dashboard: less than 300ms for current operational day.

Rules:

- Keep page files small; move calculations into `lib/` helpers.
- Use bounded queries for operational views.
- Fetch overlapping date ranges only.
- Avoid duplicate balance/status/date calculations.
- Prefer shared helpers for hotel-local dates, folio balances, availability, and dashboard metrics.
- Fetch selected workspace details only when a workspace is open.

## 9. i18n rules

- German is the source locale; Turkish must be complete for operational labels.
- No new hardcoded user-facing English text in PMS surfaces.
- Server Components call translation helpers and pass serializable string slices to Client Components.
- Internal enum values remain English and are localized only at display boundaries.

## 10. Duplicate-logic audit and current alignment

Removed/centralized in this pass:

- Calendar page-local balance math was moved to the shared folio helper so Calendar, Reservation detail, Invoice detail, and Folio exports share one financial calculation surface.

Known remaining technical debt:

- Some newer operational/report placeholder routes still contain hardcoded labels and need full DE/TR dictionary extraction.
- Payment recording currently writes `payments`; the folio UI includes those rows through `buildFolio`, but future posting should create/link explicit `folio_entries` payment rows if accounting requires a pure ledger table as the only ledger record.
- Front-cash and folio reports should reuse shared payment/folio aggregation helpers instead of local reductions.
- Availability pre-check logic should be extracted into a named shared availability engine module used by reservation actions and read-only availability displays.
- A standardized reservation context-menu component should replace scattered links/actions.
- Performance should be measured with production-like Supabase data volumes before enforcing the 300ms target.

## 11. Future phases

1. Shared availability engine module with tests.
2. Standard reservation context-menu component for desktop/mobile.
3. Folio-first payment posting: payment Server Action creates payment row and matching append-only folio entry in one transaction/RPC.
4. Invoice generation strictly from folio windows/splits with locked snapshots.
5. Dashboard financial widgets: revenue today, payments today, open balances, VIP arrivals, birthdays.
6. Full i18n extraction for reports/front-cash/error screens.
7. Mobile QA pass at 390px, 430px, and 768px with screenshots.
8. Query profiling and route-level performance budgets.
