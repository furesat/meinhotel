# Elektraweb Özellik Paritesi — Faz Planı

> Kaynak: `Allproject.md` (Elektraweb PMS özellik dökümü).
> Hedef: Bu dökümandaki **tüm** ekran ve davranışları MeinHotel'de karşılamak —
> ama her birini **daha iyi** yapmak (daha temiz veri modeli, daha hızlı UI,
> tek ekran iş akışı, çok dilli DE/EN/TR, gerçek RLS çoklu kiracı).

Bu plan canlı bir dökümandır. Her faz tamamlandığında "Durum" kolonu güncellenir
ve `AGENTS.md`'ye bir not satırı eklenir.

---

## 0. İlkeler ("spec'ten daha iyi" ne demek?)

1. **Tek kaynak doğruluğu (single source of truth).** Müsaitlik, bakiye ve folyo
   hesabı tek bir paylaşılan modülden gelir; ekranlar bunu tüketir, kopyalamaz.
2. **Tek ekran iş akışı.** Elektraweb'de işlem çoğu zaman yeni pencere açar; biz
   bağlam menüsü + workspace çekmecesi ile aynı ekranda bitiririz.
3. **Performans bütçesi.** Liste/grid etkileşimleri için ~300ms hedefi; ağır
   hesaplar `useMemo` / server tarafı agregasyon.
4. **Çok dillilik.** Tüm yeni metinler DE/EN/TR sözlüğünden gelir; enum'lar
   İngilizce kalır.
5. **Çoklu kiracı + RLS.** Her yeni tablo `hotel_id` + RLS (`is_hotel_member`).
6. **Geriye dönük güvenli migration.** Yeni kolon/tabloların yokluğunda ekran
   çökmeden eski şemaya düşer (mevcut `isMissingDefinitionSchemaError` deseni).

---

## Mevcut Durum (bizde zaten olan)

| Alan | Durum |
| --- | --- |
| Çoklu kiracı + Auth + RLS | ✅ |
| Oda kategorileri / odalar / HK durumu | ✅ |
| Misafir kartı + arama + profil (Faz 6) | ✅ |
| Rezervasyon CRUD + statü akışı + çift rezervasyon koruması | ✅ |
| Takvim / oda planı (7/14/30 gün) | ✅ |
| Oda Rack + Housekeeping board | ✅ |
| Folyo + Ödemeler + Faturalar + fiskalizasyon dikişi | ✅ |
| Ön büro liste (sekme/filtre/kolon/sıralama/aksiyon menüsü) | ⏳ temel var, derinleşecek |
| Ayarlar merkezi + Tanımlar merkezi (Faz 7/9) | ✅ |
| Fiyatlandırma → faturaya akış (rate engine + manuel) | ✅ (aşağıdaki not) |

---

