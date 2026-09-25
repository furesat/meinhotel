# PMS Yapı Denetimi — Olması Gereken vs. Mevcut (2026-09)

Bu doküman, bir otel PMS'inin (Eptera / ElektraWeb / Opera sınıfı) olması gereken
çekirdek yapısını tarif eder, MeinHotel'deki mevcut durumu buna karşı işaretler
ve eksikleri/hataları **bölüm bölüm** giderme planını verir. Her bölüm ayrı commit
olarak `claude/pms-structure-fixes-*` dalına ve aynı PR'a eklenir.

## 1. Bir PMS'in omurgası (hedef model)

Bir PMS'in her şeyi bağlayan üç kavramı vardır:

1. **İşletme tarihi (business / program date)** — Otelin "bugünü" takvim günü
   değil, en son kapanan gün sonunun ertesi günüdür. Check-in, no-show, gecelik
   oda ücreti, kasa raporları ve faturalar bu tarihe bağlanır. Gün sonu yapılmadan
   tarih ilerlemez.
2. **Gün sonu (night audit)** — Her gecenin kapanış işlemi:
   - Kontroller: gelmesi beklenen ama gelmeyen rezervasyonlar, çıkışı geçmiş ama
     hâlâ konaklayanlar, açık POS adisyonları, fiyatı sıfır konaklamalar.
   - İşlemler: konaklayan her oda için o gecenin oda ücretini folyoya postala,
     gelmeyenleri no-show / iptal yap (ayara göre), dolu odaları kirli yap (ayara
     göre), günün özetini (doluluk, ADR, RevPAR, gelir) sakla, tarihi ilerlet.
   - Denetim izi: kim, ne zaman, hangi sonuçla kapattı.
3. **Folyo defteri** — Tüm para hareketleri (oda, ekstra, ödeme, düzeltme) tek
   yerde, geriye dönük silinmez, sadece düzeltme kaydıyla değişir.

Modüller:

| Modül | Olması gereken | Durum |
|---|---|---|
| Rezervasyon | Oluştur/değiştir/iptal/no-show, grup, opsiyon, depozit, iptal kuralları | ✅ Var (ayar güdümlü) |
| Ön büro | Check-in/out, oda atama/değiştirme, walk-in, kayıt kartı | ✅ Var — erken check-in koruması Bölüm 1'de eklendi |
| Kat hizmetleri | Kirli/temiz/kontrol/arıza, görev atama, mobil | ✅ Pano, tarihli arıza blokları (Bölüm 4), görev atama + mobil 'Odalarım' (Bölüm 8) |
| Folyo / kasa | Harcama, ödeme, düzeltme, pencere, kilit, ön kasa | ✅ Var |
| Fatura | Taslak, kesim, iptal, toplu, cari | ✅ Var |
| POS | Adisyon, oda hesabına aktarma | ✅ Var |
| **Gün sonu** | Yukarıdaki süreç + işletme tarihi | ✅ Bölüm 1 — `/night-audit` |
| Fiyat / müsaitlik | Plan, takvim, kısıtlar, çocuk | ✅ Var |
| **Raporlar** | Yönetici raporu (doluluk/ADR/RevPAR), geliş-ayrılış-konaklayan listeleri, polis listesi, kasa raporu | 🟡 Yönetici raporu ✅ (Bölüm 2), polis listesi Bölüm 3 |
| KBS | Emniyet/Jandarma bildirim listesi | 🟡 Bölüm 3: liste + kimlik kontrolü + CSV ✅; web servisi gönderimi bekliyor (otelin KBS hesabı gerekli) |
| Kullanıcı / yetki | Rol matrisi, DB tarafı RLS | ✅ Var |
| Kanal / booking engine | Web sitesi + motor, ARI feed | ✅ Var |

## 2. Tespit edilen hatalar

