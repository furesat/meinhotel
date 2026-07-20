# Resepsiyon + Rezervasyon Merkezi üretkenlik — manuel kabul listesi

Paylaşılan rezervasyon komut sistemi, sağ-tık menüleri, üst araç çubuğu,
sütun/profil ve gelişmiş filtre fazının el ile doğrulama listesi (Vercel +
telefon). Komut kuralları, filtre motoru, seçim semantiği ve RLS otomasyonla
kanıtlıdır (`npm test`); buradaki maddeler tarayıcı etkileşimini doğrular.

## Resepsiyon

1. **Gelecek onaylı rezervasyona sağ tık** → Aç / Düzenle / Check-in (oda
   varsa etkin) / Oda-Finans-Misafir grupları; İptal ve No-show ayrı ve
   kırmızı; "Rezervasyon Merkezinde aç" görünür.
2. **Bugünkü girişe sağ tık** → Check-in etkin; odasızsa "Check-in için önce
   oda atayın" gerekçesiyle pasif + "Oda ata (otomatik)" görünür.
3. **Konaklayan rezervasyona sağ tık** → Check-out, Harcama gir, Ödeme al;
   Check-in/İptal görünmez.
4. **Çıkış yapmış/iptal rezervasyona sağ tık** → yalnızca görüntüleme/kopyalama
   işlemleri; durum değiştirme yok.
5. **Boş hücreye sağ tık** → Yeni rezervasyon (oda+tarih dolu), Walk-in
   (bugün+oda, kaydet+check-in butonlu form), bu tarihte giriş/çıkış listesi,
   Housekeeping (temiz/kirli/kontrol/arıza), oda detayları/müsaitlik.
6. **Mobil uzun basış** → aynı menü alt sayfa (bottom sheet) olarak; kaydırma
   bozulmaz; tarayıcının kendi menüsü açılmaz.
7. PR #125 akışı bozulmadı: hücre tık/sürükle → misafir seç/oluştur → kaydet.

## Rezervasyon Merkezi

1. **Tek tık satır seçer** (açmaz); satır vurgulanır, üst araç çubuğu seçime
   dönüşür (misafir · no · oda · tarih · durum + favori işlemler).
2. **Çift tık / Enter** detayı açar. **Ctrl/Cmd-tık** ekler/çıkarır,
   **Shift-tık** aralık seçer, boş alana tık seçimi temizler.
3. **Sağ tık** hedef satırı seçer ve menüyü açar; mevcut çoklu seçimin bir
   üyesine sağ tık seçimi KORUR ve toplu komutları gösterir.
4. **Shift+F10** seçili satır için menüyü açar; Esc önce menüyü, sonra
   seçimi kapatır; oklar menüde gezinir, Enter çalıştırır.
5. **Çoklu seçim** → araç çubuğu "N seçildi"; yalnız güvenli toplu işlemler
   (uygunlara check-in, odaları temiz işaretle, CSV); sonuçta yapılan/atlanan
   sayısı görünür.
6. **Sütunlar paneli** → göster/gizle, sürükle-sırala, genişlik, sol/sağ
   sabitle, yoğunluk, tek sütun sıfırla, tüm düzeni sıfırla; zorunlu kimlik
   sütunları kapatılamaz.
7. **Profil kaydet** → "Farklı kaydet", sayfayı yenile → düzen geri gelir;
   sistem ↔ kişisel profiller arası geçiş anında; kirli nokta (●) değişiklikte
   görünür; varsayılan yıldızı çalışır; owner/manager otel profili kaydedebilir,
   staff kaydedemez (listeyi görür).
8. **Gelişmiş filtreler** (⌘/Ctrl+Shift+F): "Açık bakiye > 0", "Gece 3–7
   arasında", "Giriş bugünde veya sonra", VE/VEYA grubu; aktif çipler görünür
   ve tek tek kaldırılabilir; hızlı görünümler kurucuda aynı koşulları gösterir;
   filtreler profille birlikte kaydolur.
9. **2000 kayıt sınırı** göründüğünde uyarı çipi + "Sunucuda ara" gerçek
   eşleşme sayısını getirir; "Yüklü listeye dön" çalışır.

## Sahip notları

- Yeni migration: `supabase/migrations/20260720102851_user_view_profiles.sql`
  (görünüm profilleri; RLS'li, ekleyici, ikinci kez çalıştırılabilir). Supabase
  SQL editöründe elle uygulanır. Uygulanmazsa ekran çalışmaya devam eder,
  yalnızca profil kaydetme sessizce devre dışı kalır.
- Ortam değişkeni değişikliği yok. Üretim veritabanına dokunulmadı.