> **Fiyat kaynağı (2026-06-21):** `createInvoiceFromReservation` konaklama
> fiyatını şu öncelikle belirler: **manuel girilen gecelik fiyat** → **rate
> engine** (`rate_calendar`/`calculateQuote`, kategori `room_categories.room_type_id`
> ile oda tipine bağlıysa) → **kategori `base_price_cents`** (yedek). Rezervasyonda
> `rate_plan_id` yoksa otelin ilk aktif rate planı kullanılır. Kategori→oda tipi
> bağlama Settings → Kategoriler'de yapılır.
>
> **Rate engine kolunda promosyon + vergi (2026-06-21):** Rate engine fiyatladığında
> promosyon indirimi negatif konaklama kalemi, motorun *eklenen* (non `included_in_price`)
> vergileri ayrı vergi kalemi olur; `included_in_price` vergiler gecelik brütün içinde
> kalır. Motor vergisi ürettiğinde otelin düz `city_tax_cents` kalemi bastırılır
> (çift vergi yok). Sonuç: fatura `total_gross` = rate engine teklif toplamı
> (`subtotal − discount + tax`). Manuel/yedek kolda fatura kendi `tax_rate_percent`
> + ayrı şehir vergisi modelini korur.
>
> **Ekstra satışlar — folyoya ürün işleme (2026-06-21):** Tanımlı ürünler
> (bar, restoran, geç çıkış vb. — Settings → Ürünler, gelir kodu/departman/vergi
> ile) artık rezervasyon folyosuna doğrudan satılabilir. `postFolioChargeFromProduct`
> fiyatı/vergiyi/gelir yönlendirmesini **sunucuda** üründen çözer (client sadece
> ürün + adet seçer); `folio_entries.product_id/revenue_code_id/department_id`
> doldurulur (departman bazlı gelir raporu için). Eski çalışmayan `ArticlePickerWindow`
> mock'u ve Settings'teki yinelenen basit ürün editörü kaldırıldı.
>
> **POS-ready + gelir raporu (2026-06-21):** `folio_entries`'e `source`
> (varsayılan `front_desk`; ileride bar/restoran kasası `pos`) + `external_ref`
> (POS adisyon no) kolonları eklendi; `postFolioChargeFromProduct` opsiyonel
> source/external_ref kabul eder — POS gelecek hafta aynı dikişten yazar.
> Yeni `/reports/revenue` ekranı folyo borçlarını departman + gelir koduna göre
> gruplar, net/vergi/brüt ve **kaynak bazlı** (ön büro vs POS) döküm verir
> (saf `aggregateRevenue` + birim testler). Folyo ürün satış formuna anlık
> brüt/vergi önizlemesi (client `ProductChargePicker`) eklendi. Navigasyona
> "Raporlar" sekmesi.
>
> **POS (2026-06-21):** Tam çalışan, geliştirilebilir satış noktası modülü.
> Tablolar: `pos_outlets` (bar/restoran/oda servisi + gelir kodu/departman
> varsayılanları), `pos_checks` (adisyon: açık/kapandı/iptal, oda bağlama),
> `pos_check_items` — hepsi RLS'li. Akış: çek aç → ürün/serbest kalem ekle →
> kapat. Kapanış: **odaya** (folyoya `source='pos'`, `external_ref=check`,
> kalem başına gelir yönlendirmeli → gelir raporuna düşer), **nakit** veya
> **kart** (walk-in). Saf `posCheckTotals`/`canSettlePosCheck` + birim testler.
> `/pos` (satış noktaları, açık çekler, bugünkü satış özeti) ve
> `/pos/checks/[id]` sayfaları; DE/EN/TR. **Genişletme noktaları:** `table_label`
> sonradan ayrı `pos_tables` tablosuna çıkarılabilir; harici POS terminalleri
> aynı server action / folyo dikişinden (`source='pos'`) yazabilir; walk-in
> nakit satışları ileride gelir raporuna union edilebilir.
>
> **Harici POS API (2026-06-21):** `POST /api/pos/charge` harici bir terminalin
> satışları doğrudan misafir folyosuna yazmasını sağlar. Kimlik: `Authorization:
> Bearer <supabase_access_token>` (terminal Supabase Auth ile giriş yapar) veya
> uygulama oturum çerezi — **RLS personel kullanıcısı olarak uygulanır, service-role
> gerekmez**, çok kiracılı güvenlik korunur. Gövde:
> `{ reservationId, items:[{ productId, quantity }], externalRef?, source?='pos', postingDate? }`.
> Fiyat/vergi/gelir yönlendirmesi sunucuda üründen çözülür (`buildPosFolioEntries`,
> saf + testli); satırlar `folio_entries`'e `source='pos'` ile yazılır → gelir
> raporuna düşer. Yanıt: `{ posted, totalCents, currency, postingDate }`.

---

## Faz Yol Haritası

| Faz | Kapsam | Allproject.md karşılığı | Durum |
| --- | --- | --- | --- |
| **1** | **Önbüro Kontrol Paneli: operasyonel sekmeler, renk kodlama, gelişmiş filtreler** | Bölüm 2 (Filtreler), 3 (Sekmeler), 4 (Renkler) | ✅ **Tamamlandı** |
| **2** | **Eylem motoru + Boş Oda Listesi + Oda Tipi Müsaitlik** | Bölüm 5 (Eylemler), Boş Oda, Oda Tipi Müsaitlik | ✅ **Tamamlandı** |
| **3** | **Folyo & faturalandırma derinleştirme (liste üzerinden harcama/ödeme, folyo kilidi, proforma, toplu fatura, kredi kontrol)** | Fatura ekranları, Folyo Routing | ✅ **Tamamlandı** |
| 4 | Ön Ödeme, Depozit, Paketler, Grup/Share/Periyodik Rezervasyon, İsim Listesi, Satış Blokları | İlgili bölümler | ⏳ **Başladı: grup rezervasyonları** |
| 5 | Kat Hizmetleri tam modül (HK Oda İşlemleri, Minibar, Turn Down, Oda Değişim, Kapalı Oda, Kayıp/Bulunan, Maid) | KAT HİZMETLERİ | ⏭️ |
| 6 | Operasyon (İşler/Görev, Otel/Havaalanı Transfer, Uyandırma, Hatırlatmalar, Misafir Bonus, Planlı Oda Değişimi) | Operasyon Yönetimi | ⏭️ |
| 7 | F&B / Restoran (Misafir kontrolü, Pansiyon Forecast, Restoran Rez., Alerjen, Online sipariş/etkinlik, Adisyon) | Restoran bölümleri | ⏳ POS temeli yapıldı |
| 8 | Stok / Satınalma (Stoklar, Satıcılar, İrsaliye, Fatura, Fiş, Talep, Tüketim, Depo) | Stok bölümü | ⏭️ |
| 9 | Muhasebe / Finans (Hesap Planı, Fiş, Mizan, Yaşlandırma, Beyanname, Mali Tablo, Bütçe) | Muhasebe bölümü | ⏭️ |
| 10 | Online / Temassız misafir, CRM, Kanal Yöneticisi, Booking Engine | Temassız/online bölümler | ⏭️ |

