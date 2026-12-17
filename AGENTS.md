<!-- ZERO-FRICTION-GLOBAL:2026-12-17 -->
# ZERO-FRICTION — Evrensel ürün ve geliştirme standardı

Ürün sahibi kararı: 17 Aralık 2026. Tüm mevcut ve gelecekteki projeler, ajanlar, modüller, arayüzler, entegrasyonlar ve otomasyonlar için zorunlu kabul standardı. Bu belge hedef davranışı tanımlar; uygulanmış veya canlı doğrulanmış özelliklerin listesi değildir. Projeye özgü teknik, güvenlik, bütçe, lisans ve ekip kuralları korunur.

## 1. Amaç: bağla, aç, kullan
Kullanıcı işini yaptırmak için ürünü kullanır; izin, token, bağlantı, port, kimlik veya ayar yönetmek için değil. Karmaşıklık motorun içinde kalır. Yeni özellik, panel, araç veya commit sayısı değil, tamamlanan gerçek iş ve azaltılan kullanıcı müdahalesi başarıdır.

## 2. Varsayılan deneyim
- İlk meşru bağlantı ve sağlayıcının zorunlu izin akışı tamamlandığında, doğrulanmış kapsam içindeki rutin yetenekler kullanıma hazırdır. Aynı yetki için bağımsız model, oda, modül, marka, taslak veya MCP izin düğmeleri ekleme.
- Açık kullanıcı talimatı veya mevcut sınırları belli otomasyon politikası ile yetkili işi gerçekleştir; gereksiz tekrar onayı isteme.
- Bir AI'ın kendi ürettiği talimat, taslak veya önizleme yeni bir dış etki için kullanıcı yetkisi değildir. Yeni sağlayıcı kapsamı, harcama, özel veri aktarımı veya yüksek riskli işlem için gerekli gerçek yetkilendirmeyi koru. Platformun zorunlu kontrollerini aşma.
- Normal kullanımda teknik kimlik, token, terminal veya geliştirici yardımı gerektirme. Tek anlaşılır başlangıç akışı ve doğru hazır/bağlanıyor/müdahale gerekiyor durumları sun. Gelişmiş ayarları tek ikincil alanda topla.
- Kullanıcı kapsamı daraltabilir, bağlantıyı kaldırabilir veya otomasyonu durdurabilir. İptal edilen yetki otomatik olarak geri verilmez.

## 3. Mimari
- Mevcut kimlik, tenant/hesap/oda izolasyonu, sağlayıcı kapsamı, açık talimat ve kalıcı otomasyon politikası merkezi karar mekanizmasında birleştirilir. Aynı iş için paralel izin veritabanı, görev/yayın motoru veya yeni bağımsız onay katmanı oluşturma.
- Sohbet/MCP veya başka bir yetkili kontrol yüzeyi yalnızca kuyruk oluşturmaz; gerçek işin yürütülmesini ve doğrulanmış sonucunu destekler. İş kimliği, durum, gerekirse önizleme ve sağlayıcı makbuzu/kanıt döndür. Kuyruk, taslak, mock ve tamamlanmış iş birbirine karışmaz.
- Secrets güvenli depoda kalır; repo, log ve araç sonuçlarına girmez. Kimlik doğrulama, izolasyon, yetki iptali, acil durdurma, denetim izi ve idempotency korunur. Güvenlik sınırını gevşeterek başarı numarası üretme.
- Mevcut çalışan entegrasyonları koru. Onaysız ek bütçe, ücretli sağlayıcı değişimi veya kota aşımı yok. Harici lisansları koru; referans alınan projeyi kopyalamak yerine uygun özgün kod veya açıkça uyumlu bağımlılık kullan.

## 4. Güncelleme yeniden kurulum değildir
- Kimlik ve kurulum konumunu mümkün olduğunca sabit tut; kullanıcı bağlantıları, tercihleri, görevler, otomasyonlar, geçmiş ve iptaller sürümden bağımsız kalıcı depoda korunur.
- Sürümlü ve tekrar uygulanabilir veri migrasyonu, gerekli yedek, atomik geçiş ve geri dönüş. Kullanıcı verisini silerek hata çözme.
- Geçerli oturum ve tokenları desteklenen resmi yöntemlerle doğrula/yenile; yalnızca gerçekten zorunlu olduğunda tek net müdahale iste. Sürekli geçerlilik garantisi verme.
- Yetkili servisler başlangıç/güncelleme sonrası toparlanır; sınırlı retry/backoff ve doğru hata sınıfları kullan. Kalıcı hatayı saklama. Offline çalışma sınırlarını doğru göster.
- Dayanıklı görev durumu ve güvenli checkpoint: belirsiz dış etkiyi körlemesine tekrar etme, aynı işi iki kez gerçekleştirme. Zamanlama ve kaçırılan iş politikası mevcut motorla uygulanır.

## 5. Geliştirme önceliği
1. Güncel kaynak, kurulu sürüm ve açık PR'ları incele; paralel ajanların kodunu ezme.
2. Mevcut uçtan uca iş akışını gerçek yetkili kullanıcıyla çalıştır. Gereksiz tekrarları kaldır; hatanın kaynağını düzelt.
3. Zamanlanmış görev, ağ kesintisi, yeniden başlatma ve güncelleme sonrasında aynı akışı doğrula.
4. Mevcut bağlantı ve özelliklerde regresyon olmadığını kanıtla.
5. Ancak bu kapılardan sonra yeni özellik, ekran veya platform ekle.

