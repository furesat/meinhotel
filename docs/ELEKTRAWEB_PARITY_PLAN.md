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

---

## Faz Yol Haritası

| Faz | Kapsam | Allproject.md karşılığı | Durum |
| --- | --- | --- | --- |
| **1** | **Önbüro Kontrol Paneli: operasyonel sekmeler, renk kodlama, gelişmiş filtreler** | Bölüm 2 (Filtreler), 3 (Sekmeler), 4 (Renkler) | ✅ **Tamamlandı** |
| **2** | **Eylem motoru + Boş Oda Listesi + Oda Tipi Müsaitlik** | Bölüm 5 (Eylemler), Boş Oda, Oda Tipi Müsaitlik | ✅ **Tamamlandı** |
| 3 | Folyo & faturalandırma derinleştirme (Folyo Routing, Proforma, Toplu Fatura, Kredi Kontrol, harcama/ödeme gir) | Fatura ekranları, Folyo Routing | ⏭️ |
| 4 | Ön Ödeme, Depozit, Paketler, Grup/Share/Periyodik Rezervasyon, İsim Listesi, Satış Blokları | İlgili bölümler | ⏭️ |
| 5 | Kat Hizmetleri tam modül (HK Oda İşlemleri, Minibar, Turn Down, Oda Değişim, Kapalı Oda, Kayıp/Bulunan, Maid) | KAT HİZMETLERİ | ⏭️ |
| 6 | Operasyon (İşler/Görev, Otel/Havaalanı Transfer, Uyandırma, Hatırlatmalar, Misafir Bonus, Planlı Oda Değişimi) | Operasyon Yönetimi | ⏭️ |
| 7 | F&B / Restoran (Misafir kontrolü, Pansiyon Forecast, Restoran Rez., Alerjen, Online sipariş/etkinlik, Adisyon) | Restoran bölümleri | ⏭️ |
| 8 | Stok / Satınalma (Stoklar, Satıcılar, İrsaliye, Fatura, Fiş, Talep, Tüketim, Depo) | Stok bölümü | ⏭️ |
| 9 | Muhasebe / Finans (Hesap Planı, Fiş, Mizan, Yaşlandırma, Beyanname, Mali Tablo, Bütçe) | Muhasebe bölümü | ⏭️ |
| 10 | Online / Temassız misafir, CRM, Kanal Yöneticisi, Booking Engine | Temassız/online bölümler | ⏭️ |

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
</content>
</invoke>
