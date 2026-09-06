# Front office audit and implemented workflow

Baseline: main `ff5f5cbbc36a17067ef19eb997e49553155a689c`, merged PR #150. New branch: `work/front-office-ux-overhaul`. No production writes or migrations.

## Method and limits

Code walkthrough of reception page/screen, reservation center/detail/command registry, app shell, Windows palette, payment form/quick collect, folio panel/card, invoice detail/actions, front cash and the authoritative checkout/payment SQL. Interaction counts below are **code-derived estimates**, not timings from an observed receptionist or an authenticated browser session. Start at `/reception`, with a known, visible reservation. Text entry is one interaction per completed field, not one per character; scroll and confirmation are additional when required. Route-to-route screen changes exclude opening an account drawer and same-route RSC updates. These are different from network requests: opening the server-rendered account still requires an RSC round trip.

At 1366×768 the old reception's `min-h-[720px]`, on top of the application shell, guaranteed vertical overflow. Its second 222px operations sidebar and large timeline toolbar competed with the actual work. The new default desk removes those planning controls from daily service. The room plan remains available by an explicit mode button, with its minimum height reduced to 420px.

## Audit of the 17 operations

Primary visible path counts; an experienced operator may use the existing right-click command menu for a shorter alternate path. `C/S` = interactions / screen changes. Counts assume permissions, valid records and a fully loaded page.

| Operation | Baseline C/S | Missing / excessive information and decision burden | Implemented C/S |
|---|---:|---|---:|
| Find guest | 1–3 / 0–1 | Reception search only primary guest fields; command palette searches menu labels, not people. Hidden active filter can suppress a real match. | 1 search / 0; 2 including opening account |
| Find reservation | 1–3 / 0–1 | Reception search omits reservation ID; large planning view makes list discovery necessary. | 1 search / 0; 2 including account |
| Find guest by room | 1–3 / 0–1 | Substring room search lacks current-stay priority; departures omitted at query boundary. | 1 search / 0; current guest ranked first |
| Check in | 3 / 1 | Drawer only identity details, then open reservation, then status action. Right-click alternative about 2 / 0. | 2 / 0; missing room shown beside disabled action |
| Check out | 3 / 1 | Drawer has no account; action may reveal an unpaid balance only after submission. Today departures missing from reception. | 2 / 0 when account is settled and reviewed |
| See debt | 2 / 1 | Drawer has no debt; list and folio totals differ from checkout's invoice receivable model. | 1 / 0; explicitly labeled invoiced balance |
| Take payment | 4 / 1 via folio quick collect | Drawer → reservation → folio → cash/card. Global F3 drops reservation context. | 2 / 0 for displayed invoiced balance; +1 for editing amount |
| Create invoice | 4 / 2 | Open reservation, find invoice tab, create; draft and issued status not visible on reception. Right-click create is shorter. | 2 / 1; opens existing draft creation/review route |
| Finalize invoice | 5+ / 2 | Need to locate invoice and inspect legal details; role and document checks are necessary. | 3+ / 1 for existing draft; legal review still required |
| View folio | 3 / 1 | Navigation through a thin drawer, then a tab; duplicate summary and independent totals. | 2 / 1 for full ledger; unbilled preview 1 / 0 |
| Add extra | 5+ / 1 plus required fields | Product/manual/correction modes live in folio; no obvious link from thin drawer. | 3+ / 1 plus required fields; context-preserving direct link |
| Refund / discount | 5+ / 1 plus amount/reason | Refund payment and folio correction are distinct operations with different effects. Do not turn either into a generic negative payment. | 3+ / 1 plus required fields; authorized correction link only |
| Change room | 4+ / 1 | Thin drawer lacks operation; planner drag and edit form have different discoverability. Inventory conflict check necessary. | 3+ / 1; direct detail link, existing inventory rules |
| See today's arrivals | 1 / 0, unreliable | Reception `arrivals` means all confirmed stays in loaded period, not today. | 1 / 0, date and status correct; F5 also opens queue |
| See today's departures | 1 / 0, broken | Server `check_out > today` eliminates precisely today's departures before client filtering. | 1 / 0, includes overdue checked-in stays; F6 opens queue |
| See last payment | 3 / 1 | History hidden in detail, no immediate amount/method/time/receipt context. | 1 / 0; includes payments linked via invoice |
| View front cash | 1 / 1 with F7 | Separate screen; method totals available but cashier attribution TODO, mixed-language labels and naive day boundary. | 1 / 1; visible link and F7 retained |

A full known-balance departure becomes **open account → cash/card → complete checkout**, 3 interactions and zero module changes. This is three distinct server-authoritative operations, not a client-side combined transaction. Invoice preparation/issuance and corrections legitimately add steps.

## Priorities and reasons