## 6. Zorunlu kabul kriterleri
Uygulanabilir senaryolar ayrı ayrı kanıtlanır: ilk bağlantı sonrası gerçek görev; yeni oturum/yeniden başlatma; ardışık güncelleme ve mümkünse geri dönüş; yetkili uzaktan kontrol ve doğrulanmış sonuç; zamanlanmış işin gerçekten yürütülmesi; kesinti sonrası toparlanma; tekrar denemede mükerrer dış etki olmaması; iptal edilmiş/yanlış hesap, tenant, oda ve acil durdurmanın doğru reddi; yeni kullanıcının geliştirici yardımı olmadan kullanabilmesi.

Test raporunda SOURCE_READY, FIXTURE_PASSED, PLATFORM_BUILD_VERIFIED, LIVE_VERIFIED ve BLOCKED ayrı yazılır. Stub/mock, unit test, CI veya merge canlı kabul yerine geçmez. Gerçek dış etki testi için gerçek yetki gerekir. Hata katmanı, kodu, çözüm ve gerekiyorsa tek kullanıcı müdahalesi açık raporlanır. Projeye uygulanamayan kriter neden uygulanamadığıyla belirtilir.

## 7. Ajan çalışma kuralı
Her işe başlamadan bu standardı ve mevcut proje kurallarını oku. PR öncesi sor: kullanıcıdan bir eylem azalıyor mu, mevcut motor/izin tekrar mı ediliyor, gerçek iş tamamlanıyor mu, güncellemelerde korunuyor mu? Sonuç üretmiyorsa yeni katman ekleme. Kod, test, kurulum ve canlı kabulü ayrı raporla. Projeye özgü branch, review ve release süreçlerine uy. Yeni projelerde bu standardı kök AGENTS.md dosyasına dahil et.

**Kullanıcı için basitlik, sistem için güvenlik, AI için işlevsellik. Bağla. Aç. Kullan.**

---

# Mevcut projeye özgü kurallar (korundu)

# AGENTS.md

Operating guide for AI agents. **Read before any change.**

**Prime directive:** think deep · change small · verify real · handoff compact · chat silent.
**Never invent** facts (routes, content, business logic, env values, pricing). When unknown → write `to verify`, don't guess.

---

## Task loop (every time)

1. **READ** — this file → `.ai/CONTINUATION.md` → recent commits → task files
2. **INSPECT** — framework, package manager, commands (build/test/lint/typecheck), routes, data source, SEO/sitemap setup
3. **PATCH** — smallest safe change that fits existing architecture; reuse existing patterns
4. **VERIFY** — run the real commands; only claim _pass_ if it actually passed
5. **HANDOFF** — overwrite `.ai/CONTINUATION.md` snapshot; update `.ai/MAP.md` too if structure/routes/entry points changed (keep it coarse)
6. **REPLY** — `done` (see Chat output)

---

## Chat output (default = nearly silent)

| Situation             | Reply                                                              |
| --------------------- | ------------------------------------------------------------------ |
| Success               | `done`                                                             |
| Split, needs approval | `devam`                                                            |
| Failure               | `blocked: reason` / `cmd: <failed cmd>` / `need: <next safe step>` |

Same for **PR body**: empty or `done`. PR title carries the meaning.

Write more **only** if: user asks for a report · urgent security/data/deploy risk · manual user action required · continuation state missing/ambiguous.

No status dumps, file-by-file lists, full logs, or "no change in X" notes — details live in `.ai/CONTINUATION.md`, commits, diffs.

---

## Hard rules (always)

- **No invented** routes, content, business rules, env values.
- **No exposed** secrets; never weaken auth, validation, permissions, or RLS.
- **No duplicate** systems — reuse what works; don't rewrite working architecture without strong reason.
- **No broken repo**, no overwriting unrelated user work.
- Env vars → placeholder names only, documented (`PUBLIC_SITE_URL="https://example.com"`).
- Add dependencies only when necessary.
- Never put `try/catch` blocks around imports.
- Do not leave stale `.ai/MAP.md` after structural changes — a stale map is worse than no map.

---

## Conditional rules (apply only when the task touches them — silent in chat if untouched)

- **UI** → semantic HTML, input labels, useful alt text, keyboard + focus states, contrast, mobile, empty/error/loading states. ARIA only when it helps.
- **Public page/route** → unique title, meta description, canonical, OG/Twitter, one H1, readable slug, internal links, schema where useful, hreflang (multilingual), index/noindex decision.
- **New indexable route** → add to sitemap/generator. If excluded → note why.

## i18n (çok dilli — dile dokunan her task'ta)

- Yeni/değişen metin → DE/EN/TR üçü için de çeviri üret. Bir dili eksik bırakma.
- Var olmayan çeviri key'ine atıfta bulunma; key yapısını/isimlerini mevcut desene göre tut.
- Internal enum değerleri İngilizce kalır — enumları çevirme.
- Dile özgü biçimi (tarih, sayı, para, çoğul) her dile uygula.

- **Performance** → no oversized assets, blocking scripts, duplicate fetches, needless re-renders, eager loading of large data.

---

## Task splitting

Too big / risky / translation-sensitive → do **only phase 1**, leave repo stable, write remaining phases to `.ai/CONTINUATION.md`, reply `devam`, **stop**.