---

## Agent Handoff — Bir Sonraki Ajan İçin Tam Bağlam

> Bu bölüm, projeyi devralan herhangi bir ajanın sıfırdan çalışabilmesi için
> yazılmıştır. Kod tabanını yeniden keşfetmeye gerek kalmadan doğrudan katkı
> sunabilmek için her şey burada.

### Teknik Yığın

| Katman | Teknoloji |
| --- | --- |
| Framework | Next.js 15 App Router (RSC + Server Actions) |
| Dil | TypeScript (strict) |
| Stil | Tailwind CSS v3 — `rounded-xl`, `border`, `bg-slate-50`, `text-blue-700` |
| İkonlar | `lucide-react` — her zaman `aria-hidden="true"` ile |
| Veritabanı | Supabase Postgres + RLS (`is_hotel_member` policy) |
| Auth | Supabase Auth |
| Deploy | Vercel |

### Çalışma Kuralları

1. **Her yeni string** `lib/i18n.ts` içinde DE (kaynak) → EN → TR sırasıyla eklenmeli. DE şeması `Dictionary` tipini belirler; EN ve TR buna uymak zorunda.
2. **Her mutasyon** `server/actions/` altında `"use server"` direktifli server action olmalı. Client'tan doğrudan DB çağrısı yapılmaz.
3. **Her yeni tablo** `hotel_id` kolonu + `is_hotel_member` RLS policy içermeli.
4. **Migration yokluğuna düşüş:** Opsiyonel tablolar için `isMissingDefinitionSchemaError()` pattern'ı kullanılır (`app/(app)/reservations/page.tsx` örneğine bakılır).
5. **Çalışma dalı:** `claude/great-darwin-hsyfao` — tüm geliştirme bu dalda yapılır, PR ile main'e girer.
6. **Test / lint / typecheck:** Her commit'ten önce `npm test && npm run typecheck && npm run lint` yeşil olmalı.
7. **Tasarım sistemi:** Mevcut deseni bozmadan ekle. Tailwind class'larını inline renk/boyut tercihlerine değil tasarım tokenlarına (`rounded-xl`, `text-blue-700`, `bg-slate-50` vb.) dayandır. Lucide React dışında ikon kütüphanesi ekleme.
8. **Yorum politikası:** Yorum ekleme; WHY (neden) açıkça olmayan bir kısıtsa kısa bir satır yeter.

### Kritik Dosyalar

| Dosya | Amaç |
| --- | --- |
| `lib/i18n.ts` | DE/EN/TR sözlüğü — yeni string burada başlar |
| `lib/front-office/metrics.ts` | Rezervasyon hesap mantığı — `filterReservations`, `reservationAccent`, `calculateDashboard` |
| `lib/front-office/availability.ts` | Boş oda ve oda tipi müsaitlik saf fonksiyonları |
| `server/actions/reservations.ts` | Rezervasyon server action'ları — status akışı, çift-rezervasyon koruması, yeni eylemler |
| `components/front-office/reservations-list.tsx` | Ana rezervasyon listesi — sekmeler, filtreler, renkler, sıralama |
| `components/front-office/reservation-actions.tsx` | Aksiyonlar menüsü — mobil sheet + desktop dropdown |
| `components/front-office/reservation-detail.tsx` | Rezervasyon detay workspace modal'ı |
| `components/front-office/move-dates-form.tsx` | "Başka Tarihe Taşı" inline modal form |
| `app/(app)/reservations/page.tsx` | Rezervasyon sayfası — veri çekme + modal yönetimi |
| `app/(app)/rooms/available/page.tsx` | Boş Oda Listesi sayfası |
| `app/(app)/rooms/type-availability/page.tsx` | Oda Tipi Müsaitlik 7-gün matrisi |
| `components/app-shell.tsx` | Navigasyon sidebar |
| `supabase/migrations/` | DB migration'ları — her yeni tablo için buraya eklenir |
| `tests/front-office.test.ts` | Ünit testler — her yeni hesap mantığı için test ekle |
| `Allproject.md` | Elektraweb spec dökümü (Türkçe) — yapılacak özelliklerin kaynağı |