1. **P0 operational visibility:** today's departures disappearing can cause missed checkouts and wrong room decisions. Fix both the data boundary and daily filter semantics; retain overdue in-house reservations.
2. **P0 account meaning:** `buildReservationFolioBalances`, `buildFolio` and `calculate_reservation_balance` do not mean the same thing. The existing SQL counts issued invoice receivables and associated payments; unbilled folio entries/drafts are not part of that value. Never label a missing response zero or prefill payment from an ambiguous combined total.
3. **P1 context loss:** thin reception drawer forces the operator into another module for every useful financial action. Replace it with a real account workspace, using existing financial actions and permission matrix.
4. **P1 findability/density:** a daily queue with room, guest, dates, status and warning is the correct default for a waiting guest. Planning remains a secondary mode. Search crosses daily filters, matches accompanying guests and reservation IDs, and ranks in-house occupants first.
5. **P1 keyboard interruptions:** global function keys can navigate away from an active dialog. The account owns F3/F4, native dialog manages focus/inertness/Esc, and the global palette respects handled events and modal ownership.

## Implemented design and engineering

- Default desk queue, daily counts, inline scoped search, current-guest-first ordering, contextual account links, room-plan toggle, front cash link. Ctrl+Shift+F focuses search; Enter opens first ranked match. Search scope is explicitly loaded stays, not an invented global database search.
- Server-rendered account drawer: guest/room/dates/phone/warning, canonical invoiced balance, issued amount/net paid, last payment/method/time/receipt, fiscal attention state, invoices, unbilled preview, charge/correction/detail links, check-in and reviewed checkout.
- Financial read queries require session-derived hotel membership plus `folio.read`, `payment.read` and `invoice.read`. Explicit hotel/reservation predicates. No service client. Latest payment includes reservation links **or** invoices belonging to that reservation.
- Account query failures or malformed RPC balances disable the financial workspace; they never show a false zero. Payment history and folio previews are bounded, and overflow conservatively requires review. Amounts remain integer cents internally and formatted major units visibly.
- Existing `recordPayment`, fiscal orchestration, `createInvoiceFromReservation`, `changeReservationStatus`, permission gates and checkout transaction reused. No VAT/accounting/fiscal/idempotency SQL edits. Status errors honor the existing safe return-path helper to keep the account open.
- Quick collection extracted into a testable form/production action adapter. Pending state disables the complete fieldset. Desk requests retain the same idempotency identity across a refresh/error and freeze the current payment intent after an authoritative payment/balance change. The operator reopens the account to start another payment; a concurrent refresh never silently rotates the key. No optimistic money or reservation-state updates.
- Payment writes revalidate reception and front cash too. Realtime invalidation covers reservations, rooms, accompanying guests, payments, folio entries and invoices; not a cross-tenant browser cache. The legacy planner retains its existing behavior.
- DE/EN/TR labels for all new desk/account UI; monetary display locale and last-payment hotel timezone. Native dialog, labeled controls, visible keyboard focus, scrollable bounded list and drawer.

## Financial and operational risks / deliberate limits

- **Model divergence remains a high-priority domain problem.** This PR exposes it honestly rather than rewriting ledger math. An issued-invoice zero does not mean every unbilled charge is resolved. Desk checkout is disabled for unbilled entries, drafts, a guest credit, or fiscal uncertainty. Resolving documents/corrections uses existing detailed routes; other application surfaces retain existing server behavior.
- A partial collection followed by another distinct collection requires reopening the account. This deliberately avoids a realtime refresh changing the idempotency identity of an in-flight payment.
- This is not atomic “collect + issue + depart.” Payment is persisted and fiscalized independently; checkout rechecks the balance and reservation state in its existing database transaction. Concurrent postings can still cause an authoritative rejection, now shown in context.
- Account opening/refresh remains a same-route server round trip. The existing reception loader still fetches planner data, and the reservations directory has broad hotel history queries. There is no latency benchmark or claim of offline posting.
- The desk search covers the loaded 14-day window plus current/overdue stays. Older and more distant future reservations require the clearly labeled full directory link. Backend search/pagination is the next layer.
- Native dialog focus/inertness and both Windows viewport sizes need authenticated browser acceptance. DOM tests emulate opening; they do not prove browser layout or native top-layer behavior. No observed production receptionist timing is claimed.
- Front cash cashier attribution, timezone-boundary reporting, legacy Turkish-only strings, old folio summary arithmetic and the existing generic palette's lack of true global content search remain outside this coherent workflow change.

## Verification

Commands and exact results are recorded in the PR and `.ai/CONTINUATION.md`. New executable tests cover date boundaries/overdue stays, scoped multi-token search, accompanying guests/Turkish names, current-room priority, malformed balance fail-closed behavior, conservative checkout readiness, keyboard focus/return path, offline disable/focus restoration, major-unit payment payload, stable request identity and pending double-submit prevention.

