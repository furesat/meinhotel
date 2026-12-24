import type { AppLanguage } from "@/lib/i18n";
import { appErrorTexts } from "@/lib/app-errors";

// Server actions grew up with fixed English (and some Turkish) sentences. This
// is the one place that turns them into the language of the person at the desk,
// applied where a message is shown. Unknown text passes through unchanged.

type Entry = readonly [en: string, de: string, tr: string];

const MESSAGES: readonly Entry[] = [
  ["Saved.", "Gespeichert.", "Kaydedildi."],
  ["Create a hotel first.", "Bitte legen Sie zuerst Ihr Hotel an.", "Lütfen önce otelinizi oluşturun."],
  ["You do not have permission for this.", "Dafür fehlt Ihnen die Berechtigung.", "Bu işlem için yetkiniz yok."],
  ["Permission denied.", "Dafür fehlt Ihnen die Berechtigung.", "Bu işlem için yetkiniz yok."],
  ["Only owners can manage team roles.", "Rollen im Team können nur Inhaber ändern.", "Ekip rollerini yalnız işletme sahibi değiştirebilir."],
  ["Only owners can remove team members.", "Teammitglieder können nur Inhaber entfernen.", "Ekip üyelerini yalnız işletme sahibi çıkarabilir."],
  ["This record is still referenced by other data (for example reservations) and cannot be deleted. Cancel or reassign those records first.", "Dieser Eintrag wird noch verwendet, zum Beispiel in Reservierungen, und kann nicht gelöscht werden.", "Bu kayıt hâlâ kullanılıyor (ör. rezervasyonlarda) ve silinemez."],
  ["A record with these values already exists.", "Einen Eintrag mit diesen Angaben gibt es schon.", "Bu bilgilerle bir kayıt zaten var."],
  ["This room has reservation history. Deactivate it instead of deleting it.", "Für dieses Zimmer gibt es Reservierungen. Bitte deaktivieren statt löschen.", "Bu odanın rezervasyon geçmişi var. Silmek yerine pasif yapın."],
  ["Cannot delete the default currency.", "Die Standardwährung kann nicht gelöscht werden.", "Varsayılan para birimi silinemez."],
  ["City tax % must be between 0 and 100.", "Die Ortstaxe in Prozent muss zwischen 0 und 100 liegen.", "Konaklama vergisi yüzdesi 0 ile 100 arasında olmalı."],
  ["Max. nights must be a whole number ≥ 0.", "Höchstzahl der Nächte: bitte eine ganze Zahl ab 0 eingeben.", "En fazla gece sayısı 0 veya daha büyük bir tam sayı olmalı."],
  ["Unknown settings group.", "Dieser Einstellungsbereich ist unbekannt.", "Bu ayar grubu bilinmiyor."],

  // Website settings
  ["Unknown settings.", "Unbekannter Einstellungsbereich.", "Bilinmeyen ayar grubu."],
  ["The address (slug) may only contain lowercase letters, digits and hyphens.", "Die Adresse darf nur Kleinbuchstaben, Ziffern und Bindestriche enthalten.", "Adres (slug) yalnızca küçük harf, rakam ve tire içerebilir."],
  ["Enter the colour like #1f3b33.", "Bitte die Farbe so eingeben: #1f3b33.", "Renk #1f3b33 biçiminde olmalı."],
  ["Enter the time as HH:MM.", "Bitte die Uhrzeit als SS:MM eingeben.", "Saat SS:DD biçiminde olmalı."],
  ["Enter a valid e-mail address for the website.", "Bitte eine gültige E-Mail-Adresse eingeben.", "Geçerli bir e-posta girin."],
  ["Check the number field.", "Bitte das Zahlenfeld prüfen.", "Sayısal alanı kontrol edin."],
  ["The default language must be one of the published languages.", "Die Standardsprache muss eine der veröffentlichten Sprachen sein.", "Varsayılan dil, yayınlanan diller arasında olmalı."],
  ["Choose at least one language.", "Bitte mindestens eine Sprache wählen.", "En az bir dil seçilmeli."],
  ["The currency needs 3 letters (e.g. EUR).", "Die Währung braucht 3 Buchstaben (z. B. EUR).", "Para birimi 3 harfli olmalı (örn. EUR)."],
  ["This payment option is not available.", "Diese Zahlungsart ist nicht verfügbar.", "Geçersiz ödeme yöntemi."],
  ["The room type was not found.", "Der Zimmertyp wurde nicht gefunden.", "Oda tipi bulunamadı."],
  ["Domain added. Mark it as verified once the DNS entry is live.", "Domain hinzugefügt. Bitte als bestätigt markieren, sobald der DNS-Eintrag aktiv ist.", "Alan adı eklendi. DNS yayına alındığında 'doğrulandı' olarak işaretleyin."],
  ["Photo storage is not set up yet. Please contact support.", "Der Fotospeicher ist noch nicht eingerichtet. Bitte den Support kontaktieren.", "Depolama alanı bulunamadı — 20260919140000_website_media_storage.sql migration'ını uygulayın."],

  // Reservations and rooms
  ["Check-out must be after check-in.", "Die Abreise muss nach der Anreise liegen.", "Çıkış, girişten sonra olmalı."],
  ["Departure must be after arrival.", "Die Abreise muss nach der Anreise liegen.", "Çıkış, girişten sonra olmalı."],
  ["Check-in and check-out dates are required.", "Bitte An- und Abreise eintragen.", "Lütfen giriş ve çıkış tarihini girin."],
  ["Check-in is required.", "Bitte die Anreise eintragen.", "Lütfen giriş tarihini girin."],
  ["Check-out is required.", "Bitte die Abreise eintragen.", "Lütfen çıkış tarihini girin."],
  ["Arrival date is required.", "Bitte die Anreise eintragen.", "Lütfen giriş tarihini girin."],
  ["Departure date is required.", "Bitte die Abreise eintragen.", "Lütfen çıkış tarihini girin."],
  ["Reservation, arrival and departure are required.", "Bitte Reservierung, Anreise und Abreise angeben.", "Rezervasyon, giriş ve çıkış gerekli."],
  ["The arrival or departure date is not valid.", "An- oder Abreisedatum ist ungültig.", "Giriş/çıkış tarihleri geçersiz."],
  ["Room is not available for these dates.", "Das Zimmer ist in diesem Zeitraum nicht frei.", "Oda bu tarihlerde müsait değil."],
  ["No available rooms for these dates.", "In diesem Zeitraum ist kein Zimmer frei.", "Bu tarihlerde müsait oda yok."],
  ["Select an available room.", "Bitte ein freies Zimmer wählen.", "Lütfen müsait bir oda seçin."],
  ["Select at least one room.", "Bitte mindestens ein Zimmer wählen.", "Lütfen en az bir oda seçin."],
  ["Select at least one reservation.", "Bitte mindestens eine Reservierung wählen.", "Lütfen en az bir rezervasyon seçin."],
  ["Assign a room before creating room occupants.", "Bitte zuerst ein Zimmer zuweisen.", "Lütfen önce bir oda atayın."],
  ["At least one adult is required.", "Mindestens ein Erwachsener ist nötig.", "En az bir yetişkin gerekli."],
  ["Children cannot be negative.", "Die Zahl der Kinder ist ungültig.", "Çocuk sayısı geçersiz."],
  ["Children, infants, and teens need age at check-in.", "Bitte das Alter der Kinder bei der Anreise angeben.", "Lütfen çocukların girişteki yaşını girin."],
  ["Market is required for a reservation.", "Bitte einen Markt wählen.", "Lütfen bir pazar seçin."],
  ["Segment is required for a reservation.", "Bitte ein Segment wählen.", "Lütfen bir segment seçin."],
  ["Source is required for a reservation.", "Bitte eine Buchungsquelle wählen.", "Lütfen bir rezervasyon kaynağı seçin."],
  ["Room type is required for automatic pricing.", "Für die automatische Preisberechnung bitte einen Zimmertyp wählen.", "Otomatik fiyat için bir oda tipi seçin."],
  ["Rate plan is required for automatic pricing.", "Für die automatische Preisberechnung bitte einen Ratencode wählen.", "Otomatik fiyat için bir fiyat kodu seçin."],
  ["Rate setup not found for automatic pricing.", "Für diesen Zeitraum sind keine Preise hinterlegt.", "Bu dönem için kayıtlı fiyat yok."],
  ["A zero-price manual override requires a reason.", "Für einen Preis von 0 bitte einen Grund angeben.", "0 fiyat için lütfen bir gerekçe girin."],
  ["The reservation could not be saved. Please try again.", "Die Reservierung konnte nicht gespeichert werden. Bitte erneut versuchen.", "Rezervasyon oluşturulamadı. Tekrar deneyin."],
  ["The reservation could not be changed. Please try again.", "Die Reservierung konnte nicht geändert werden. Bitte erneut versuchen.", "Rezervasyon güncellenemedi. Tekrar deneyin."],

  // Guests
  ["Last name is required.", "Bitte den Nachnamen eintragen.", "Lütfen soyadını girin."],
  ["Guest first name or last name is required.", "Bitte Vor- oder Nachnamen des Gastes eintragen.", "Lütfen misafirin adını veya soyadını girin."],
  ["Enter a guest name or pick an existing guest.", "Bitte einen Gastnamen eingeben oder einen Gast auswählen.", "Misafir adı girin veya kayıtlı bir misafir seçin."],
  ["Please enter a first name, last name or company.", "Bitte Vorname, Nachname oder Firma eintragen.", "Ad, soyad veya firma adı gerekli."],
  ["Please choose a main guest.", "Bitte einen Hauptgast wählen.", "Birincil misafir gerekli."],
  ["A guest with this name already exists. Choose them or create a new one anyway.", "Einen Gast mit diesem Namen gibt es schon. Bitte auswählen oder trotzdem neu anlegen.", "Aynı isimde misafir(ler) zaten var. Birini seçin veya yine de yeni oluşturun."],
  ["This guest belongs to another hotel.", "Dieser Gast gehört zu einem anderen Hotel.", "Bu misafir başka bir otele ait."],
  ["Guest not found in this hotel.", "Dieser Gast wurde in Ihrem Hotel nicht gefunden.", "Bu misafir otelinizde bulunamadı."],
  ["The date of birth is not valid.", "Das Geburtsdatum ist ungültig.", "Doğum tarihi geçersiz."],
  ["The gender value is not valid.", "Die Angabe zum Geschlecht ist ungültig.", "Cinsiyet değeri geçersiz."],
  ["The guest could not be saved. Please try again.", "Der Gast konnte nicht gespeichert werden. Bitte erneut versuchen.", "Misafir kaydedilemedi. Tekrar deneyin."],
  ["The guest could not be changed. Please try again.", "Der Gast konnte nicht geändert werden. Bitte erneut versuchen.", "Misafir güncellenemedi. Tekrar deneyin."],
  ["The guests could not be loaded. Please try again.", "Die Gäste konnten nicht geladen werden. Bitte erneut versuchen.", "Misafirler yüklenemedi. Tekrar deneyin."],
  ["The guest could not be loaded. Please try again.", "Der Gast konnte nicht geladen werden. Bitte erneut versuchen.", "Misafir yüklenemedi. Tekrar deneyin."],
  ["The guest search did not work. Please try again.", "Die Gästesuche hat nicht geklappt. Bitte erneut versuchen.", "Misafir araması başarısız oldu. Tekrar deneyin."],
  ["The search did not work. Please try again.", "Die Suche hat nicht geklappt. Bitte erneut versuchen.", "Arama başarısız oldu. Tekrar deneyin."],

  // Invoices, folio, POS
  ["Only draft invoices can be edited.", "Nur Entwürfe können bearbeitet werden.", "Yalnız taslak faturalar düzenlenebilir."],
  ["Recipient name is required.", "Bitte den Rechnungsempfänger eintragen.", "Lütfen fatura alıcısını girin."],
  ["Link a reservation or invoice.", "Bitte eine Reservierung oder Rechnung auswählen.", "Lütfen bir rezervasyon veya fatura seçin."],
  ["Link a reservation to charge the room.", "Bitte die Reservierung wählen, auf die gebucht wird.", "Odaya yazmak için bir rezervasyon seçin."],
  ["Enter a positive amount.", "Bitte einen Betrag über 0 eingeben.", "Lütfen 0'dan büyük bir tutar girin."],
  ["Enter a valid price.", "Bitte einen gültigen Preis eingeben.", "Lütfen geçerli bir fiyat girin."],
  ["Enter a valid gross unit price.", "Bitte einen gültigen Bruttopreis eingeben.", "Lütfen geçerli bir brüt fiyat girin."],
  ["Quantity must be a positive number.", "Die Menge muss größer als 0 sein.", "Adet 0'dan büyük olmalı."],
  ["Quantity must be a non-zero number.", "Die Menge darf nicht 0 sein.", "Adet 0 olamaz."],
  ["Rate must be greater than 0.", "Der Kurs muss größer als 0 sein.", "Kur 0'dan büyük olmalı."],
  ["Enter a correction reason (at least 3 characters).", "Bitte einen Grund für die Korrektur angeben (mindestens 3 Zeichen).", "Lütfen düzeltme gerekçesi girin (en az 3 karakter)."],
  ["This check is already closed.", "Dieser Beleg ist schon abgeschlossen.", "Bu adisyon zaten kapatılmış."],
  ["Add at least one item before settling.", "Bitte zuerst mindestens einen Artikel buchen.", "Lütfen önce en az bir ürün ekleyin."],
  ["No outlet.", "Es ist keine Verkaufsstelle angelegt.", "Tanımlı satış noktası yok."],
  ["A valid operation token is required.", "Bitte die Seite neu laden und den Vorgang wiederholen.", "Lütfen sayfayı yenileyip işlemi tekrarlayın."],

  // Fields
  ["Name is required.", "Bitte einen Namen eintragen.", "Lütfen bir ad girin."],
  ["Code is required.", "Bitte einen Code eintragen.", "Lütfen bir kod girin."],
  ["Description is required.", "Bitte eine Beschreibung eintragen.", "Lütfen bir açıklama girin."],
  ["Category name is required.", "Bitte einen Namen für die Kategorie eintragen.", "Lütfen kategori adını girin."],
  ["Room number is required.", "Bitte die Zimmernummer eintragen.", "Lütfen oda numarasını girin."],
  ["Group name is required.", "Bitte einen Gruppennamen eintragen.", "Lütfen grup adını girin."],
  ["Hotel name is required", "Bitte den Hotelnamen eintragen.", "Lütfen otel adını girin."],
  ["Timezone is required", "Bitte die Zeitzone eintragen.", "Lütfen saat dilimini girin."],
  ["Enter a valid email.", "Bitte eine gültige E-Mail-Adresse eingeben.", "Lütfen geçerli bir e-posta adresi girin."],
  ["Use HH:MM time.", "Bitte die Uhrzeit als HH:MM eingeben.", "Saati SS:DD biçiminde girin."],
  ["Use YYYY-MM-DD date.", "Bitte ein gültiges Datum eingeben.", "Lütfen geçerli bir tarih girin."],
  ["Use ISO country code, e.g. AT", "Bitte das Länderkürzel eingeben, z. B. AT.", "Ülke kodunu girin, ör. AT."],
  ["Use a 3-letter ISO code.", "Bitte einen Code mit 3 Buchstaben eingeben, z. B. EUR.", "3 harfli kod girin, ör. EUR."],
  ["Use a 3-letter currency code, e.g. EUR", "Bitte das Währungskürzel eingeben, z. B. EUR.", "Para birimi kodunu girin, ör. EUR."],
  ["Use a hex color like #9352f4", "Bitte einen Farbcode wie #9352f4 eingeben.", "#9352f4 gibi bir renk kodu girin."],
  ["Only letters, numbers and hyphens.", "Nur Buchstaben, Zahlen und Bindestriche.", "Yalnız harf, rakam ve tire kullanın."],

  // Website and view profiles
  ["No file was chosen.", "Es wurde keine Datei gewählt.", "Dosya seçilmedi."],
  ["The file is larger than 10 MB.", "Die Datei ist größer als 10 MB.", "Dosya 10 MB sınırını aşıyor."],
  ["You can upload JPG, PNG, WebP, AVIF or SVG.", "Möglich sind JPG, PNG, WebP, AVIF und SVG.", "Yalnızca JPG, PNG, WebP, AVIF veya SVG yüklenebilir."],
  ["This domain is already registered.", "Diese Domain ist schon eingetragen.", "Bu alan adı zaten kayıtlı."],
  ["Enter a valid domain, e.g. www.hotel.at.", "Bitte eine gültige Domain eingeben, z. B. www.hotel.at.", "Geçerli bir alan adı girin (örn. www.otel.com)."],
  ["The website could not be created. Please try again.", "Die Website konnte nicht angelegt werden. Bitte erneut versuchen.", "Web sitesi kaydı oluşturulamadı."],
  ["This selection is not valid.", "Diese Auswahl ist ungültig.", "Geçersiz koleksiyon."],
  ["The pricing mode is not valid.", "Die Preisart ist ungültig.", "Geçersiz fiyatlandırma modu."],
  ["The profile name must have 1 to 60 characters.", "Der Profilname muss 1 bis 60 Zeichen lang sein.", "Profil adı 1–60 karakter olmalı."],
  ["This profile name is reserved.", "Dieser Profilname ist reserviert.", "Bu profil adı ayrılmış."],
  ["A profile with this name already exists.", "Ein Profil mit diesem Namen gibt es schon.", "Bu adla bir profil zaten var."],
  ["The view could not be saved. Please try again.", "Die Ansicht konnte nicht gespeichert werden. Bitte erneut versuchen.", "Görünüm profilleri kaydedilemedi. Tekrar deneyin."],
  ["The entry was not found.", "Der Eintrag wurde nicht gefunden.", "Kayıt bulunamadı."],
  ["The reservation was not found.", "Die Reservierung wurde nicht gefunden.", "Rezervasyon bulunamadı."],
  ["The guest was not found.", "Der Gast wurde nicht gefunden.", "Misafir kaydı bulunamadı."],
  ["Create a hotel first.", "Bitte legen Sie zuerst Ihr Hotel an.", "Önce bir otel oluşturun."],
  ["Create a hotel first.", "Bitte legen Sie zuerst Ihr Hotel an.", "Önce otel oluşturun."],
  ["That did not work. Please try again.", "Das hat nicht geklappt. Bitte erneut versuchen.", "İşlem tamamlanamadı. Tekrar deneyin."],
  ["That did not work. Please try again.", "Das hat nicht geklappt. Bitte erneut versuchen.", "İşlem tamamlanamadı. Lütfen tekrar deneyin."],
  ["The day-end settings are locked. Only the owner can change them.", "Die Einstellungen zum Tagesabschluss sind gesperrt. Nur Inhaber können sie ändern.", "Gün sonu ayarları kilitli (\"Gün sonu seçenekleri değiştirilemez\"). Yalnızca otel sahibi değiştirebilir."],

  // Reservation commands
  ["Check-in did not work.", "Das Einchecken hat nicht geklappt.", "Check-in başarısız."],
  ["Bulk check-in failed.", "Das Einchecken hat nicht geklappt.", "Toplu check-in tamamlanamadı."],
  ["Bulk housekeeping update failed.", "Der Zimmerstatus konnte nicht geändert werden.", "Oda durumu güncellenemedi."],
  ["The room status could not be changed.", "Der Zimmerstatus konnte nicht geändert werden.", "Housekeeping güncellenemedi."],
  ["Guest name copied.", "Gastname kopiert.", "Misafir adı kopyalandı."],
  ["Phone number copied.", "Telefonnummer kopiert.", "Telefon kopyalandı."],
  ["E-mail address copied.", "E-Mail-Adresse kopiert.", "E-posta kopyalandı."],
  ["Reservation number copied.", "Reservierungsnummer kopiert.", "Rezervasyon numarası kopyalandı."],
  ["The confirmation text does not match. Nothing was deleted.", "Der Bestätigungstext stimmt nicht. Es wurde nichts gelöscht.", "Silme onayı hatalı. İşlem iptal edildi."],

  // Undoing a cancellation, check-in or check-out
  ["Please give a reason.", "Bitte einen Grund angeben.", "Bir açıklama / neden yazın."],
  ["Please choose a cancellation reason.", "Bitte einen Stornogrund wählen.", "İptal nedeni seçilmesi gerekiyor."],
  ["Only cancelled or no-show reservations can be restored.", "Nur Stornos und No-Shows können wieder aktiviert werden.", "Yalnızca iptal veya no-show rezervasyonlar geri alınabilir."],
  ["The stay is in the past. Please create a new reservation.", "Der Aufenthalt liegt in der Vergangenheit. Bitte eine neue Reservierung anlegen.", "Konaklama tarihi geçmiş bir rezervasyon geri alınamaz. Yeni rezervasyon açın."],
  ["The guest is not checked in.", "Der Gast ist nicht eingecheckt.", "Rezervasyon konaklamada değil."],
  ["A check-in can only be undone on the same day.", "Ein Check-in kann nur am selben Tag zurückgenommen werden.", "Check-in yalnızca yapıldığı gün geri alınabilir."],
  ["The night is already on the folio. Please post a correction first.", "Die Nächtigung ist schon auf dem Folio gebucht. Bitte zuerst korrigieren.", "Gecelik oda ücreti folyoya işlenmiş; önce düzeltme kaydı yapın."],
  ["The guest is not checked out.", "Der Gast ist nicht ausgecheckt.", "Rezervasyon çıkış yapmış değil."],
  ["A check-out can only be undone on the same day.", "Ein Check-out kann nur am selben Tag zurückgenommen werden.", "Check-out yalnızca yapıldığı gün geri alınabilir."],
  ["The folio is locked. Please unlock it first.", "Das Folio ist gesperrt. Bitte zuerst entsperren.", "Folyo kilitli. Önce folyo kilidini açın."],
  ["An invoice has been issued for this stay. Please cancel it first.", "Für diesen Aufenthalt gibt es schon eine Rechnung. Bitte zuerst stornieren.", "Bu konaklama için kesilmiş fatura var. Önce faturayı iptal edin."],
  ["The room is taken or blocked on these dates. Please move to another room first.", "Das Zimmer ist in diesem Zeitraum belegt oder gesperrt. Bitte zuerst in ein anderes Zimmer umbuchen.", "Oda bu tarihler için artık dolu veya bloklu. Önce başka odaya taşıyın."],
  ["The reservation has no room.", "Der Reservierung ist kein Zimmer zugewiesen.", "Rezervasyonun odası yok."],
  ["A completed registration card blocks this step.", "Ein abgeschlossenes Meldeblatt verhindert diesen Schritt.", "Tamamlanmış kayıt kartı nedeniyle işlem yapılamıyor."],
  ["The database is not up to date yet (20260925120000_reservation_reopen.sql).", "Die Datenbank ist noch nicht auf dem neuesten Stand (20260925120000_reservation_reopen.sql).", "Veritabanı güncellemesi eksik: 20260925120000_reservation_reopen.sql migration'ını uygulayın."],
  ["The room was just taken for these dates. Choose a free room below or change the dates.", "Das Zimmer wurde in diesem Zeitraum gerade vergeben. Bitte unten ein freies Zimmer wählen oder die Daten ändern.", "Oda bu tarih aralığında az önce doldu. Aşağıdan boş bir oda seçin veya tarihleri değiştirin."],

  // Quick reservation form
  ["Choose a guest or create a new one.", "Bitte einen Gast wählen oder neu anlegen.", "Misafir seçin veya yeni misafir oluşturun."],
  ["The chosen guest belongs to another hotel. Please choose again.", "Der gewählte Gast gehört zu einem anderen Hotel. Bitte neu wählen.", "Seçili misafir bu otele ait değil. Misafiri yeniden seçin."],
  ["Please enter the arrival date.", "Bitte die Anreise eintragen.", "Giriş tarihi gerekli."],
  ["Please enter the departure date.", "Bitte die Abreise eintragen.", "Çıkış tarihi gerekli."],
  ["The departure must be at least one night after the arrival.", "Die Abreise muss mindestens eine Nacht nach der Anreise liegen.", "Çıkış tarihi girişten sonra olmalı (en az 1 gece)."],
  ["At least one adult is needed.", "Mindestens ein Erwachsener ist nötig.", "En az 1 yetişkin gerekli."],
  ["The number of children is not valid.", "Die Zahl der Kinder ist ungültig.", "Çocuk sayısı geçersiz."],
  ["Guest e-mail is required.", "Bitte die E-Mail-Adresse des Gastes eintragen.", "Misafirin e-posta adresi gerekli."],
  ["Guest phone is required.", "Bitte die Telefonnummer des Gastes eintragen.", "Misafirin telefon numarası gerekli."],
  ["Enter at least one of phone, e-mail or ID document for the guest.", "Bitte Telefon, E-Mail oder Ausweisnummer des Gastes eintragen.", "Misafir için telefon, e-posta veya kimlikten en az biri gerekli."],
  ["Guest ID / passport number is required.", "Bitte die Ausweis- oder Passnummer des Gastes eintragen.", "Misafirin kimlik / pasaport numarası gerekli."],
  ["Guest date of birth is required.", "Bitte das Geburtsdatum des Gastes eintragen.", "Misafirin doğum tarihi gerekli."],
  ["Guest nationality is required.", "Bitte die Staatsangehörigkeit des Gastes eintragen.", "Misafirin uyruğu gerekli."],
  ["Guest gender is required.", "Bitte das Geschlecht des Gastes angeben.", "Misafirin cinsiyeti gerekli."],
  ["Enter a valid guest e-mail.", "Bitte eine gültige E-Mail-Adresse eingeben.", "Lütfen misafir için geçerli bir e-posta adresi girin."],
  ["Select a valid guest gender.", "Bitte eine gültige Auswahl beim Geschlecht treffen.", "Lütfen geçerli bir cinsiyet seçin."],

  // View profiles
  ["This view is not valid.", "Diese Ansicht ist ungültig.", "Profil yapılandırması geçersiz."],
  ["At least one of guest, room or status must stay visible.", "Mindestens Gast, Zimmer oder Status muss sichtbar bleiben.", "En az bir kimlik sütunu (misafir/oda/durum) görünür olmalı."],
];

