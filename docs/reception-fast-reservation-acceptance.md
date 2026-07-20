# Resepsiyon hızlı rezervasyon — manuel kabul senaryoları

Takvimden rezervasyon oluşturma akışının yeniden yapılan sürümü için el ile
doğrulama listesi (Vercel + telefon). Otomatik testlerin kapsamadığı tek şey
gerçek tarayıcı etkileşimidir — veri yolu (misafir id bağlama, çapraz-otel
reddi, çakışma, eşzamanlı çift kayıt) `npm test` içindeki birim + veritabanı
testleriyle kanıtlanır.

## 1. Mevcut misafir

1. Takvimde boş bir oda/tarih hücresine tıkla → dialog oda + tarihlerle açılır.
2. Misafir alanına "Ada" yaz → sonuçlar ad, e-posta ve telefonla listelenir.
3. Aynı isimli iki misafir varsa ikinci satırdaki e-posta/telefon/şehir ile ayırt et.
4. Ok tuşları + Enter ile birini seç → yeşil "seçili misafir" kartı görünür.
5. Kaydet → takvimde blok DOĞRU misafir adıyla anında görünür (yeşil vurgulu).

## 2. Yeni misafir (dialogdan çıkmadan)

1. Var olmayan bir isim yaz → listede "+ Yeni misafir oluştur: …" satırı.
2. Enter/tıkla → satır içi form, ad-soyad yazdığın metinden dolu.
3. "Misafiri kaydet" → form kapanır, yeni misafir SEÇİLİ kart olarak görünür;
   tarih/oda/kişi alanların DEĞİŞMEMİŞ olmalı.
4. Dropdown'ı yeniden açmadan "Rezervasyonu Kaydet" → takvimde yeni misafir adı.

## 3. Seçim düzeltme

1. Misafir A'yı seç → kart görünür.
2. "Değiştir" → arama alanı boş açılır; A'nın id'si atılmıştır (kart yok).
3. Misafir B'yi seç ve kaydet → rezervasyon B'ye bağlı olmalı
   (rezervasyon çekmecesinde misafir B görünür).

## 4. Müsaitlik yarışı

1. İki oturumda aynı oda/tarihi aç.
2. Birincide kaydet → başarılı.
3. İkincide kaydet → kırmızı "oda az önce doldu" paneli + boş oda önerileri;
   GİRİLEN HİÇBİR ALAN silinmez; öneriye tıklayıp tekrar kaydet çalışır.

## 5. Klavye ile uçtan uca

1. Hücreye tıkla → odak misafir aramasında.
2. Yaz → ↓ → Enter (misafir seçilir, odak girişe geçer).
3. Tab ile tarih/kişi/oda alanlarında ilerle.
4. ⌘/Ctrl+Enter → kaydet; çift basışta ikinci kayıt OLUŞMAZ.
5. Esc: önce açık liste kapanır, ikinci Esc dialogu kapatır.
6. ⌘/Ctrl+Shift+G: yeni misafir formunu açar.

## 6. Bugüne check-in

Oda seçili ve giriş bugünse "Kaydet + Check-in" görünür → rezervasyon onaylı
oluşur ve check-in yapılır; check-in engellenirse (ör. kirli oda/inceleme
ayarı) rezervasyon YİNE DE kaydedilir ve uyarı gösterilir.

## Notlar

- Yeni migration: `supabase/migrations/20260719142937_guest_search_indexes.sql`
  (pg_trgm + misafir arama indeksleri; ekleyici ve tekrar çalıştırılabilir).
  Supabase SQL editöründe elle uygulanır — arama indeks olmadan da çalışır,
  sadece büyük misafir tablolarında yavaşlar.
- Ortam değişkeni değişikliği yok.
