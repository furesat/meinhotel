# Ferienwohnungen-Modul (tatil daireleri) — araştırma ve proje planı

Hedef kullanıcı: Avusturya'da **birden çok daire/ev** kiralayan ev sahipleri ve
başkalarının dairelerini yöneten **Verwalter**'ler (yöneticiler).

## 1. Sektör: kim ne yapıyor

| Ürün | Güçlü yanı | Zayıf yanı (bizim fırsatımız) |
|---|---|---|
| Smoobu | ≤50 birim, kolay kanal yöneticisi, web sitesi | Avusturya yasal akışları yok (Gästeverzeichnis, Ortstaxe raporu, RKSV) |
| Lodgify | Kendi rezervasyon sitesi, otomasyon | Aynı; ev sahibi hesap dökümü zayıf |
| Guesty / Hostaway | Büyük portföy, API kanalları, raporlar | Pahalı, İngilizce odaklı, AT uyumu yok |
| Avantio | Yüzlerce birim | Küçük/orta yönetici için ağır |
| Fewo-Verwalter (DE) | Eigentümerabrechnung, Kaution | Almanya'ya göre; AT Meldewesen/RKSV yok |

Ortak şikâyetler: iCal gecikmesi yüzünden **çift rezervasyon**, arka arkaya
konaklamalarda **geç temizlik**, farklı adreslerde **dağınık ekipler**, ev
sahibine **elle hazırlanan hesap dökümü**.

## 2. Avusturya'ya özgü yükümlülükler (piyasadaki boşluk)

- **Meldepflicht / Gästeverzeichnis**: her misafir 24 saat içinde kayıt, 7 yıl
  saklama. Daireler farklı belediyelerdeyse kayıt ve **Ortstaxe belediye
  bazında** yapılır (bizde otel başına tek oran vardı).
- **Ortstaxe**: belediyeye göre ~0,55–3 € kişi-gece veya yüzde (Viyana).
- **AB 2024/1028**: 20 Mayıs 2026'dan itibaren her birim için **kayıt numarası**;
  ilanlarda ve misafire gösterilmesi zorunlu.
- **Viyana**: 1 Temmuz 2024'ten beri yılda **en çok 90 gün** kısa süreli kiralama
  (istisna yoksa); **2027'den itibaren kayıt zorunlu**, ceza 50.000 €'ya kadar.
- **RKSV**: nakit/kart tahsilatı (sistemde hazır, bkz. `lib/fiscalization`).

Bu kurallar gerçek bir PMS'in içinde (misafir kartı, Gästeverzeichnis, Ortstaxe,
gün sonu, RKSV) zaten var. Kanal yöneticilerinde yok. Farkımız bu.

## 3. Modelleme

Bir **Objekt** (`vr_properties`): adres, belediye, kayıt numarası, Viyana
90-gün kuralı, Ortstaxe (belediye) oranı, giriş/çıkış saatleri, varış
talimatları, anahtar kutusu kodu, Wi-Fi, ev sahibi (ad, e-posta, IBAN,
komisyon %), temizlik ücreti. Her daire mevcut bir **oda** olarak kalır
(`rooms.vr_property_id`), böylece rezervasyon, fiyat motoru, folyo, fatura,
rezervasyon motoru, kayıt kartı ve gün sonu hiç değişmeden çalışır.

Kanal bağlantısı: API anlaşması gerekmeyen **iCal**. Airbnb, Booking.com, Vrbo
ve diğerleri iCal ile takvim alıp verir. İçe alınan dış rezervasyon
`room_blocks` içinde `kind = 'channel'` olarak tutulur: PMS oda atamada,
rezervasyon motorunda, Google ARI'da ve gün sonunda o geceyi dolu sayar.
Çakışma (çift rezervasyon) anında listelenir. API tabanlı kanal yöneticisi
sonradan aynı yere takılabilir.

## 4. Fazlar