On user `devam` → resume the open phase from `.ai/CONTINUATION.md`. Never continue silently.

---

## `.ai/CONTINUATION.md` — snapshot, not diary (overwrite each run)

```md
st: stable|unstable|blocked
phase: done|active|split|blocked
last: "what was just done"
chg:

- f: path/to/file
  a: add|edit|fix|rm|docs|cfg
  n: "short note"
  vfy:
- c: "npm run build"
  r: pass|fail|skip
  next: ["required next action"]
  avoid: ["do-not rule"]
```

Optional keys, only when relevant: `seo map route env db auth dep risk pr`.

Omit empty sections. No secrets, no history, no prose reports.

---

# Project Facts

Fill from **verified repo files only**. Keep current. Don't bloat.

- **Stack:** Next.js App Router (`next` 15.5.7); React 19.1.1 / React DOM 19.1.1; TypeScript strict mode; npm with committed `package-lock.json`; Tailwind CSS 3.4 with CSS variables in `app/globals.css`; Supabase Postgres migrations in `supabase/migrations/`; Supabase Auth via `@supabase/ssr`; protected routes under `app/(app)/`; Server Actions in `server/actions/`; selected API routes under `app/api/`; no CMS found; Vercel deployment documented in `README.md`; no `vercel.json` found; `pdf-lib` dependency; no analytics/payment gateway secrets documented.
- **Commands:** install `npm install`; dev `npm run dev`; build `npm run build`; start `npm run start`; lint `npm run lint`; test `npm test` (`tsx --test tests/*.test.ts`); typecheck `npm run typecheck`; Supabase types `npm run supabase:types` requires `SUPABASE_PROJECT_ID` and Supabase CLI/project access.
- **Structure:** `app/` routes/layout/metadata/sitemap/robots; `app/(auth)/` public auth; `app/(app)/` protected PMS; `app/api/` app API routes; `components/` shared UI/app composition; `components/ui/` primitives; `components/front-office/`, `components/housekeeping/`, `components/payments/`, `components/system/`, `components/windows/`; `lib/` helpers/i18n/dates/Supabase/domain utilities; `server/actions/` write layer; `server/seed-hotel-defaults.ts`; `supabase/` config and SQL migrations; `tests/`; `types/database.ts`; `types/domain.ts`; `docs/`; `newdesign/` reference assets excluded from ESLint; `AGENTS.md`; `.ai/CONTINUATION.md`.
- **Routes:** `/` redirects to `/dashboard`, not in sitemap; `/login` Supabase email/password auth UI, public and indexed in `app/sitemap.ts`; `/auth/confirm` Supabase auth confirmation callback, not indexed; protected app routes under `app/(app)/` are not indexed: `/dashboard`, `/reception`, `/calendar`, `/reservations`, `/reservations/[id]/registration`, `/reservations/[id]/folio`, `/reservations/groups`, `/reservations/groups/[id]/name-list`, `/room-rack`, `/rooms`, `/rooms/[id]`, `/rooms/categories`, `/rooms/available`, `/rooms/type-availability`, `/guests`, `/housekeeping`, `/settings`, `/dashboard/rates`, `/dashboard/rates/calendar`, `/dashboard/rates/rate-plans`, `/dashboard/rates/child-pricing`, `/dashboard/rates/age-policy`, `/invoices`, `/invoices/bulk-create`, `/invoices/credit-control`, `/invoices/[id]`, `/invoices/[id]/pdf`, `/payments`, `/payments/[id]/receipt`, `/front-cash`, `/pos`, `/pos/checks/[id]`, `/bar-pos` (dedicated full-screen bar POS terminal in the `(pos)` route group, auth-protected but outside the PMS shell), `/reports/revenue`, `/reports/folio-operations`; app API routes are not SEO pages: `/api/currencies/sync`, `/api/geo`, `/api/pos/charge`, `/api/rates/quote`, `/api/system/error-log`.
- **SEO / sitemap:** root metadata in `app/layout.tsx` has title `Hotel PMS MVP` and description `Phase 1 foundation for a multi-tenant hotel PMS`; `<html lang>` comes from `getAppLanguage()` in `lib/i18n.ts`; `app/sitemap.ts` uses `NEXT_PUBLIC_SITE_URL` or fallback `https://meinhotel.vercel.app` and currently includes only `/login`; `app/robots.ts` allows `/` and references `${baseUrl}/sitemap.xml`; no Open Graph/Twitter metadata system found beyond default metadata; no structured data system found; no public hreflang system found; protected routes must not be added to sitemap.
- **Env:** `NEXT_PUBLIC_SUPABASE_URL="https://your-project.supabase.co"` for Supabase project URL; `NEXT_PUBLIC_SUPABASE_ANON_KEY="your-anon-key"` for browser-safe anon key; `NEXT_PUBLIC_SITE_URL="https://your-production-domain.example"` optional SEO/deployment base URL; `SUPABASE_PROJECT_ID="your-supabase-project-ref"` for `npm run supabase:types`; never use or document Supabase service-role keys in user-facing app code.
- **Conventions / UI:** App Router route groups `(auth)` and `(app)`; protected PMS routes must remain behind auth checks in `app/(app)/layout.tsx`; global styles in `app/globals.css`; shared primitives in `components/ui/`; app shell in `components/app-shell.tsx`; Tailwind semantic CSS-variable colors include `border`, `background`, `foreground`, `muted`, `card`, `primary`, `destructive`; Supabase clients live under `lib/supabase/`; Server Actions are preferred for PMS writes; use existing validation patterns and `zod` where appropriate; query/load errors should be visible; destructive deletes should use confirmation patterns such as `components/ui/confirm-submit.tsx`; keep internal enum values English and localize labels through i18n helpers/dictionaries; when touching user-facing language, produce DE/EN/TR translations together; pass plain serializable dictionary slices to client components.
- **Business logic (must not break):** tenant isolation via `hotel_id` and RLS through `public.is_hotel_member(hotel_id)`; keep RLS enabled on tenant tables; read/write tenant data through RLS-aware authenticated Supabase clients using anon key and user session; never use service-role key from app code; hotel onboarding must call `public.create_hotel_with_owner(...)` through `server/actions/hotel.ts`; do not split hotel and owner membership creation into separate client/server inserts; `public.create_hotel_with_owner(...)` must remain `SECURITY DEFINER`, set `search_path` explicitly, use `auth.uid()`, and return created hotel UUID; reservation stay intervals are half-open `[check_in, check_out)`; same-day checkout/check-in is allowed; blocking reservation statuses are `confirmed` and `checked_in`; non-blocking statuses include `inquiry`, `cancelled`, `no_show`, `checked_out`; status workflow is server-enforced; check-out sets related room housekeeping status to `dirty`; Postgres exclusion constraints and app-side availability checks both protect against double booking; rooms marked `out_of_order` are excluded from availability where current workflows require it; every tenant-scoped read/write must be scoped to active hotel and RLS-aware session; do not trust client-submitted `hotel_id` for sensitive writes when server can derive hotel from session; do not add public booking engine, channel manager, online check-in, night audit, or broad new modules unless explicitly requested.
- **Known issues / next steps:** README now documents direct `.env.local` creation with safe placeholders; root metadata is generic and should be improved if public marketing pages are added; no Open Graph/Twitter/structured-data system found, acceptable for protected PMS focus but debt for marketing pages; most routes are protected operational PMS routes and sitemap currently only includes `/login`; some historical phase notes in older docs may describe earlier MVP states, so prefer current source and this guide when conflicts exist.

