import type { AppLanguage } from "@/lib/i18n";

type BookingEngineStrings = {
  title: string; subtitle: string; openPage: string; settingsLink: string; closed: string;
  siteTitle: string; siteSubtitle: string; openSite: string;
  siteInfo: (languages: string, currency: string) => string; siteDefaults: string;
  checkTitle: string; checkSubtitle: string;
  server: [ok: string, missing: string];
  online: [ok: string, missing: string, fix: string];
  roomTypes: { ok: string; unlinked: (count: number) => string; none: string; fix: string };
  plans: { withAgency: (count: number, agency: string) => string; general: string; otherAgencies: string; none: string; fix: string };
  agency: { ok: (name: string) => string; unknown: string; missing: string; fix: string };
  prices: [ok: string, missing: string, fix: string];
  address: { ok: (path: string) => string; missing: string; fix: string };
  domains: { list: (names: string) => string; unverified: string; missing: string; fix: string };
  google: [ok: string, missing: string];
  mail: [ok: string, missing: string];
  recipient: { ok: (address: string) => string; missing: string; fix: string };
};

const de: BookingEngineStrings = {
  title: "Ihr Buchungslink",
  subtitle: "Hier buchen Ihre Gäste direkt, mit aktuellen Preisen und freien Zimmern. Änderungen im PMS sind beim nächsten Aufruf der Seite sichtbar.",
  openPage: "Seite öffnen",
  settingsLink: "Einstellungen zur Online-Buchung",
  closed: "Die Seite ist für Gäste gerade geschlossen. Bitte die offenen Punkte unten erledigen.",
  siteTitle: "Hotel-Website",
  siteSubtitle: "Inhalte, Farben und Sprachen kommen aus Ihren Einstellungen, Zimmer und Preise direkt aus dem PMS.",
  openSite: "Website öffnen",
  siteInfo: (languages, currency) => `Sprachen: ${languages} · Währung: ${currency}`,
  siteDefaults: "Sie haben die Website noch nicht eingerichtet. Sie läuft mit den Angaben aus Ihrem Hotelprofil.",
  checkTitle: "Bereit für Buchungen?",
  checkSubtitle: "Das prüfen wir für die Online-Buchung und Google Hotels.",
  server: ["Verbindung zum Server ist eingerichtet", "SUPABASE_SERVICE_ROLE_KEY fehlt beim Hosting. Ohne diesen Schlüssel öffnet sich die Seite nicht."],
  online: ["Online-Buchung ist offen", "Online-Buchung ist geschlossen („Im Portal verbergen“ ist aktiv)", "Einstellungen öffnen"],
  roomTypes: { ok: "Zimmerkategorien sind mit den Preisen verbunden", unlinked: (count) => `${count} Zimmerkategorie(n) ohne Verbindung zu den Preisen`, none: "Es gibt noch keine Zimmertypen", fix: "Zimmerkategorien abgleichen" },
  plans: {
    withAgency: (count, agency) => `${count} Ratencode(s) online buchbar (${agency} und allgemeine)`,
    general: "Allgemeine Ratencodes sind online buchbar",
    otherAgencies: "Kein Ratencode ist online buchbar, alle gehören zu anderen Partnern. Bitte einen allgemeinen anlegen.",
    none: "Es gibt noch keinen aktiven Ratencode, zum Beispiel BAR",
    fix: "Ratencodes öffnen",
  },
  agency: {
    ok: (name) => `Partner für Online-Buchungen: ${name}. Dessen Preise gelten automatisch.`,
    unknown: "unbekannt",
    missing: "Kein eigener Partner für Online-Buchungen gewählt. Es gelten die allgemeinen Ratencodes.",
    fix: "Einstellungen öffnen",
  },
  prices: ["Preise ab heute sind eingetragen", "Ab heute sind keine Preise eingetragen. Tage ohne Preis sind nicht buchbar.", "Preiskalender öffnen"],
  address: { ok: (path) => `Kurzadresse: ${path}`, missing: "Keine Kurzadresse festgelegt. Die Seite läuft unter der Hotel-Nummer.", fix: "Hotelprofil öffnen" },
  domains: { list: (names) => `Domains: ${names}`, unverified: "noch nicht bestätigt", missing: "Keine eigene Domain verbunden. Die Website läuft unter der Adresse oben.", fix: "Domain verbinden" },
  google: ["Google-Hotels-Schnittstelle ist aktiv", "Google-Hotels-Schnittstelle ist aus. Beim Hosting fehlt GOOGLE_ARI_TOKEN."],
  mail: ["E-Mails gehen an Gast und Hotel", "E-Mail-Versand ist aus. Beim Hosting fehlen RESEND_API_KEY und MAIL_FROM. Buchungen werden trotzdem gespeichert."],
  recipient: { ok: (address) => `Buchungen melden wir an ${address}`, missing: "Keine Adresse für neue Buchungen hinterlegt", fix: "Adresse eintragen" },
};

