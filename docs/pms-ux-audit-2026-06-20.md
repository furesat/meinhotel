# PMS UX and workflow audit — 2026-06-20

## Audit scope
Dashboard, Calendar, Reservation Center, Reservation Drawer, Guest Profiles, Room Rack, Housekeeping, Rooms, Room Categories, Settings, Mobile Experience, Tablet Experience, performance, i18n, and sitemap/SEO impact.

## Critical
- Reservation Center filters were split between URL-era operational filters and client-only table controls, so dashboard links such as arrivals/departures could land on a full list instead of the expected front-office working set.
- Reception workflow lacked a visible day-control strip for the most common shifts: Today, Tomorrow, This Week, In House, VIP, Repeat Guests, Checked In, Checked Out, and Due Out.
- The reservation list had sortable/customizable columns but no above-the-fold operational counts, forcing staff to infer arrival/departure/in-house load from filtered tables.

## High
- Calendar already supported draw-from-cell and context menus, but the current hotel date was not visually persistent enough for shift work across timezones.
- Reservation rows showed the right core data, but the table header did not stay anchored while scrolling long operational lists.
- Dashboard cards correctly calculated operations data, but links depended on the Reservation Center honoring their target filter.
- Housekeeping is mobile-optimized overall, but future refinements should keep all per-room actions as large touch targets and avoid table layouts.

## Medium
- Guest Profiles contain a strong dataset and history, but the UI can still be refined further into clearer tabs for General, Contact, Documents, Address, Company, Preferences, Loyalty, Statistics, Timeline, and Notes.
- Room Rack cards show operational state and quick actions, but future improvements should keep VIP/current-stay markers consistently aligned with Reservation Center colors.
- Rooms and Room Categories remain more CRUD-like than operational, but they are lower-frequency back-office workflows and should not be overbuilt.
- Settings is intentionally minimal; avoid adding new major modules there unless the hotel setup data is already in scope.

## Low
- Tablet density is acceptable but should be monitored around fixed drawers and sticky table headers.
- Mobile tables rely on horizontal scroll; future iterations can add card/list alternatives where staff use the screen daily.
- No public route was added or changed, so sitemap updates are not required.

## Improvements implemented in this pass
- Reservation Center now consumes URL filter intent for dashboard links and keeps filtering client-side after load.
- Added professional quick filters for Today, Tomorrow, This Week, In House, VIP, Repeat Guests, Checked In, Checked Out, and Due Out.
- Added operational KPI chips above the reservation grid: total reservations, arrivals, departures, in-house, and VIP.
- Made reservation table headers sticky for long lists.
- Added a reset control that clears operational quick filters, search, room filter, guest filter, and status filter.
- Calendar toolbar now prominently displays the active hotel date, helping staff avoid timezone/day-boundary mistakes.
- Reservation bars received stronger focus/hover treatment without changing booking, status, or availability logic.
- i18n keys were added for the new Reservation Center quick filters and KPI labels in German, English, and Turkish.

## Sitemap/SEO review
Only protected PMS routes/components and internal documentation changed. No public crawlable route was added; `app/sitemap.ts` remains unchanged.