## Recent Changes

## 2026-07-23 — Reservation pricing completion phase 1

chg:

- f: supabase/migrations/202607230002_reservation_pricing_completion_phase1.sql
  a: add
  n: additive separation of agreement_status/posting_status, exact nightly coverage validation in save RPC, and atomic full-stay posting RPC wrapper
- f: server/actions/reservation-pricing.ts
  a: fix
  n: automatic pricing now loads server-side rate-engine quotes; manual blank amounts are rejected and full-stay posting calls the transaction RPC
- f: server/actions/invoices.ts
  a: fix
  n: confirmed snapshot lookup keys off agreement_status so posting no longer makes agreed pricing invisible
- f: tests/reservation-pricing.test.ts
  a: edit
  n: static coverage for status separation, exact-night validation, automatic rate-engine loading and blank manual rejection

next:

- Continue with reservation creation atomic pricing, quote preview UI, per-night editing/corrections, discount operations, posted-folio invoice priority, date/rate-plan reconciliation, full translations, audit timeline, and executable PostgreSQL integration tests.

## 2026-07-23 — Reservation pricing hardening and manual pricing path

chg:

- f: supabase/migrations/202607230001_reservation_pricing_snapshot.sql
  a: fix
  n: pricing migration now has explicit prerequisites, composite tenant/reservation integrity, internal-only totals helper, authorized save/post RPCs, stable accommodation idempotency and free-night posting support
- f: app/(app)/reservations/page.tsx + components/front-office/reservation-detail.tsx + server/actions/reservation-pricing.ts
  a: edit
  n: reservation workspace loads pricing snapshots; Pricing tab can save draft/confirmed manual pricing and post one/all unposted nights through server actions/RPCs
- f: lib/reservation-pricing/calculate.ts + tests/reservation-pricing.test.ts
  a: fix
  n: rate-engine discounts become positive magnitudes, taxes/finals are preserved, manual-total weighting avoids adding discounts, and rate-plan currency regression/security guards are covered
- f: server/actions/invoices.ts
  a: edit
  n: invoice draft creation prefers confirmed reservation pricing snapshots before rate-engine/static fallbacks

next:

- Finish automatic quote preview/snapshot creation, posted-night adjustment corrections, date/rate-plan reconciliation, due/today/next-night posting, full translated pricing UX and disposable PostgreSQL integration tests.


Log **only** meaningful changes: architecture · db · auth/security · deploy · SEO/sitemap · major feature · major refactor · AI protocol. Skip tiny fixes.

## 2026-07-17 — Invoice/Folio reconciliation phase split

chg:

- f: .ai/CONTINUATION.md
  a: docs
  n: scoped additive 170008 reconciliation into safe database/test, application/UI, and verification phases; no production behavior changed

next:

- Implement `202607170008_invoice_folio_reconciliation.sql` coherently with its database tests. Do not modify or reapply 170005, 170006, or 170007; keep checkout delegating to the completed reservation transition.

## 2026-07-17 — Payment recording/fiscalization phase split (audit)

chg:

- f: .ai/CONTINUATION.md
  a: docs
  n: payment/fiscalization audit and safe phased handoff; no production behavior changed

next:

- Implement `202607170005_payment_recording_and_fiscalization_state_machine.sql` only as a coherent migration + server/provider/UI/test phase. Preserve the completed Booking Engine and PMS reservation transaction architecture.

## 2026-07-17 — Payment recording/fiscalization database foundation

chg:

- f: supabase/migrations/202607170005_payment_recording_and_fiscalization_state_machine.sql
  a: add
  n: same-hotel payment/invoice constraints, mandatory hotel-scoped payment idempotency, authenticated creation RPC and service-role fiscal state RPCs; no provider certification behavior added
- f: supabase/tests/payment_recording.sql
  a: add
  n: clean-DB payment tenant/idempotency/privilege/fiscal-state assertions (requires PMS_TEST_DATABASE_URL and psql)

next:

- Refactor the application action and forms to call the payment RPCs only; do not apply the migration to production before reviewing invalid-link diagnostics and regenerating database types after application.

## 2026-07-17 — Payment recording application cutover

chg:

- f: lib/payments/transactions.ts + server/actions/payments.ts
  a: add
  n: typed RPC result mapping and fail-closed payment/fiscal provider orchestration; service role finalizes only provider output
- f: components/payments/payment-form.tsx + components/payments/quick-collect.tsx
  a: fix
  n: forms now receive a stable server-rendered idempotency key before first submit; no effect-time key generation

next:

- Add the localized retry affordance and regenerate `types/database.ts` only after 202607170005 is applied to a database. Keep the temporary server-action metadata cast isolated until then.

## 2026-07-17 — Payment fiscalization retry UX

chg:

- f: app/(app)/payments/[id]/receipt/page.tsx + lib/payments/i18n.ts
  a: edit
  n: DE/EN/TR retry control for pending/failed cash fiscalization; it never creates another payment

next:

- Production verification remains external: apply 202607170005 after intentionally repairing any diagnostic IDs, regenerate types, remove the temporary metadata cast, and run the disposable PostgreSQL suite before release.






## 2026-07-03 — Reservation classification & rules definitions

chg:

- f: supabase/migrations/202607030002_reservation_classification.sql
  a: add
  n: markets, segment_groups, segments (composite same-hotel FK to segment_groups), source_codes, reasons (typed to reservation reason toggles), cancellation_rules — RLS/triggers/indexes via shared loop
- f: supabase/migrations/202607030001_department_groups_and_definition_fields.sql
  a: edit
  n: review fix — department→group FK made composite (hotel_id, department_group_id)→department_groups(hotel_id, id) ON DELETE SET NULL (col) so groups can't cross tenants
- f: lib/validations/settings.ts + server/actions/settings.ts + app/(app)/settings/page.tsx + lib/settings-i18n.ts
  a: edit
  n: 6 schemas + 18 CRUD actions + 6 collapsible settings sections + DE/TR labels/enums; review fix — step="any" on tax2/tax3/exchange_rate/commission_percent/rate_percent
- f: lib/validations/hotel-definition-fields.ts + lib/hotel-definition-i18n.ts + components/settings/hotel-defaults-2.tsx
  a: edit
  n: Setup 03 reservation defaults now reference real tables — resDefSegment→segment, resDefSource→source, +resDefMarket(market); new market/segment/source ref field types
- f: tests/reservation-classification.test.ts
  a: add
  n: schema + Setup-03 reference-wiring coverage

Note: apply migrations 202607030001 (amended) + 202607030002 before these persist. Composite FKs use PG15 `ON DELETE SET NULL (col)`.

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass

## 2026-07-03 — Departments / department groups / revenue codes (Setup 04/05/06)

chg:

- f: supabase/migrations/202607030001_department_groups_and_definition_fields.sql
  a: add
  n: department_groups master table (RLS + trigger); Eptera-parity nullable/defaulted columns on departments (department_group_id FK + invoice/account/extra codes, warehouses, pos order/bkm, 7 pos/service toggles) and revenue_codes (extra code, tax2/tax3, accommodation_tax, discount_allowed, cash register type, revenue main/invoice groups, tax exemption code)
- f: lib/validations/settings.ts + server/actions/settings.ts
  a: edit
  n: departmentGroupSchema + extended department/revenue schemas; department-group CRUD actions; BOOLEAN_DEFINITION_KEYS drives checkbox parsing; extended action key lists
- f: app/(app)/settings/page.tsx + lib/settings-i18n.ts
  a: edit
  n: new department-groups section; Departments form gains group select + all fields; RevenueCodes form gains tax/group/exemption fields; DE/TR labels
- f: tests/definition-fields.test.ts
  a: add
  n: guards department group / department / revenue-code schema coercion, bounds and uuid links

Note: apply the migration before these fields persist against a real DB. departments/revenue_codes/department_groups are accessed untyped, so no type regen needed.

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass

## 2026-07-03 — Hotel definition settings (Setup 01/02/03)

chg:

- f: lib/hotel-definition-i18n.ts + lib/validations/hotel-definition.ts + lib/validations/hotel-definition-fields.ts
  a: add
  n: DE/EN/TR strings, Setup 01/02 per-group Zod schemas, and a Setup-03 field catalog (21 groups, ~200 fields) that generates both schemas and UI; reference fields store real definition UUIDs
- f: server/actions/hotel-definition.ts
  a: add
  n: one saveHotelDefinitionGroupAction for all groups (hidden __group), deep-merges into hotels.settings.hotelDefinition preserving other settings keys (posTheme, operational flags)
