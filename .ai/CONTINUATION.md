st: stable
phase: active
last: "Added 28 AI-generated, optimized WebP photographs for the fictional Alpin Panorama demo hotel, plus localized alt text, generation prompts and a tenant-scoped idempotent SQL content seed."
chg:
- f: public/images/alpin-panorama/
  a: add
  n: "28 images, 1536x1024, total 6,088,374 bytes; five room types, spa, dining and seasonal activities."
- f: scripts/sql/alpin-panorama-generated-images.sql
  a: add
  n: "36 media rows, 29 editorial story images and 3 offer images. Fills only blank story/offer slots; preserves existing photographs."
- f: docs/alpin-panorama-image-prompts.json
  a: add
  n: "Built-in image_gen prompts, dimensions, byte sizes, DE/EN/TR alt text and exact slot mappings."
vfy:
- c: "Pillow decode, dimensions and byte-size checks for all 28 WebP files"
  r: pass
- c: "SQL seed executed in a transaction and rolled back against the actual demo schema"
  r: pass
- c: "Production deploy and live image audit"
  r: skip
next:
- "Wait for Netlify asset deploy, apply the data-only SQL seed, verify live images and update this snapshot."
- "Prior unrelated website work remains: older room/hotel/offer/gallery layouts, stories editor and Turkish editorial copy."
avoid:
- "Do not overwrite concurrent main changes or tenant-provided photos."
- "Generated images portray a fictional demo, not verified real hotels or attractions."

# PMS audit branch checkpoint (2026-12-14)
- Applied first reviewed fixes: booking URL query preservation with DOM regression; self-check-in read/write guards; iCal export fail-closed; dark-mode status colors.
- Full typecheck, unit/DOM tests, build, browser and database verification are pending. Do not merge before CI and review.
- Remaining audit candidates (phases 1–8) require independent application/review, not yet committed. Phase 9 CRM/privacy review is partial. Preserve the earlier demo image tasks above.

- Second batch: cap effective promotions, reconcile daily cents with quote totals, reject mixed selected currencies, and fail closed on incomplete desk availability reads. Added three rate-engine regressions. Checkout-date restriction and public booking inventory/ARI callers still need coordinated fixes. Full CI for this commit pending.

- Third batch: assigned sellable-room dashboard occupancy, accurate housekeeping physical occupancy for checkout/overdue stays, fail-closed dashboard/housekeeping and reception errors, accurate bulk check-in skipped count; two regression tests added. Dashboard and housekeeping detect truncated results but do not yet paginate them; reception pagination and clock timezone fixes pending. CI pending.

- Fourth batch: financial complete-read guards for cashier, night audit and invoice extras, missing regular nightly prices block closing, refreshed posting plan after extensions, no accommodation-only invoice fallback, two regression tests. No production changes. Concurrent night-audit resume lease, full pagination, and actual DB verification still pending.

- Fifth batch: management-only settings and website mutations, selected-hotel validation for legacy definitions and guest writes, management-only currency sync, currency RLS + transactional default switch migration, role/complete-read checks in quote API. Two regression tests (role matrix and source contract). Broader guest/website/hotel table RLS and quote header/night atomicity still pending; UI permissions not yet aligned. Migration requires PostgreSQL verification before deploy. CI pending.

- Sixth batch: consolidate duplicate command palettes into existing keyboard-aware native dialog; closed mobile nav hidden from focus; visible focus and motion preference, stronger text contrast, dynamic shell height, semantic housekeeping/calendar panels, hotel-timezone shell/dashboard clocks and guarded preference storage. Two timezone tests added. Browser/mobile/keyboard QA NOT_RUN; full role-aware navigation and site-wide contrast audit remain pending. CI pending.

- Seventh batch: live POS sales never substitute sample sales; read errors/truncation stop the terminal; use hotel-day interval, remove render-time seeding and unverified catalog facts/modifiers; block unsupported mixed/tip/split/adjustment settlements and non-atomic surcharge writes. Default automatic service charge is now zero. This intentionally disables adjustment settlement until a transactional backend is implemented; standard single-method cash/card/room flows remain. Two source-contract tests added. Demo inventory is still explicitly labelled; real inventory/allergen/recipe backend and nested item pagination are not implemented. Full CI, browser, migration/backup and deployment verification pending.

- Release preflight: confirmed production Netlify fureshotel deploy 6aff1f5abc658bf447db6354 at main 9857568b; production database has currency role helper and migration ledger through VR automation, but no new currency RPC. No production writes. Added real disposable PostgreSQL role/tenant/default-switch checks to existing reference-RLS suite and replay-safe currency policy migration. Do not merge until current CI required gate passes, backup/restore point verified, and Netlify deployment mechanism confirmed. DB migration and application deployment must be coordinated; old deploy ID is application rollback only, not a database backup.

- Release preflight follow-up: prior main CI run 44563000487 had 1 failure of 1228 tests, invoice_folio.sql I7, caused by competing composite NO ACTION and single-column SET NULL constraints. Live read-only catalog confirmed the same constraints. Added forward-only PostgreSQL 15+ column-specific SET NULL migration and updated I7 to assert exact column semantics; cross-tenant link tests, raw delete checks and production append-only/authz guards remain intact. CI PostgreSQL 16 / production 17 supported; no production writes. Earlier PR CI runs were cancelled by newer commits (not full passes). Latest suite must finish before release; backup/restore point remains unverified.

- CI run 49388381551 completed: 1241/1242 passed, no skips; TypeScript passed; only legacy bar-pos-ux assertion for mixed-payment settlement failed after intentional safety gate. Invoice/folio and currency PostgreSQL checks passed. Replace obsolete assertion with preview-only and submit-blocking contract; extract and behavior-test settlement guard for supported methods, unsupported splits/adjustments and invalid amounts. No payment capability re-enabled. Re-run full CI before merge. Production backup/restore point remains unverified.

## Brand identity v1.1
- Added approved geometric SVG wordmarks, symbols and app icons in public/brand; shared BrandLogo on login, legal, demo, PMS and bar POS; updated browser and Apple icons.
- Existing tenant hotel logos and favicon configuration untouched. No database or business logic changes.
- Local full checks blocked by unavailable GitHub clone/network; CI and visual desktop/mobile checks required before merge. Preserve earlier audit and demo work above.