1. **Portföy + uyum + iCal** (PR #180): Objekte, daireleri objeye bağlama,
   kayıt numarası ve Viyana 90-gün sayacı, iCal dışa verme / içe alma, çift
   rezervasyon uyarısı, portföy ekranı, modül açma/kapama.
2. **Temizlik turnover** (`/apartments/cleaning`): her çıkış (PMS veya kanal)
   çıkış gününde bir temizlik işi (`housekeeping_assignments`,
   `source='vr_turnover'`). Aynı gün giriş = acil; pencere objenin çıkış–giriş
   saatleri. Objeye varsayılan temizlikçi (`cleaner_user_id`) ve dış firma
   notu. İptal edilen konaklamanın başlamamış işi silinir. "Odalarım" ekranı
   adres, kapı kodu ve yaklaşan 7 günü gösterir.
3. **Self check-in** (`/checkin/<token>`, `vr_checkin_links`): rezervasyon
   başına gizli link; misafir her kişi için Gästeblatt'ı doldurur. Kod yalnızca
   tüm kartlar tamam + objenin check-in saatinden `code_reveal_hours` (vars. 24)
   önce görünür. Sızan linkte kişisel veri gösterilmez (yalnızca adlar).
   Personel ekranı `/apartments/checkin`: durum, link, e-posta ile gönder.
4. **Eigentümerabrechnung** (`/apartments/owners`, `vr_owner_entries`): obje +
   ay; o ay çıkış yapan konaklamaların kesilmiş fatura konaklama geliri (net),
   elle gelir (iCal fiyat taşımaz → ör. Airbnb ödemesi), komisyon (net gelirin
   %'si), çıkış başına temizlik ücreti, masraf, ödemeler → ödenecek / kalan.
   Yazdır/PDF, ev sahibine e-posta. Yalnızca sahip/yönetici.
5. **Belediye bazında Ortstaxe + Gästeverzeichnis**: objeye `city_tax_mode`
   (kişi-gece / % net konaklama) + oran. Fatura odanın objesine bakar;
   Gästeverzeichnis satır başına kendi kuralıyla hesaplar, belediyelere göre
   özet + filtre + belediye başına CSV.
6. **Otomatik senkron**: Netlify Scheduled Function `netlify/functions/vr-sync.mts`
   her 15 dakikada `POST /api/cron/vr-sync` çağırır (bearer = service role
   key'in HMAC'i, ek secret yok; `CRON_SECRET` opsiyonel). En eski iCal
   linkleri zaman bütçesi içinde çekilir, kalanlar sonraki turda; ardından
   objeli otellerin temizlik planı güncellenir.

7. **Kaution** (`vr_deposits`): objeye depozito tutarı ve "kod depozitodan
   sonra" seçeneği; alındı → çıkıştan sonra iade + kesinti (sebep zorunlu,
   toplam = alınan). Self check-in sayfası IBAN + açıklamayla gösterir; açık ve
   7 günü geçen iadeler listelenir. Depozito gelir değildir.
8. **Temizlik e-postası**: her akşam 17:00'den sonra ertesi günün listesi her
   alıcıya bir kez (`vr_notification_log`) — atanmış üye veya objenin temizlik
   e-postası (hesapsız dış firma). Elle "yarının listesini gönder" butonu.
9. **Ev sahibi portalı** (`/owner/<token>`, `vr_owner_links`): obje başına gizli
   link; aylık dökümler ve 90 günlük doluluk, misafir bilgisi olmadan. Link
   yenilenebilir / iptal edilebilir / e-postayla gönderilebilir.

10. **Otomasyonlar**: objede "self check-in linkini girişten N gün önce
    gönder" (link `sent_at` ile bir kez) ve "aylık dökümü ev sahibine her
    ayın 2'sinde gönder" (`vr_notification_log` kind `owner_statement`, obje
    başına bir kez; portal linki varsa e-postada). Zamanlanmış iş çalıştırır.

Sonraki adaylar: kanal API'leri (Booking.com / Airbnb partner olunca), push
bildirimleri, ev sahibine aylık dökümün otomatik gönderimi.