const en: BookingEngineStrings = {
  title: "Your booking link",
  subtitle: "Guests book here directly, with live prices and availability. Changes in the PMS show the next time the page loads.",
  openPage: "Open page",
  settingsLink: "Online booking settings",
  closed: "The page is closed to guests right now. Please complete the open items below.",
  siteTitle: "Hotel website",
  siteSubtitle: "Content, colours and languages come from your settings, rooms and prices straight from the PMS.",
  openSite: "Open website",
  siteInfo: (languages, currency) => `Languages: ${languages} · Currency: ${currency}`,
  siteDefaults: "You have not set up the website yet. It runs with the details from your hotel profile.",
  checkTitle: "Ready for bookings?",
  checkSubtitle: "What we check for online booking and Google Hotels.",
  server: ["Server connection is set up", "SUPABASE_SERVICE_ROLE_KEY is missing at your hosting. The page cannot open without it."],
  online: ["Online booking is open", "Online booking is closed (“Hide in portal” is on)", "Open settings"],
  roomTypes: { ok: "Room categories are linked to prices", unlinked: (count) => `${count} room category(ies) not linked to prices`, none: "There are no room types yet", fix: "Sync room categories" },
  plans: {
    withAgency: (count, agency) => `${count} rate plan(s) bookable online (${agency} and general ones)`,
    general: "General rate plans are bookable online",
    otherAgencies: "No rate plan is bookable online, all of them belong to other partners. Please create a general one.",
    none: "There is no active rate plan yet, for example BAR",
    fix: "Open rate plans",
  },
  agency: {
    ok: (name) => `Partner for online bookings: ${name}. Its prices apply automatically.`,
    unknown: "unknown",
    missing: "No separate partner chosen for online bookings. The general rate plans apply.",
    fix: "Open settings",
  },
  prices: ["Prices from today on are entered", "No prices entered from today on. Days without a price cannot be booked.", "Open rate calendar"],
  address: { ok: (path) => `Short address: ${path}`, missing: "No short address set. The page runs under the hotel number.", fix: "Open hotel profile" },
  domains: { list: (names) => `Domains: ${names}`, unverified: "not confirmed yet", missing: "No domain of your own connected. The website runs under the address above.", fix: "Connect a domain" },
  google: ["Google Hotels connection is on", "Google Hotels connection is off. GOOGLE_ARI_TOKEN is missing at your hosting."],
  mail: ["E-mails go to the guest and the hotel", "E-mail is off. RESEND_API_KEY and MAIL_FROM are missing at your hosting. Bookings are still saved."],
  recipient: { ok: (address) => `New bookings are reported to ${address}`, missing: "No address set for new bookings", fix: "Enter address" },
};

const tr: BookingEngineStrings = {
  title: "Rezervasyon linkiniz",
  subtitle: "Misafirleriniz bu adresten canlı fiyat ve müsaitlikle rezervasyon yapar. PMS'te yaptığınız değişiklik, sayfa yeniden açıldığında görünür.",
  openPage: "Sayfayı aç",
  settingsLink: "Online rezervasyon ayarları",
  closed: "Sayfa şu anda misafirlere kapalı. Aşağıdaki açık maddeleri tamamlayın.",
  siteTitle: "Otel web sitesi",
  siteSubtitle: "İçerik, renkler ve diller ayarlarınızdan, oda ve fiyatlar doğrudan PMS'ten gelir.",
  openSite: "Web sitesini aç",
  siteInfo: (languages, currency) => `Diller: ${languages} · Para birimi: ${currency}`,
  siteDefaults: "Web sitesini henüz kurmadınız. Şimdilik otel profilinizdeki bilgilerle çalışıyor.",
  checkTitle: "Rezervasyona hazır mı?",
  checkSubtitle: "Online rezervasyon ve Google Hotels için kontrol ettiklerimiz.",
  server: ["Sunucu bağlantısı kurulu", "Hosting ayarlarında SUPABASE_SERVICE_ROLE_KEY eksik. Bu anahtar olmadan sayfa açılmaz."],
  online: ["Online rezervasyon açık", "Online rezervasyon kapalı (“Portalda gizle” işaretli)", "Ayarları aç"],
  roomTypes: { ok: "Oda kategorileri fiyatlara bağlı", unlinked: (count) => `${count} oda kategorisi fiyatlara bağlı değil`, none: "Henüz oda tipi yok", fix: "Oda kategorilerini eşitle" },
  plans: {
    withAgency: (count, agency) => `${count} fiyat planı online satılabilir (${agency} ve genel planlar)`,
    general: "Genel fiyat planları online satılabilir",
    otherAgencies: "Hiçbir plan online satılamıyor, hepsi başka acentelere ait. Lütfen genel bir plan oluşturun.",
    none: "Aktif fiyat planı yok, örneğin BAR",
    fix: "Fiyat planlarını aç",
  },
  agency: {
    ok: (name) => `Online satış acentesi: ${name}. Bu acentenin fiyatları otomatik kullanılır.`,
    unknown: "bilinmiyor",
    missing: "Online satış için ayrı acente seçilmedi. Genel planlar geçerli.",
    fix: "Ayarları aç",
  },
  prices: ["Bugünden sonrası için fiyat girilmiş", "Bugünden sonrası için fiyat yok. Fiyatı olmayan günler satılmaz.", "Fiyat takvimini aç"],
  address: { ok: (path) => `Kısa adres: ${path}`, missing: "Kısa adres belirlenmedi. Sayfa otel numarasıyla çalışır.", fix: "Otel profilini aç" },
  domains: { list: (names) => `Alan adları: ${names}`, unverified: "henüz doğrulanmadı", missing: "Kendi alan adınız bağlı değil. Site yukarıdaki adreste yayında.", fix: "Alan adı bağla" },
  google: ["Google Hotels bağlantısı açık", "Google Hotels bağlantısı kapalı. Hosting ayarlarında GOOGLE_ARI_TOKEN eksik."],
  mail: ["E-postalar misafire ve otele gider", "E-posta gönderimi kapalı. Hosting ayarlarında RESEND_API_KEY ve MAIL_FROM eksik. Rezervasyonlar yine de kaydedilir."],
  recipient: { ok: (address) => `Yeni rezervasyonlar ${address} adresine bildirilir`, missing: "Yeni rezervasyonlar için adres girilmedi", fix: "Adresi gir" },
};

const strings: Record<AppLanguage, BookingEngineStrings> = { de, en, tr };

export function getBookingEngineStrings(language: AppLanguage): BookingEngineStrings {
  return strings[language];
}
