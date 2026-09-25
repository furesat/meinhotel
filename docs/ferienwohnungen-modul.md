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

1. **Portföy + uyum + iCal** (bu PR): Objekte, daireleri objeye bağlama,
   kayıt numarası ve Viyana 90-gün sayacı, iCal dışa verme (daire başına gizli
   link) ve içe alma (Airbnb/Booking linki, "şimdi senkronize et"), çift
   rezervasyon uyarısı, portföy ekranı (her daire için sıradaki giriş/çıkış,
   30 günlük doluluk), modül menüde açılıp kapanabilir.
2. **Temizlik turnover**: çıkışlardan otomatik temizlik işi, objeye göre
   temizlik ekibi, arka arkaya konaklama önceliği, mobil "Odalarım".
3. **Self check-in**: misafire varış sayfası. Online kayıt kartı tamamlanınca
   varıştan X saat önce anahtar kutusu kodu açılır.
4. **Eigentümerabrechnung**: aylık ev sahibi hesap dökümü (gelir, komisyon,
   temizlik, masraf, ödeme), PDF.
5. **Belediye bazında Ortstaxe ve Gästeverzeichnis**, Kaution (depozito),
   otomatik periyodik iCal senkronu.