| # | Hata | Etki | Bölüm |
|---|---|---|---|
| H1 | Test takımında 17 kırmızı test (terminoloji normalizasyonu ve yeni `roomPreviews` prop'u sonrası güncellenmemiş beklentiler) | CI/doğrulama güvenilmez | 0 ✅ |
| H2 ✅ | Gelecek tarihli bir rezervasyona **bugünden check-in** yapılabiliyor (UI, toplu check-in ve DB fonksiyonu tarih kontrolü yapmıyor) | Doluluk, gecelik ücret ve polis bildirimi yanlış güne düşer | 1 |
| H3 ✅ | Gecelik oda ücreti sadece elle "postala" ile folyoya düşüyor; unutulursa konaklama gelirsiz kalıyor | Gelir kaybı, çıkışta sürpriz bakiye | 1 |
| H4 ✅ | Gelmeyen misafirler (no-show) hiçbir zaman otomatik işlenmiyor; oda envanteri bloke kalıyor | Satılabilir oda kaybı | 1 |
| H5 ✅ | Gün sonu ayarları (`dayEnd.*`, `hkMarkAllDirtyAtDayEnd`, `hkDayEndOccupiedRoomStatus`) hiçbir akış tarafından okunmuyor | "Ölü tanım" | 1 |
| H6 ✅ | Doluluk / ADR / RevPAR yönetici raporu yok; dashboard sadece anlık | Yönetim kararı verilemez | 2 |

| H7 ✅ | Oda "arızalı" işaretlenince gelecekteki TÜM tarihler için satışa kapanıyordu; belirli bir tadilat dönemi tanımlanamıyordu | Envanter kaybı / fazla satış | 4 |

| H8 ✅ | Yaşam döngüsü tek yönlüydü: yanlış iptal / no-show, yanlış check-in veya yanlış check-out geri alınamıyordu; tek çare yeni rezervasyondu (folyo, kayıt kartı, fiyat geçmişi kaybolur) | Veri kaybı, çift kayıt | 5 |

## 3. Bölüm planı

- **Bölüm 0 — Sağlam zemin** ✅: kırmızı testler düzeltildi, bu denetim yazıldı.
- **Bölüm 1 — Gün sonu + işletme tarihi** ✅: `night_audits` tablosu (işletme
  tarihi = son kapanan gün + 1), saf planlayıcı `lib/night-audit/*` (kontroller,
  no-show/iptal, gecelik posting, kat hizmeti taraması, doluluk/ADR/RevPAR),
  `server/actions/night-audit.ts`, `/night-audit` ekranı, `night_audit.run`
  yetkisi, `reservations_arrival_due_guard` tetikleyicisi (H2–H5).

  Canlanan ayarlar: `dayEnd.deExpectedArrivalStatus`, `deRoomPriceZeroStop`,
  `deDayEndPosOpenTableControl`, `deExtendNotCheckedOutInhouse`,
  `housekeeping.hkMarkAllDirtyAtDayEnd`, `hkDayEndOccupiedRoomStatus`.
  Hâlâ okunmayanlar (sonraki tur): `deAsync`, `dePrepaidFolioBalanceStop`,
  `deCheckoutFoliosControl`, `deCancelRoomChangePlans`, `deRepriceDailyEntries`,
  `deUpdateNotCheckedInReservations`, `deOptionsNotEditable`.
- **Bölüm 2 — Yönetici raporu** ✅: `/reports/manager` — kapanan günler (gün sonu
  anlık görüntüleri) için doluluk/ADR/RevPAR/oda geliri + dönem toplamı ve
  ileriye dönük on-the-books tahmini (`lib/reports/manager.ts`). Geliş/ayrılış/
  konaklayan listeleri Rezervasyon Merkezi filtrelerinde zaten mevcut.
- **Bölüm 3 — KBS / polis listesi** ✅: `/police-list` — günlük giriş, çıkış ve
  konaklayan listeleri (`lib/kbs/police-list.ts`), TCKN checksum ve eksik kimlik
  alanı kontrolü, CSV dışa aktarma (`/police-list/export`), Ayarlar → KBS
  bölümü artık placeholder değil. Kalan: KBS SOAP servisine otomatik gönderim.
- **Bölüm 4 — Tarihli arıza / bakım blokları** ✅: `room_blocks` tablosu
  ([başlangıç, bitiş) + sebep, OOO / OOS), Kat Hizmetleri ekranında liste +
  ekleme/kaldırma paneli. Tek çakışma kontrolü `pms_room_has_conflict` blokları
  da görür (oluşturma, düzenleme, oda atama, check-in); PMS oda seçici
  `maintenance_block` durumu gösterir; booking engine / Google ARI envanteri,
  gün sonu ve yönetici raporu OOO blokladığı geceleri satılabilir odadan düşer.

  Bilinen boşluklar (sonraki tur): `create_public_booking` RPC'si yarış
  kontrolünde blokları henüz saymıyor (arama zaten saydığı için pratikte yalnız
  eşzamanlı yarışta etkili; oda atamasında yine yakalanır); oda planı / room
  rack blokları görsel olarak göstermiyor; kat görevlisine görev atama yok.
- **Bölüm 5 — Yaşam döngüsü düzeltmeleri** ✅: `reopen_pms_reservation` RPC'si
  (mevcut geçiş fonksiyonuna dokunmadan): iptal/no-show'u geri al (oda satıldıysa
  rezervasyon odasız aktif olur), check-in'i geri al (aynı gün, gecelik ücret
  işlenmemişse), check-out'u geri al (aynı gün, fatura/folyo kilidi yoksa, oda
  boşsa; yalnızca owner/manager). Her düzeltme neden ister ve
  `reservation_lifecycle_events` tablosuna yazılır. Komut menüsünde ve ortak
  neden diyaloğunda.