Local test entrypoint uses `node --import tsx --test --test-concurrency=1 tests/*.test.ts` because the `tsx` CLI's IPC socket is disallowed in this environment; it executes the same test files. Database tests require the existing disposable PostgreSQL CI gate. No skip/timeout/assertion/CI configuration was weakened.

## Next five highest-priority improvements

1. Reconcile posted folio charges, draft/issued invoice coverage, credits and checkout receivables through one documented authoritative model with concurrency/regression proofs.
2. Add permission-scoped server search across all dates, reservation IDs, guests, occupants, rooms and invoice numbers; wire Ctrl+K to actual results with pagination/cancellation.
3. Extend the account workspace with inline posting and invoice review/issuance via existing guarded actions, preserving immutable snapshots, VAT and fiscal requirements.
4. Split desk/planner loaders and measure p50/p95 search/open/payment latency with realistic hotel data; replace unbounded history loads with aggregate/paginated reads.
5. Run moderated Windows reception trials at 1366×768 and 1920×1080, then address cashier attribution/day boundaries, keyboard conflict cleanup and complete legacy localization.

## Follow-up after PRs #152 and #153 (2026-09-06)

Baseline: latest main `eac7c3420afb273a6441c479309902006c455243`, tree
`599973204fbe41f5d1a551dfda1d0132df2a71ee`. PR #151 was merged; this is a
fresh branch from the resulting main snapshot. PR #152 added major-unit
settings inputs, definition search, and payment-label fixes. PR #153 separated
draft/invoiced/current-due figures and reconciled accommodation twins in the
screen and PDF folio. Those changes are retained, not reimplemented.

### Remaining bottleneck selected

The guest account exposes payment and invoice context, but its Add charge link
still leaves reception for `/reservations?selected=…&tab=folio#add-charge`.
After posting, the receptionist is on the reservation page and must return to
reception, locate the guest and reopen the account to continue. This is a common
interruption during minibar, parking and other catalog-product sales. Longer
account summaries also push actions below the fold on a 768px-high desktop.

### Implemented workflow

A sticky contextual toolbar exposes F2 Add charge, F3 Payment and F4 Invoices.
F2 opens the collapsed product form and focuses search. Search + Enter selects
a product and focuses the explicit Post button; a second Enter confirms.
Quantity and hotel-local posting date remain visible and editable before submit.
Successful posting refreshes the existing account without leaving the queue.
The product catalog is scoped to the authenticated hotel, active products only,
and fetched alongside payment history; a 500-product cap has an explicit notice
and a full-folio fallback. Catalog failure does not hide financial account data.

The existing product-posting schema and `create_product_folio_charge` transaction
are shared between the old redirect form and the new result-returning form.
The server derives hotel, price, tax and routing. No SQL, VAT, permissions,
invoice, fiscalization or checkout rules change. Preview prices are not receipts.
While pending, all charge fields/buttons lock. The same exact payload and token
survive an uncertain response and RSC refresh; retries never silently change the
intent. A new operation is available only after confirmed success and an explicit
"Add another charge" click. Closing/reloading the browser loses local intent;
when a response is uncertain, staff must check the folio before starting again.

### Before / after estimates

Start with the guest account open; default quantity 1 and today's posting date;
product visible in the initial grid. Counts are code-derived, not timed user-study
results. A screen change means a switch to another operational screen; refreshing
the same account is one server round trip but zero screen changes. Scrolling and
search-text length vary and are stated separately.

| Task | Main after #153 | This change |
| --- | --- | --- |
| Post catalog extra | Scroll to Add charge, follow link, select product, Post: 3 clicks + 1 screen change | F2/button, product, Post: 3 interactions + 0 screen changes |
| Continue in same reception account after posting | Return to reception, locate guest, reopen: at least 2 additional clicks + 1 screen change | Account remains open: 0 additional interactions / screen changes |
| Reach payment with mouse from a long account | Scroll to find payment | 1 sticky toolbar click |
| Reach invoice list with mouse | Scroll to find invoices | 1 sticky toolbar click |
| Keyboard product sale | No desk shortcut; navigate to folio and search | F2, type query, Enter to select, Enter to post; no screen change |
| Guest lookup, debt, invoice creation, checkout | As established by #151–153 | Same domain workflow; no claimed click reduction |

From the reception list, add one account-opening click to both posting counts.
Thus this phase meets the three-interaction target within an open account, not
for every complete journey from an arbitrary starting screen.

### Verification and remaining priorities