- f: components/settings/hotel-definition.tsx + components/settings/hotel-defaults-2.tsx + app/(app)/settings/page.tsx
  a: add
  n: new /settings sections hotel-profile, hotel-defaults, hotel-defaults-2; native <details> accordions; selects wired to existing departments/revenue/room-types/agencies/board+rate types/payment methods/currencies
- f: tests/hotel-definition.test.ts
  a: add
  n: DE/EN/TR key parity, per-field label coverage, group/schema coverage, select-option coverage, catalog schema coercion

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Bar POS LEGO floor builder upgrade

chg:

- f: components/pos/bar/tables-screen.tsx + lib/pos/bar-types.ts
  a: edit
  n: floor layout editor now uses modular table/element objects with pointer drag, resize handles, rotation/layer/lock properties, snap toggle, chair toggle and richer inspector controls
- f: app/(pos)/bar-pos/page.tsx + server/actions/pos.ts
  a: edit
  n: saved posTableLayout parsing/sanitizing preserves rotation, zIndex, locked/style metadata and adds oval table shape support while preserving hotel settings
- f: lib/pos/bar-i18n.ts + tests/bar-pos-ux.test.ts
  a: edit
  n: DE/EN/TR labels and static regression coverage for LEGO-style floor builder controls and persisted metadata

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass
- c: git diff --check
  r: pass

## 2026-07-02 — Bar POS layout editor review tightening

chg:

- f: components/pos/bar/tables-screen.tsx + lib/pos/bar-i18n.ts
  a: edit
  n: floor layout edit mode now includes dividers, labels, selectable/editable layout elements and resize controls for tables/elements with DE/EN/TR labels
- f: tests/bar-pos-ux.test.ts
  a: edit
  n: guards divider/label/resize editor affordances and translation coverage

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass
- c: git diff --check
  r: pass

## 2026-07-02 — Bar POS floor layout and no-table sales

chg:

- f: components/pos/bar/room-charge-screen.tsx + lib/pos/bar-i18n.ts
  a: fix
  n: removed manual transfer category selection; Bar POS room charges now rely on existing POS item department/revenue context and only valid in-house rooms remain listed
- f: lib/pos/bar-types.ts + app/(pos)/bar-pos/page.tsx + server/actions/pos.ts
  a: edit
  n: hotel-scoped posTableLayout settings model with multiple table shapes, layout elements and sanitized save action preserving other hotel settings
- f: components/pos/bar/tables-screen.tsx
  a: edit
  n: visual floor-layout edit mode with move/nudge, create, duplicate, delete, shape/capacity/name edits, walls/zones, save/discard and quick no-table sale action
- f: components/pos/bar/active-order-panel.tsx + components/pos/bar/bar-pos-app.tsx
  a: edit
  n: no-table sales use localized quick/custom labels and no longer force unlabeled orders onto a physical Bar table label
- f: tests/bar-pos-ux.test.ts
  a: edit
  n: guards room-charge category removal, floor layout persistence/shapes, and no-table label flow

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass
- c: git diff --check
  r: pass

## 2026-07-02 — Bar POS operational UX polish

chg:

- f: components/pos/bar/room-charge-screen.tsx + lib/pos/bar-i18n.ts
  a: fix
  n: room-account posting now lists only checked-in in-house rooms, removes the policy block, and uses compact localized empty/selection states
- f: components/pos/bar/payments-screen.tsx
  a: edit
  n: payment flow now has editable mixed-payment allocation lines with live paid/remaining totals and completion blocked until remaining balance is zero
- f: components/pos/bar/settings-screen.tsx
  a: edit
  n: Theme Studio is collapsed behind an open/close settings action instead of occupying the settings screen by default
- f: components/pos/bar/reservations-screen.tsx + app/globals.css
  a: edit
  n: denser in-house reservation rows, stronger room-charge CTA, and light-mode card/input tactile polish
- f: tests/bar-pos-ux.test.ts
  a: add
  n: static regression coverage for policy removal, checked-in room filtering, mixed payment edit flow, collapsible Theme Studio, and DE/EN/TR keys

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass
- c: git diff --check
  r: pass

## 2026-07-02 — POS Theme Studio review fixes

chg:

- f: lib/pos/theme.ts + app/globals.css + tests/pos-theme.test.ts
  a: fix
  n: custom accent contrast now lightens away from dark backgrounds, guards extreme colors, guarantees readable primary button text across presets, and keeps light-mode runtime variables mapped to generated light variables
- f: components/pos/bar/settings-screen.tsx
  a: fix
  n: ThemePreview labels use DE/EN/TR POS strings and reset is enabled/persisted for saved non-default themes
- f: server/actions/settings.ts
  a: fix
  n: operations settings saves now merge existing hotel.settings so saved POS themes are preserved

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass
- c: git diff --check
  r: pass

## 2026-07-02 — POS Theme Studio light-mode premium polish

chg:

- f: lib/pos/theme.ts + app/globals.css
  a: edit
  n: generated light-mode POS palette now uses theme-tinted pearl/ivory surfaces, stronger borders/glows, receipt surfaces and richer page/topbar/sidebar/input depth without changing dark mode or persistence
- f: components/pos/bar/settings-screen.tsx
  a: edit
  n: Theme Studio live preview now participates in the POS light-mode remap and shows selected categories, chart bars, focus rings and receipt CTA using semantic theme variables