### Mevcut URL Yapısı

| Route | İçerik |
| --- | --- |
| `/dashboard` | Bugünün özeti (doluluk, girişler, çıkışlar, HK durumu) |
| `/reservations` | Ana rezervasyon listesi + modal (selected/new/moveDates param) |
| `/reservations?selected=<id>` | Rezervasyon detay workspace modal |
| `/reservations?selected=new` | Yeni rezervasyon oluşturma modal |
| `/reservations?moveDates=<id>` | Tarih taşıma modal |
| `/calendar` | Oda planı takvimi (7/14/30 gün) |
| `/room-rack` | Canlı oda kartları |
| `/rooms/available` | Boş Oda Listesi (tarih aralığı filtresi) |
| `/rooms/type-availability` | Oda Tipi Müsaitlik 7-gün matrisi |
| `/guests` | Misafir kayıt defteri |
| `/housekeeping` | HK durum board'u |
| `/invoices` | Fatura listesi |
| `/payments` | Ödeme listesi |
| `/settings` | Otel ayarları + oda/kategori tanımları |

### Server Action Kalıpları

```typescript
// Standart server action şablonu
"use server";
export async function doSomething(formData: FormData) {
  const hotelId = await currentHotelId();          // Auth + hotel kontrolü
  const id = formString(formData, "id");           // FormData helper
  const supabase = await createClient();
  // ... iş mantığı ...
  revalidateFrontOffice();                         // Cache temizle
  redirect("/reservations");                       // veya actionError(path, msg)
}
```

`actionError(path, message)` — redirect ile hata iletir (exception fırlatmaz, return yapar gibi çalışır — ardına kod yazma).

### i18n Ekleme Kalıbı

1. `const de = { ... }` bloğuna yeni key ekle (DE = kaynak şema).
2. Aynı key'i `const en: Dictionary = { ... }` bloğuna ekle.
3. Aynı key'i `const tr: Dictionary = { ... }` bloğuna ekle.
4. `npm run typecheck` — Dictionary uyumsuzluğunu anında yakalar.

### Migration Kalıbı

```sql
-- supabase/migrations/<timestamp>_<isim>.sql
create table public.<tablo> (
  id uuid primary key default gen_random_uuid(),
  hotel_id uuid not null references public.hotels(id) on delete cascade,
  -- ... kolonlar ...
  created_at timestamptz not null default now()
);

alter table public.<tablo> enable row level security;

create policy "hotel members can manage <tablo>"
  on public.<tablo> for all
  using (is_hotel_member(hotel_id))
  with check (is_hotel_member(hotel_id));
```

---

## Faz 1 — Önbüro Kontrol Paneli (DETAY)

**Amaç:** Elektraweb'in en çok vurguladığı ekranı (Önbüro Kontrol Paneli)
operasyonel olarak tam parite + daha temiz hâle getirmek. Şema değişikliği
gerektirmez; mevcut alanlardan türetilir → düşük risk, yüksek görünür değer.

### 1.1 Operasyonel sekmeler (Bölüm 3)
Mevcut alanlardan türetilebilen tüm statü sekmeleri eklenir:

| Sekme | Tanım | Türetme |
| --- | --- | --- |
| Bekleyen | Kesinleşmemiş | `status = inquiry` |
| Rezervasyon | Girişi gelmemiş | `confirmed` & `check_in >= today` |
| Beklenen Girişler | Bugün giriş, henüz girmemiş | `check_in = today` & `confirmed` |
| Gerçekleşen Gelişler | Bugün giriş yapılmış | `check_in = today` & `checked_in` |
| Konaklayan | İçeride | `checked_in` & tarih kapsıyor |
| Beklenen Çıkışlar | Bugün çıkış, henüz çıkmamış | `check_out = today` & `checked_in` |
| Bugün Ayrılanlar | Bugün çıkış yapılmış | `check_out = today` & `checked_out` |
| Ayrılanlar | Tüm çıkışlar | `checked_out` |
| NoShow | Gelmedi | `no_show` |
| İptal | İptal | `cancelled` |
| Bugün Oluşturulan | Bugün kaydedilen | `created_at` günü = today |
| Hepsi | İptal/no-show hariç tüm yaşam döngüsü | — |
| Hepsi + İptal | Gerçekten her şey | — |