- **Bölüm 6 — Önceki turdan kalan açıklar** ✅:
  - `create_public_booking` yarış kontrolü OOO bloklarını gece gece sayar
    (`20260925130000_public_booking_room_blocks.sql`, imza ve yetkiler aynı).
  - Room rack kartları aktif / planlı bloğu gösterir.
  - Gün sonu ayarları canlandı: `deCheckoutFoliosControl` (çıkış yapmış folyoda
    açık bakiye → engel), `deExtendNotCheckedOutInhouse` (çıkışı geçmiş
    konaklama gerçekten bir gece uzatılır), `deUpdateNotCheckedInReservations`
    ("koru" modunda gelmeyenin girişi ertesi güne kayar), `deOptionsNotEditable`
    (gün sonu ayarlarını yalnızca otel sahibi değiştirebilir).
  - Bilinçli olarak okunmayanlar: `deAsync` (gün sonu zaten tek istekte
    çalışıyor), `dePrepaidFolioBalanceStop` (sistemde "peşin folyo" kavramı
    yok), `deCancelRoomChangePlans` (planlı oda değişimi kavramı yok),
    `deRepriceDailyEntries` (anlaşılan gecelik fiyat sözleşmedir; gün sonunda
    sessizce yeniden fiyatlamak yanlış olur).
- **Bölüm 7 — Resepsiyon takviminde arıza blokları** ✅: oda satırında bloklu
  geceler taralı kırmızı çubukla (tür + sebep) görünür; çubuk tıklama /
  sürüklemeyi yakalamaz. Sürükle-bırak ve sürükleyerek yeni rezervasyon
  bloklu geceye bırakılınca anında "oda dolu" uyarısı verir (sunucu zaten
  reddediyordu). Masaüstü davranışı bloksuz odalarda değişmedi.
