import type { AppLanguage } from "@/lib/i18n";

const tr = {
  tab: "Self check-in",
  title: "Self check-in",
  subtitle: "Misafire gizli bir link gönderin: Avusturya misafir kayıt formunu (Gästeblatt) kendisi doldurur, kapı / anahtar kutusu kodu ancak form tamamlanınca ve girişe objede ayarlanan saat kalınca görünür.",
  empty: "Önümüzdeki 14 günde dairelere giriş yok.",
  guest: "Misafir",
  stay: "Konaklama",
  registration: "Kayıt formu",
  link: "Link",
  create: "Link oluştur",
  send: "E-posta ile gönder",
  resend: "Tekrar gönder",
  created: "Self check-in linki hazır.",
  sent: "Link {email} adresine gönderildi.",
  sentAt: "Gönderildi",
  viewedAt: "Açıldı",
  notSent: "Gönderilmedi",
  cards: "{done}/{total} kişi",
  complete: "Tamam",
  noEmail: "Misafirin e-posta adresi yok. Linki kopyalayıp SMS / WhatsApp ile gönderin.",
  mailOff: "E-posta gönderimi ayarlı değil (RESEND_API_KEY / MAIL_FROM). Linki kopyalayıp gönderin.",
  forbidden: "Bu işlem için resepsiyon, yönetici veya otel sahibi olmalısınız.",
  invalid: "Rezervasyon bulunamadı.",
  unavailable: "Self check-in için veritabanı güncellemesi henüz uygulanmadı.",
  inHouse: "Konaklıyor",
  revealHours: "Kod kaç saat önce görünsün",
};

type Strings = typeof tr;

const de: Strings = {
  tab: "Self-Check-in",
  title: "Self-Check-in",
  subtitle: "Senden Sie dem Gast einen geheimen Link: Er füllt das Gästeblatt selbst aus; der Tür- / Schlüsselboxcode erscheint erst, wenn das Blatt vollständig ist und die im Objekt eingestellte Frist vor der Anreise erreicht ist.",
  empty: "Keine Anreisen in Wohnungen in den nächsten 14 Tagen.",
  guest: "Gast",
  stay: "Aufenthalt",
  registration: "Gästeblatt",
  link: "Link",
  create: "Link erstellen",
  send: "Per E-Mail senden",
  resend: "Erneut senden",
  created: "Self-Check-in-Link ist bereit.",
  sent: "Link an {email} gesendet.",
  sentAt: "Gesendet",
  viewedAt: "Geöffnet",
  notSent: "Nicht gesendet",
  cards: "{done}/{total} Personen",
  complete: "Vollständig",
  noEmail: "Keine E-Mail-Adresse beim Gast. Link kopieren und per SMS / WhatsApp senden.",
  mailOff: "E-Mail-Versand ist nicht eingerichtet (RESEND_API_KEY / MAIL_FROM). Link kopieren und senden.",
  forbidden: "Dafür sind Rezeptions-, Manager- oder Inhaberrechte nötig.",
  invalid: "Reservierung nicht gefunden.",
  unavailable: "Für den Self-Check-in fehlt noch das Datenbank-Update.",
  inHouse: "Im Haus",
  revealHours: "Code sichtbar ab (Stunden vor Anreise)",
};

const en: Strings = {
  tab: "Self check-in",
  title: "Self check-in",
  subtitle: "Send the guest a secret link: they fill in the Austrian registration sheet themselves; the door / key box code appears only when the sheet is complete and the property's lead time before arrival is reached.",
  empty: "No apartment arrivals in the next 14 days.",
  guest: "Guest",
  stay: "Stay",
  registration: "Registration",
  link: "Link",
  create: "Create link",
  send: "Send by e-mail",
  resend: "Send again",
  created: "Self check-in link is ready.",
  sent: "Link sent to {email}.",
  sentAt: "Sent",
  viewedAt: "Opened",
  notSent: "Not sent",
  cards: "{done}/{total} persons",
  complete: "Complete",
  noEmail: "The guest has no e-mail address. Copy the link and send it by SMS / WhatsApp.",
  mailOff: "E-mail is not configured (RESEND_API_KEY / MAIL_FROM). Copy the link and send it.",
  forbidden: "Front office, manager or owner rights are required.",
  invalid: "Reservation not found.",
  unavailable: "Self check-in needs a database update that is not applied yet.",
  inHouse: "In house",
  revealHours: "Show code (hours before arrival)",
};

export type CheckinAdminStrings = Strings;

export function getCheckinAdminStrings(language: AppLanguage): Strings {
  return language === "tr" ? tr : language === "en" ? en : de;
}