- f: tests/pos-theme.test.ts
  a: edit
  n: covers layered light surfaces, themed receipt variable and chart/active elevation outputs

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — POS Theme Studio deep visual integration

chg:

- f: lib/pos/theme.ts + app/globals.css
  a: edit
  n: theme generator now emits stronger active/chart variables plus generated light-mode variables; /bar-pos light mode remaps to hotel accent variables instead of fixed beige/gold
- f: components/pos/bar/*
  a: edit
  n: POS shell, settings, order/product, tables, room charge, payments, reports, stock, reservations and receipt modal now use semantic POS theme variables for selected/active/focus/accent states
- f: tests/pos-theme.test.ts
  a: edit
  n: covers distinct preset accents and light-mode variable generation in addition to HEX safety

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — POS Theme Studio

chg:

- f: lib/pos/theme.ts
  a: add
  n: safe POS accent theme presets, HEX normalization, contrast helpers and generated dark CSS variables for /bar-pos only
- f: components/pos/bar/settings-screen.tsx + components/pos/bar/bar-pos-app.tsx
  a: edit
  n: POS settings now include Theme Studio with preset/custom color UI, live preview, role-gated save/reset and POS-only theme application
- f: server/actions/pos.ts
  a: edit
  n: saves hotels.settings.posTheme per active hotel for owner/admin/general_manager/manager roles; no migration required

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Bar POS German catalog presentation

chg:

- f: lib/pos/bar-demo.ts
  a: edit
  n: adds DE/EN/TR catalog display-name translations for Turkish seeded/demo bar products, pairings, upsells, stock and supply sample rows; German names are served without changing stored product rows
- f: app/(pos)/bar-pos/page.tsx
  a: edit
  n: maps matched seeded bar products through localized presentation names from catalog enrichment
- f: components/pos/bar/product-detail-screen.tsx + components/pos/bar/stock-screen.tsx
  a: edit
  n: upsell and stock/supply demo rows follow active terminal language
- f: tests/bar-pos-i18n.test.ts
  a: add
  n: guards German display names for demo and seeded catalog presentation

vfy:

- c: npm test
  r: pass
- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Bar POS premium visual system (design pass, no logic changes)

chg:

- f: app/globals.css
  a: edit
  n: deeper near-black/gold POS tokens (bg #070503, gold #d6a852/#f2c76b), layered card surface/shadow/glass tokens, textured receipt paper; light theme kept in sync
- f: components/pos/bar/icons.tsx
  a: add
  n: stroke-SVG icon system — PosIcon (UI actions/payment methods) + DrinkIcon (drink/food product glyphs); replaces all emoji across the terminal
- f: components/pos/bar/primitives.tsx
  a: edit
  n: layered PosCard, premium PosButton variants (gold gradient / dark glass / deep red / green) with hover-active-disabled states, PosMetricCard, glyph tiles rendering DrinkIcon
- f: components/pos/bar/* (all screens) + pos-shell.tsx
  a: edit
  n: icon swaps + density/hierarchy polish; atmospheric table floor map (blueprint grid, seat markers, serif area headline); refined topbar/sidebar active states

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Standalone Bar POS terminal (/bar-pos)

chg:

- f: app/(pos)/bar-pos/page.tsx
  a: add
  n: dedicated full-screen bar POS route outside the PMS shell (own (pos) route group, auth via middleware + requireUser/getCurrentHotel); serves real products, pos_tables, open checks, in-house reservations with folio balances and today's settled sales
- f: components/pos/bar/
  a: add
  n: client terminal (dark/gold, TR/DE/EN) with order, product detail (modifiers/upsell), table map, room charge, payments (cash/card/room settle), reports, stock, settings, reservations screens
- f: lib/defaults/master-data.ts
  a: edit
  n: default pack pre-loads the bar menu best sellers (products with category) and the bar floor plan tables; /bar-pos backfills them via seedHotelDefaults when missing
- f: server/actions/pos.ts
  a: edit
  n: settle logic extracted to a single settlePosCheckCore; JSON quick actions added for open/settle/void/move/sync used by the terminal
- f: components/app-shell.tsx
  a: edit
  n: nav entry "Bar POS Terminal" (finance section) opens /bar-pos; legacy /pos stays as POS admin

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

```md
## YYYY-MM-DD — short title

chg:

- f: path
  a: edit
  n: short note
  vfy:
- c: command
  r: pass|fail|skip
```

## 2026-07-02 — Optimistic UI for folio postings

chg:

- f: components/front-office/folio-pending.tsx
  a: add
  n: useOptimistic pending layer (provider/hook/row strip) for folio charges and corrections; reverts automatically when the action's transition completes
- f: components/front-office/product-charge-picker.tsx
  a: edit
  n: product sale posts an instant pending row before awaiting the server action
- f: components/front-office/folio-actions-panel.tsx
  a: edit
  n: manual charge and correction forms post pending rows; amounts previewed via shared displayToCents
- f: lib/validations/folio.ts
  a: edit
  n: displayToCents exported for client preview; server schema remains source of truth

Policy: payments, invoices, reservation status transitions and room assignment stay confirmation-first — never make money/inventory actions optimistic. Housekeeping board and POS check panel already had optimistic updates.

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Folio posting latency cut (query waterfall collapsed)

chg:

- f: server/actions/folio.ts
  a: edit
  n: postFolioChargeFromProduct runs reservation guard and product lookup in parallel
- f: app/(app)/reservations/page.tsx
  a: edit
  n: list, balance and selected-reservation detail queries fire as one parallel stage keyed on the URL param instead of three sequential stages; this page is the redirect target of every folio posting

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Country dropdown + auto defaults on save, team add-by-email with roles

chg:

- f: lib/countries.ts
  a: add
  n: ISO country code list with Intl.DisplayNames-localized options (server-side only)
- f: server/actions/settings.ts
  a: edit
  n: property save auto-applies the saved country's default pack; addMemberByEmailAction (owner-gated) adds registered users to the team via SECURITY DEFINER RPC
- f: supabase/migrations/202607020001_team_roles_member_add.sql
  a: add
  n: extends hotel_members role catalog (owner/manager/front_office/housekeeping/accounting/staff) and adds add_hotel_member_by_email; no client INSERT policy on hotel_members
- f: app/(app)/settings/page.tsx
  a: edit
  n: country select in property + team add form with localized role labels

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Dashboard hydration fix (React #418)

chg:

- f: components/dashboard/dashboard-screen.tsx
  a: fix
  n: time-derived header text (greeting, date, clock, shift) renders a stable placeholder until mounted instead of `now ?? new Date()`, so server and client markup match
- f: components/app-shell.tsx
  a: fix
  n: top-bar date moved from render-time Intl.DateTimeFormat(new Date()) into the mounted clock effect (server vs Safari ICU/timezone output differed)

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-02 — Country default packs (Austria) + idempotent backfill

chg:

- f: lib/defaults/master-data.ts
  a: add
  n: adds room type, age band and rate plan defaults plus the AUSTRIA_DEFAULTS country pack with getCountryDefaults(country); AT is the first pack and current fallback
- f: server/seed-hotel-defaults.ts
  a: edit
  n: seed is country-aware and row-level idempotent (insert-missing-only per table) so it also backfills existing hotels; seeds room_types, age_bands, rate_plans linked to board types, departments and taxes
- f: server/actions/settings.ts
  a: add
  n: applyCountryDefaultsAction backfills the country pack for the current hotel from Settings → property
- f: tests/master-data.test.ts
  a: edit
  n: guards definition linkage (meal plans → board types, age band coverage, Austria pack shape)

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-01 — Localized sidebar grouping fix

chg:

- f: components/app-shell.tsx
  a: fix
  n: sidebar section grouping now uses active DE/EN/TR dictionary labels instead of Turkish-only literals
- f: tests/app-shell-navigation.test.ts
  a: add
  n: guards app shell sidebar groups against Turkish-only section literals

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-01 — Repeatable demo setup and smoke coverage

chg:

- f: docs/DEMO_SETUP.md
  a: add
  n: short safe checklist for preparing a clean authenticated Supabase demo environment
- f: README.md
  a: docs
  n: links demo setup and demo flow docs from the demo workflow section
- f: tests/demo-readiness.test.ts
  a: add
  n: static smoke coverage for demo setup docs, demo scripts, and safe default seed posture

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-07-01 — Demo stabilization docs, shell i18n, dependency pins, safety tests

chg:

- f: README.md
  a: docs
  n: describes current demo-ready PMS core honestly and removes stale future-phase claims
- f: docs/DEMO_FLOW.md
  a: docs
  n: adds compact operational demo path for core workflow
- f: lib/i18n.ts
  a: edit
  n: moves app-shell navigation labels/sections into DE/EN/TR dictionary keys
- f: lib/reservations/stay-sync.ts
  a: add
  n: centralizes reservation-to-room-stay/stay-guest status mapping for tests and actions
- f: package.json
  a: cfg
  n: replaces latest/ranged dependency declarations with lockfile-resolved exact versions
- f: tests/reservation-stay-sync.test.ts
  a: add
  n: covers room stay, stay guest, guest card, and room-clearing safety expectations
- f: tests/sitemap.test.ts
  a: add
  n: guards protected PMS routes from sitemap inclusion

vfy:

- c: npm test
  r: pass
- c: npm run typecheck
  r: pass
- c: npm run lint
  r: pass
- c: npm run build
  r: pass

## 2026-06-28 — Silent chat and minimal PR output

chg:

- f: AGENTS.md
  a: docs
  n: final chat defaults to `done`/`devam`; PR bodies default to empty or `done`; continuation remains compact snapshot
- f: .ai/CONTINUATION.md
  a: docs
  n: latest snapshot records silent chat and minimal PR defaults

vfy:

- c: npm run lint
  r: pass

## 2026-06-27 — Common AI collaboration protocol added

chg:

- f: AGENTS.md
  a: docs
  n: added structured project operating guide
- f: .ai/CONTINUATION.md
  a: docs
  n: added first handoff state

vfy:

- c: npm run lint
  r: pass
- c: npm run typecheck
  r: pass
- c: npm test
  r: pass
- c: npm run build
  r: pass

next:

- Add `.env.local.example` with safe placeholders if desired.

## 2026-07-17 — Invoice/Folio reconciliation database phase

chg:

- f: supabase/migrations/202607170008_invoice_folio_reconciliation.sql
  a: add
  n: composite folio tenant FKs, checkout override audit/RLS, strict invoice/credit idempotency and snapshot diagnostics

next:

- Run the disposable PostgreSQL suite before applying 170008; never reapply 170005–170007.