/** Families of messages where the exact object does not help the reader. */
const PATTERNS: readonly { test: RegExp; en: string; de: string; tr: string }[] = [
  {
    // Database refused the write because of the role – never show that wording.
    test: /row-level security|permission denied for/i,
    en: "Your role does not allow this.",
    de: "Dafür fehlt Ihnen die Berechtigung.",
    tr: "Bu işlem için yetkiniz yok.",
  },
  {
    test: /violates (?:foreign key|check|unique|not-null)|duplicate key|schema cache|relation "|column "|syntax error|JWT|fetch failed/i,
    en: "That did not work. Please check your entries and try again.",
    de: "Das hat nicht geklappt. Bitte Angaben prüfen und erneut versuchen.",
    tr: "İşlem tamamlanamadı. Girişleri kontrol edip tekrar deneyin.",
  },
  {
    test: /^Invalid [^.]+\.$/,
    en: "Something in your entries is missing or not valid. Please check.",
    de: "Eine Angabe fehlt oder ist ungültig. Bitte prüfen.",
    tr: "Bir bilgi eksik veya geçersiz. Lütfen kontrol edin.",
  },
  {
    test: /^(?:[A-Za-z]+ ){1,4}not found\.$/,
    en: "This entry was not found. Please reload the page.",
    de: "Der Eintrag wurde nicht gefunden. Bitte die Seite neu laden.",
    tr: "Kayıt bulunamadı. Lütfen sayfayı yenileyin.",
  },
  {
    test: /^Could not (?:delete|remove|void)\b.+\.$/,
    en: "This could not be removed. Please try again.",
    de: "Das konnte nicht entfernt werden. Bitte erneut versuchen.",
    tr: "Kaldırılamadı. Lütfen tekrar deneyin.",
  },
  {
    test: /^Could not load\b.+\.$/,
    en: "This could not be loaded. Please reload the page.",
    de: "Das konnte nicht geladen werden. Bitte laden Sie die Seite neu.",
    tr: "Yüklenemedi. Lütfen sayfayı yenileyin.",
  },
  {
    test: /^Could not .+\.$/,
    en: "This could not be saved. Please try again.",
    de: "Das konnte nicht gespeichert werden. Bitte erneut versuchen.",
    tr: "Kaydedilemedi. Lütfen tekrar deneyin.",
  },
];