- **Bölüm 8 — Kat hizmetleri görev atama** ✅: `housekeeping_assignments`
  (oda × gün, görev türü, görevli, durum). Kat Hizmetleri ekranında dağıtım
  paneli (önerilen görev: çıkış / konaklayan / boş kirli / kontrol) ve kat
  sırasına göre adil "Otomatik dağıt" (`lib/housekeeping/assignments.ts`,
  puanlı yük). Görevliler için mobil `/housekeeping/my` "Odalarım": Başla →
  Bitti; "Bitti" oda durumunu temiz / kontrol edildi yapar.
  Ek hata düzeltmesi: Ayarlar → Ekip üyeleri ham kullanıcı kimliğiyle (UUID)
  gösteriyordu; `hotel_member_directory` ile artık e-posta görünür.
- **Bölüm 9 — Kasa raporu ve kasa kapanışı** ✅: `/front-cash` yeniden yazıldı.
  Hata düzeltmeleri: kasiyer sütunu sabit "Kasiyer kaydı yok" yazıyordu
  (`payments.created_by` hep vardı); gün filtresi otel saat dilimini değil
  UTC'yi kullanıyor ve 23:59:59–24:00 arasını kaçırıyordu; farklı para
  birimleri tek toplamda karışıyordu. Yeni: kasiyer × para birimi × ödeme
  yöntemi toplamları, ön büro yalnızca kendi kasasını, yönetici/muhasebe
  herkesi görür; `cash_closings` ile değiştirilemez kasa kapanışı (devir +
  net nakit = beklenen, sayılan, fazla/eksik), kapanıştan sonra girilen işlem
  uyarısı. Yetkiler: `cash.close`, `cash.review`.
- **Bölüm 10 — Online ödeme = otelde ödeme; Ortstaxe (Avusturya)** ✅:
  - Online rezervasyon yalnızca otelde ödeme; diğer modlar ayarlarda kilitli.
  - Hata: onaylı fiyatlandırmalı her rezervasyonun faturasında Ortstaxe hiç
    çıkmıyordu (vergisiz onaylı fiyat da "vergi zaten var" sayılıyordu).
  - Hata: toplu fatura, anlaşılmış fiyat yerine kategori taban fiyatını
    faturalıyordu.
  - `lib/city-tax/city-tax.ts`: kişi-gece sabit tutar veya net konaklamanın
    yüzdesi (Viyana), çocuk muafiyeti, konaklama başına gece tavanı; ayarı
    Ayarlar → Fatura & Vergi.
- **Yön:** hedef pazar Avusturya. KBS (Türkiye) beklemede.
- **Bölüm 11 — Gästeverzeichnis (Avusturya Meldegesetz)** ✅:
  - Hata: kayıt kartı zorunlu alanları Avusturya'ya uymuyordu — Avusturya
    vatandaşından da belge istiyor, ikamet adresini (Wohnsitz) hiç istemiyor,
    yabancının belge veriliş tarihi / veren makamı için alan yoktu.
  - `missingGuestCardFieldsFor(ülke)`: otel AT ise Gästeverzeichnis kuralları
    (herkese ad/doğum/uyruk; ana misafire ikamet; yabancı ana misafire belge
    türü/no/veriliş tarihi/makam; beraberindekilere yalnızca ad/doğum/uyruk).
  - `/guest-register`: aylık Gästeverzeichnis, eksik alan kontrolü,
    Nächtigungen (vergiye tabi / muaf) ve kişi-gece Ortstaxe toplamı, CSV.
  - Sonraki adım: eyalete göre elektronik iletim (Tourismusverband /
    Gemeinde arayüzleri) ve RKSV (kasa imzası).