New DOM tests exercise payload authority, keyboard selection/focus, pending
locking, double submission, returned/thrown failures, identical retries across
refreshes and explicit token renewal. Dialog tests now cover F2 expansion and
sticky toolbar focus as well as F3/F4, Esc and offline behavior. Existing real
PostgreSQL tests cover the reused transaction's hotel/role/lock checks, product
price derivation, idempotency and accounting invariants. Full execution results
are recorded in the PR and continuation snapshot.

Next five priorities:
1. Paginated tenant-scoped search beyond the loaded reception date window.
2. Contextual invoice review/issue with permissions and required fiscal fields.
3. Complete signed folio aggregation for long stays, including corrections beyond
   the current capped preview; do not describe incomplete signed sums as a lower bound.
4. Guided settlement that explains invoice coverage of extras before checkout.
5. Authenticated Windows acceptance at 1366×768 and 1920×1080, including interrupted
   payments, native-dialog focus, keyboard behavior and overlapping staff actions.

## Completion pass after merged #154

Baseline main: `58a0cd03559e03433a7448ba63e71208ff20572c` (tree
`9207dc28e0909b282b79c722d2628dfda5565349`). No intervening feature changes were
found. Existing money, accommodation-twin and contextual-charge work is retained.

Implemented remaining engineering items:

- The default typed desk search covers all dates, with 50-row server pages,
  primary/accompanying guest names, telephone, room and reservation ID. Exact
  room matches rank first. Search input is literal data, not SQL/LIKE syntax.
  Delayed responses cannot replace newer results; changing hotel or refreshed
  source data invalidates results. Loaded-stay search remains selectable.
- A read-only stable PostgreSQL account function aggregates the complete signed
  folio, invoice headers and linked-payment status from one snapshot. The five
  displayed unbilled rows are a preview only. Negative corrections beyond the
  old 101-row boundary no longer make the headline a misleading partial sum.
  The canonical issued-invoice receivable is still calculated by the existing
  function; no checkout/accounting definition changed.
- Invoice draft creation, review, recipient editing and permitted issuance can
  return to the same reception account. Role checks, confirmation and the existing
  idempotent invoice transaction remain authoritative. Unsaved recipient edits
  disable issuance. PDF opens separately. The full invoice editor remains available
  for item changes, credits and exceptional cases.
- The close-account checklist identifies billing review, payment/credit and final
  checkout in sequence. Unbilled extras are explicitly described as not automatically
  included in reservation invoices. This does not introduce a new ledger-to-invoice
  posting mechanism or bypass billing blockers. Cancelling, corrections, VAT and
  fiscalization remain governed by existing server operations.
- The remaining raw-cent manual invoice-item fields use the shared major-unit money
  editor, including signed correction values.

| Operation, starting at reception | Before this completion pass | After |
| --- | --- | --- |
| Find an old/future guest not in loaded stays | Open reservations, invoke server search, select guest | Type in desk search, select account; 0 operational screen changes |
| Read a long-stay signed current balance | Preview could omit older charges/corrections | 1 account open; complete SQL aggregate |
| Create and review a draft from open account | Create, switch to invoice screen, return to reception | Create; review remains in the guest account |
| Issue a reviewed draft, permitted role | Navigate to invoice, issue, confirm, return | Issue + confirm within the account |
| Edit recipient and issue | Separate invoice screen; unsaved edits can be overlooked | Edit/save in account; issuance disabled while recipient edits are unsaved |
| Guided settlement | Independent warnings and actions | Ordered billing/payment/checkout checklist; same financial blockers |

Counts exclude typing individual characters, editing required invoice fields and
exception resolution. These are code/DOM-derived estimates, not Windows operator
performance measurements. Full end-to-end journeys are not all 1–3 interactions.

### Deployment and acceptance

Apply `supabase/migrations/202609070001_reception_read_models.sql` through the normal
migration process **before deploying this application version**. It adds read-only,
RLS/session-aware functions; it does not modify stored financial data. Public/anon/
service-role execution of the new account and search RPCs is revoked. Authenticated
members can search their hotel; financial account reading additionally requires
owner/manager/front_office/accounting. Without the migration, all-date search and
the account summary fail visibly rather than reporting invented zero balances.
No production database was accessed or migrated in this task.

New real-PostgreSQL regressions exercise pagination, Turkish normalized search,
literal special characters, foreign-tenant denial, finance-role denial and a
121-entry ledger whose signed total is negative. DOM tests exercise stale search
responses, page/scope invalidation, money units, invoice focus and unsaved-recipient
issuance prevention. PR checks hold the final actual execution results.

Remaining acceptance limitation: this environment exposes no authenticated browser
or Windows desktop. Verify the real signed-in flow at 1366×768 and 1920×1080,
including native dialog focus and interrupted operations, before production use.
This limitation is not recorded as a test pass. Automatic invoicing of previously
posted extras is a separate accounting feature, not implied by the settlement guide.