Her sekmede **canlı sayaç rozeti** gösterilir (spec'te yok → daha iyi).

### 1.2 Renk kodlama (Bölüm 4)
Merkezî `reservationAccent()` yardımcı fonksiyonu satır + misafir-adı rengini
üretir:
- **VIP** → yeşil satır tonu.
- **Repeat (tekrar gelen)** → sarı satır tonu; tekrar sayısı arttıkça koyulaşır.
- **Kara liste (grey list)** → misafir adı siyah/koyu.
- **Sorunlu/iç uyarı** → misafir adı koyu kırmızı.

Kullanıcıya bir **renk açıklama lejantı** gösterilir.

### 1.3 Gelişmiş filtre paneli (Bölüm 2)
Mevcut alanlara karşılık gelen filtreler (katlanabilir panelde):
Geliş tarihi (from/to), Ayrılış tarihi (from/to), Konaklama tarihi (belirli gün),
Uyruk, Oda No, Misafir, Durum, VIP, Repeat. (Acente/market/segment/pansiyon gibi
tanım-bağımlı filtreler Faz 2'de tanım entegrasyonu ile gelir.)

### 1.4 Dokunulan dosyalar
- `lib/front-office/metrics.ts` — yeni filtre türleri, `filterReservations`,
  `buildRepeatCounts`, `reservationAccent`, `countByFilter`.
- `components/front-office/reservations-list.tsx` — sekme barı + sayaçlar +
  renkli satırlar + gelişmiş filtre paneli + lejant.
- `app/(app)/reservations/page.tsx` — `created_at` select'e eklenir; filtre
  parse genişler; yeni etiketler.
- `lib/i18n.ts` — DE/EN/TR yeni sekme/filtre/lejant etiketleri.
- `tests/front-office.test.ts` — yeni filtre ve accent testleri.

### 1.5 Kabul kriterleri
- [ ] Tüm operasyonel sekmeler doğru kayıtları listeler, sayaçlar doğru.
- [ ] VIP/repeat/uyarı satırları doğru renklenir; lejant görünür.
- [ ] Gelişmiş filtreler tekil ve birleşik çalışır; "Sıfırla" hepsini temizler.
- [ ] `npm run typecheck`, `npm run lint`, `npm test` yeşil.
- [ ] DE/EN/TR tam; sabit (hardcoded) metin yok.

---

## Faz 2 — Eylem Motoru + Boş Oda Listesi + Oda Tipi Müsaitlik (DETAY)

**Tamamlandı.** Aşağıdakiler hayata geçirildi:

- **Oda Ver** (`assignRoomAuto`) — çakışmasız ilk odayı otomatik atar (server action).
- **Oda No Temizle** (`clearRoomAssignment`) — oda atamasını kaldırır; aktif/çıkmış konaklamalarda engellenir.
- **Başka Tarihe Taşı** (`moveReservationDates`) — yeni tarihler için tam müsaitlik kontrolü ile kartı açmadan tarih değiştirir; `/reservations?moveDates=<id>` URL kalıbıyla modal açar.
- **Boş Oda Listesi** (`/rooms/available`) — tarih + kategori + kat filtreli sunucu-side sayfa; renk-kodlu müsaitlik rozetleri.
- **Oda Tipi Müsaitlik** (`/rooms/type-availability`) — kategoriye göre 7-günlük matris; yeşil/sarı/kırmızı renk skalası.
- `lib/front-office/availability.ts` — `buildAvailableRooms()` ve `buildTypeAvailabilityMatrix()` saf fonksiyonları.

---

## Faz 3 — Folyo & Faturalandırma Derinleştirme (DETAY)

**Tamamlandı.** Liste aksiyonlarından harcama/ödeme girişleri folyo ve ödeme sekmelerine doğrudan bağlandı; rezervasyon folyoları kilitlenebilir/açılabilir hale geldi; kilitli folyo harcama ve ödeme yazmayı engeller; folyo PDF rotası `?type=proforma` ile PROFORMA çıktısı üretir; `/invoices/bulk-create` toplu taslak fatura üretir; `/invoices/credit-control` açık bakiye takibi sağlar.

**Hedef:** Elektraweb §Fatura, §Folyo Routing, §Kredi Kontrol ekranlarını MeinHotel'de daha temiz şekilde karşılamak.

### 3.1 Harcama & Ödeme — Liste Üzerinden Giriş
Elektraweb'de "Harcama Gir" ve "Ödeme" aksiyonları rezervasyon kartını açmadan liste üzerinden yapılabiliyor. Yapılacak:
- `ReservationMenuItems` içine "Harcama Gir" ve "Ödeme Al" menü öğeleri ekle.
- Her biri mevcut `/reservations?selected=<id>&tab=folio` formuna pre-fill yapan link veya küçük inline form olabilir.
- Alternatif: `?quickCharge=<id>` ve `?quickPayment=<id>` URL kalıplarıyla modal (MoveDatesForm gibi).

### 3.2 Folyo Kilitleme / Kilit Açma
- `reservations` tablosuna `folio_locked boolean default false` kolonu ekle (migration).
- `lockFolio` ve `unlockFolio` server action'ları yaz.
- `FolioCard` bileşeninde kilitli folyo için yazma işlemlerini engelle.
- Aksiyon menüsüne "Folyoyu Kilitle / Kilit Aç" ekle (duruma göre biri gösterilir).

### 3.3 Proforma Fatura
- Mevcut `createInvoiceFromReservation` action'ı zaten draft fatura üretiyor.
- "Proforma" = header'da "PROFORMA" damgası olan basılı PDF. `app/(app)/reservations/[id]/folio/page.tsx` içinde `?type=proforma` param ile mevcut PDF şablonunu genişlet.

### 3.4 Toplu Fatura Oluşturma
- Yeni sayfa: `/invoices/bulk-create`
- Faturası olmayan rezervasyonları listele, checkbox ile seç, "Seçilileri Faturalandır" butonu → `bulkCreateInvoices` server action.

### 3.5 Kredi Kontrol Listesi
- Yeni sayfa: `/invoices/credit-control`
- Bakiyesi sıfırdan büyük (ödenmemiş) faturaları listele.
- "Fatura Kes" aksiyonu buradan da tetiklenebilir.

### 3.6 Dokunulacak dosyalar
- `supabase/migrations/<ts>_folio_lock.sql` — `folio_locked` kolonu
- `server/actions/reservations.ts` — `lockFolio`, `unlockFolio`
- `server/actions/invoices.ts` — `bulkCreateInvoices`
- `components/payments/folio-card.tsx` — kilit durumu UI
- `components/front-office/reservation-actions.tsx` — yeni menü öğeleri
- `app/(app)/invoices/bulk-create/page.tsx` — yeni sayfa
- `app/(app)/invoices/credit-control/page.tsx` — yeni sayfa
- `lib/i18n.ts` — DE/EN/TR yeni string'ler

### 3.7 Kabul kriterleri
- [x] Folyo kilitleme → folio-card yazma alanları disabled/hidden olur.
- [x] Toplu fatura → seçili her rezervasyon için draft invoice oluşur.
- [x] Kredi kontrol listesi → bakiye > 0 olan tüm açık faturalar listelenir.
- [x] Tüm kontroller (`typecheck`, `lint`, `test`, `build`) yeşil.

---

## Faz 4 — Ön Ödeme, Depozit, Grup/Share Rezervasyon (DETAY)

**Hedef:** Allproject.md §Ön Ödeme, §Depozit, §Grup Rezervasyon ekranları.

### 4.1 Ön Ödeme (Pre-payment)
- `reservation_prepayments` tablosu: `id, hotel_id, reservation_id, amount_cents, currency, paid_at, method, notes`.
- Server action: `addPrepayment(formData)`.
- Rezervasyon detay modal'ına "Ön Ödemeler" sekmesi ekle.
- Dashboard'da "Ön Ödemeli" sayacı.

### 4.2 Depozit
- `reservation_deposits` tablosu veya `folio_entries.entry_type = 'deposit'` ile mevcut folyo altyapısına ekle.
- Aksiyon menüsüne "Depozit Al" ekle; folyo ekranında depozit satırı göster.

### 4.3 Grup Rezervasyon
**Başlandı / kısmen tamamlandı (2026-06-20):**
- `reservation_groups` tablosu eklendi: `id, hotel_id, name, notes, created_at, updated_at`; RLS `is_hotel_member(hotel_id)` ile tenant izolasyonlu.
- `reservations.group_id uuid references reservation_groups(id) on delete set null` kolonu eklendi.
- `/reservations/groups` korumalı sayfası eklendi: grup oluşturma, gruba/gruptan rezervasyon atama, grup altındaki rezervasyonları açma.
- Grup folyo ilk sürümü, bağlı rezervasyonların mevcut folio/payment bakiyelerini aggregate eder.
- Grup isim listesi çıktısı eklendi: `/reservations/groups/[id]/name-list` bağlı rezervasyonların primary + additional misafirlerini oda/konaklama/iletişim/uyruk/belge alanlarıyla yazdırılabilir tablo olarak gösterir.
- Sonraki adım: grup folyo routing ve share reservation bağlantıları.

### 4.4 Share Rezervasyon
- `reservations.share_with uuid references reservations(id)` kolonu veya `reservation_shares` tablosu.
- İki rezervasyon birbirine bağlandığında folyo yönlendirmesi ortak olabilir.

### 4.5 Periyodik Rezervasyon
- UI: tarih aralığı + tekrar aralığı (her N gün) gir → N adet rezervasyon oluştur.
- `createPeriodicReservations(formData)` server action — döngüde `createReservation` çağırır.

### 4.6 İsim Listesi
- `reservations.adults` yerine `reservation_guests` tablosuna ek misafir bilgisi (şu an mevcut; eksik: ad/soyad zorunluluğu yok). Faz 4'te kapı zorunluluk eklenebilir.
- `/reservations/<id>/name-list` sayfası — konaklayanların tam listesi, yazdırılabilir format.

---

## Faz 5 — Kat Hizmetleri Tam Modül (DETAY)

**Hedef:** Allproject.md §KAT HİZMETLERİ ekranlarının tamamı.

### 5.1 HK Oda İşlemleri (mevcut HK board genişletme)
Mevcut `housekeeping` board'u zaten var. Eksikler:
- **Minibar takibi:** `minibar_charges` tablosu; oda kartından minibar tüketimi gir → folyo'ya otomatik işle.
- **Turn Down:** Akşam servisi için oda durumu (`turn_down_requested boolean`).
- **Maid ataması:** `room_assignments` tablosu — hangi oda hangi personele atanmış.

### 5.2 Oda Değişim (Room Swap / Move)
- `planned_room_changes` tablosu: `reservation_id, old_room_id, new_room_id, planned_date, executed_at`.
- "Oda Değişimi" aksiyon menüsü → `/rooms/available?forReservation=<id>` açar (zaten var) → oda seçildiğinde `executeRoomChange` server action.
- Planlanan değişimler listesi: `/rooms/planned-changes`.

### 5.3 Kapalı Oda Listesi
- `rooms.is_active boolean default true` kolonu (migration).
- Kapalı odalar `/rooms/closed` sayfasında listelenir; HK board'da gösterilmez.
- "Odayı Kapat / Aç" toggle — settings veya HK board'dan.

### 5.4 Kayıp & Bulunan
- `lost_found` tablosu: `id, hotel_id, room_id, description, found_at, found_by, status (found/claimed/discarded), notes`.
- `/lost-found` sayfası — arama/filtre, durum güncellemesi.

---

## Faz 6 — Operasyon Yönetimi (DETAY)

**Hedef:** Allproject.md §Operasyon Yönetimi ekranları.

### 6.1 Görev / İş Yönetimi
- `tasks` tablosu: `id, hotel_id, reservation_id?, title, description, assigned_to uuid, due_at, priority, status (open/in_progress/done), created_by`.
- `/tasks` listesi; rezervasyon detayından "Yeni Görev" oluştur.
- Dashboard'da "Açık Görevler" sayacı.

### 6.2 Transfer Yönetimi
- `transfers` tablosu: `id, hotel_id, reservation_id, direction (arrival/departure), vehicle_type, pickup_location, pickup_time, driver_name, notes, status`.
- `/transfers` listesi; takvimle entegrasyon (transfer zamanı takvimde görünür).

### 6.3 Uyandırma Servisi
- `wake_up_calls` tablosu: `id, hotel_id, reservation_id, room_id, scheduled_at, completed_at, notes`.
- `/wake-up-calls` listesi; oda rack'ten hızlı ekleme.

### 6.4 Hatırlatmalar
- `reminders` tablosu: `id, hotel_id, reservation_id?, user_id, message, remind_at, dismissed_at`.
- Dashboard'da "Bugünkü Hatırlatmalar" widget'ı.

---

## Faz 7 — F&B / Restoran (DETAY)

**Hedef:** Allproject.md §Restoran ekranları.

### 7.1 Restoran Rezervasyonu
- `restaurant_reservations` tablosu: `id, hotel_id, reservation_id?, guest_id, table_id, date, time, covers, notes, status`.
- `/restaurant/reservations` listesi + takvim görünümü.

### 7.2 Pansiyon Forecast
- Mevcut `reservations` tablosundaki `board_type_id` (zaten var) kullanılarak bugün/yarın kaç pansiyonlu konaklamanın olduğu hesaplanır.
- `/restaurant/forecast` sayfası — öğün bazında kişi sayısı tahmini.

### 7.3 Adisyon / Sipariş
- `restaurant_orders` tablosu + `restaurant_order_items` tablosu.
- Folyo entegrasyonu: masa ödemesi `folio_entries` üzerinden konaklamaya aktarılabilir.

---

## Faz 8 — Stok / Satınalma (DETAY)

**Hedef:** Allproject.md §Stok ekranları.

### Tablolar
- `stock_items` — ürün kataloğu (kod, ad, birim, grup, tedarikçi).
- `stock_transactions` — giriş/çıkış hareketleri (tarih, miktar, birim fiyat, kaynak belge).
- `purchase_orders` + `purchase_order_items` — satın alma siparişi.
- `suppliers` — tedarikçi kayıtları.
- `warehouses` — depo tanımları.

### Sayfalar
- `/stock` — stok listesi + hareket geçmişi.
- `/stock/purchase-orders` — satın alma sipariş listesi.
- `/stock/suppliers` — tedarikçi listesi.

---

## Faz 9 — Muhasebe / Finans (DETAY)

**Hedef:** Allproject.md §Muhasebe ekranları.

### Tablolar
- `chart_of_accounts` — hesap planı (kod, ad, tip: asset/liability/equity/revenue/expense).
- `journal_entries` + `journal_entry_lines` — muhasebe fişleri.
- `budgets` — bütçe kalemleri.

### Sayfalar
- `/finance/chart-of-accounts` — hesap planı.
- `/finance/journal` — fiş listesi + oluşturma.
- `/finance/trial-balance` — mizan raporu.
- `/finance/aging` — yaşlandırma raporu (vadesi geçmiş alacaklar).

**Not:** Mevcut fatura/ödeme altyapısı bu modülle entegre edilir. `invoices` ve `payments` tablolarındaki tutarlar otomatik muhasebe fişi oluşturabilir.

---

## Faz 10 — Online / Temassız Misafir, CRM, Kanal Yöneticisi (DETAY)

**Hedef:** Allproject.md §Temassız Misafir, §CRM ekranları.

### 10.1 Online Check-in / Check-out
- Misafire e-posta/SMS ile link gönder → `/guest-portal/checkin/<token>` sayfası.
- Token tabanlı kimlik doğrulama (ayrı auth flow, hotel_id ve reservation_id içerir).
- Misafir bilgilerini doldurur → `pre_checked_in` status veya not olarak rezervasyona işlenir.

### 10.2 CRM / Misafir İletişimi
- `guest_communications` tablosu: e-posta/SMS log'u.
- Otomatik onay maili: `createReservation` action'ında Resend/SendGrid entegrasyonu.
- Kampanya: misafir segmentine toplu mesaj gönderim arayüzü.

### 10.3 Kanal Yöneticisi
- `channel_mappings` tablosu: Booking.com/Expedia oda ID ↔ MeinHotel oda ID eşleşmesi.
- Webhook alıcı: `/api/webhooks/channel/<channel>` endpoint.
- Müsaitlik push: Supabase Edge Function ile kanal API'sine push.

---

## Genel Kural Hatırlatmaları (Yeni Ajan İçin)

1. **Branch:** Her zaman `claude/great-darwin-hsyfao` dalında çalış. `git fetch origin main && git merge origin/main` ile güncel tut.
2. **Commit mesajı formatı:** `feat(<kapsam>): Faz N — kısa açıklama` → body'de detay → `Co-Authored-By: Claude <noreply@anthropic.com>`.
3. **PR:** Her faz için ayrı PR açılır. Draft olarak da başlanabilir.
4. **Sıfırdan başlama:** Bu dokümanı oku → `lib/front-office/metrics.ts` ve `server/actions/reservations.ts` oku → mevcut pattern'ı anla → yeni faz kodunu yaz.
5. **Tasarım sistemi:** Yeni sayfa açarken `app/(app)/rooms/available/page.tsx` veya `app/(app)/housekeeping/page.tsx` örüntüsünü takip et (eyebrow + h1 + subtitle + içerik).
6. **Test:** Yeni hesap mantığı → `tests/front-office.test.ts`'e test ekle. UI testi yok (Playwright kurulu değil).