- **Bölüm 12 — Genel hata avı (canlı hata kaydı + kod taraması)** ✅:
  - Hata (canlı kayıt): iPhone Safari telefon numarası / adresleri React
    yüklenmeden link'e çeviriyordu → rezervasyon detayı ve otel sitesinde
    hydration hatası (#418). `formatDetection` kapatıldı.
  - Hata (canlı kayıt): deploy sonrası açık sekme eski JS parçalarını /
    server action kimliklerini istiyor ve hata ekranı görüyordu. Artık sayfa
    bir kez kendiliğinden yenilenir (`lib/system/stale-deployment.ts`).
  - Hata: rezervasyon detayı, liste kartı ve room rack menüsü konaklama
    tarihlerini vermiyordu → "Rezervasyonu geri al" / "Check-out'u geri al"
    bu ekranlarda hiç görünmüyordu; menüdeki "bugün" UTC idi (Avusturya'da
    gece yarısından sonra bugünün gelişlerinde check-in gizleniyordu).
  - Hata: folyodaki ekstralar (minibar, restoran, POS oda hesabı…) hiçbir
    faturaya girmiyordu; misafirin Rechnung'u eksik, checkout'un baktığı
    bakiye ekstraları içermiyordu. Rezervasyon faturası artık faturalanmamış
    her ekstrayı satır satır içerir (`invoice_items.folio_entry_id`), bir
    ekstra yalnızca bir kez faturalanır, iptal edilen / silinen fatura onu
    serbest bırakır; folyo görünümü faturalanmış ekstrayı iki kez saymaz.
  - Hata: satırı olan taslak fatura silinemiyordu ("invoice_item_forbidden"):
    cascade silmede satır tetikleyicisi faturayı bulamıyordu.
- **Bölüm 13 — Hata avı: POS ve rezervasyon düzenleme** ✅:
  - Hata (para): odaya bağlı bir bar adisyonu NAKİT/KART ile kapatılınca
    ödeme kaydı rezervasyona bağlanıyordu; bar tutarı folyoya hiç yazılmadığı
    hâlde oda hesabına "ödeme" sayılıyor, checkout'taki açık bakiye bar tutarı
    kadar düşüyordu. Ödeme artık yalnızca adisyona bağlı
    (`20260927130000_pos_cash_payment_not_on_room.sql`).
  - Hata: rezervasyon detayında "Kaydet" ve "Tarihleri taşı" kullanıcıyı açık
    rezervasyondan atıp listeye döndürüyordu (hata mesajları da orada
    kayboluyordu). Artık aynı rezervasyona dönülür.
  - Hata: Ödemeler ekranındaki "bugün" toplamları UTC gününe göreydi;
    Avusturya'da gece yarısı ile 01:00/02:00 arasındaki ödemeler önceki güne
    yazılıyordu. Artık otelin günü (saat dilimi) kullanılıyor; fiyat takvimi
    de otelin bugününden başlıyor.
- **Bölüm 14 — RKSV hazır (imza sağlayıcısı bekleniyor)** ✅:
  - Hata (yasal): kart ödemeleri `not_required` sayılıyordu; §131b BAO'ya göre
    kart da Barumsatz'dır ve imzalanmalıdır. Artık nakit gibi.
  - Hata (güvenlik): sağlayıcı erişim bilgisi tüm üyelerin okuyabildiği
    `hotels.settings` içindeydi ve ayarlar sayfasına düz metin basılıyordu.
    Artık `fiscal_provider_secrets` tablosunda, yalnızca yazılabilir.
  - Fiş verisi (KDV grupları, Kassen-ID, fiş türü), hazırlık kontrol listesi,
    bekleyen fişleri toplu imzalama, gün sonunda Monats-/Jahresbeleg uyarısı.
  - Eksik olan tek şey: sertifikalı sağlayıcı adaptörü (hesap gerekir).
- **Bölüm 15 — Ferienwohnungen modülü, faz 1** ✅: araştırma ve plan
  `docs/ferienwohnungen-modul.md`. Objekte, daire bağlama, AB kayıt numarası
  ve Viyana 90 gece sayacı, iCal dışa/içe (Airbnb, Booking.com…), çift
  rezervasyon uyarısı, kanal rezervasyonları online satışta dolu sayılır.