const INDEX = new Map<string, Entry>();
for (const entry of [...MESSAGES, ...appErrorTexts().map((text): Entry => [text.en, text.de, text.tr])]) {
  for (const text of entry) if (!INDEX.has(text)) INDEX.set(text, entry);
}

const pick = (language: AppLanguage, en: string, de: string, tr: string) => (language === "de" ? de : language === "tr" ? tr : en);

/** A message from a server action in the reader's language. */
export function translateActionMessage(message: string, language: AppLanguage): string;
export function translateActionMessage(message: string | null | undefined, language: AppLanguage): string | undefined;
export function translateActionMessage(message: string | null | undefined, language: AppLanguage): string | undefined {
  if (!message) return undefined;
  const text = message.trim();
  const known = INDEX.get(text);
  if (known) {
    return pick(language, known[0], known[1], known[2]);
  }
  const inUse = /^This category is used by (\d+) room\(s\)/.exec(text);
  if (inUse) {
    return pick(language, text, `Diese Kategorie wird von ${inUse[1]} Zimmer(n) verwendet. Bitte zuerst dort ändern.`, `Bu kategoriyi ${inUse[1]} oda kullanıyor. Önce o odaları değiştirin.`);
  }
  const checkedIn = /^(\d+) check-in yapıldı(?: · (\d+) atlandı)?\.$/.exec(text);
  if (checkedIn) {
    const skipped = checkedIn[2];
    return pick(
      language,
      `${checkedIn[1]} checked in${skipped ? `, ${skipped} skipped` : ""}.`,
      `${checkedIn[1]} eingecheckt${skipped ? `, ${skipped} übersprungen` : ""}.`,
      text,
    );
  }
  const cleaned = /^(\d+) oda “Temiz” işaretlendi\.$/.exec(text);
  if (cleaned) return pick(language, `${cleaned[1]} rooms marked as clean.`, `${cleaned[1]} Zimmer als sauber markiert.`, text);
  const exported = /^(\d+) rezervasyon CSV olarak indirildi\.$/.exec(text);
  if (exported) return pick(language, `${exported[1]} reservations downloaded as CSV.`, `${exported[1]} Reservierungen als CSV heruntergeladen.`, text);
  const capacity = /^Oda kapasitesi (\d+) kişi; (\d+) kişi seçildi\.$/.exec(text);
  if (capacity) {
    return pick(
      language,
      `The room sleeps ${capacity[1]}; you entered ${capacity[2]} people.`,
      `Das Zimmer hat Platz für ${capacity[1]} Personen; eingetragen sind ${capacity[2]}.`,
      text,
    );
  }
  const card = /^Guest card is missing: (.+)\.$/.exec(text);
  if (card) return pick(language, text, `Am Meldeblatt fehlt: ${card[1]}.`, `Kayıt formunda eksik: ${card[1]}.`);
  const family = PATTERNS.find((pattern) => pattern.test.test(text));
  return family ? pick(language, family.en, family.de, family.tr) : text;
}
