// E-mail content for online bookings: a confirmation for the guest in the
// language they booked in, and a notification for the hotel's reservation inbox
// in the hotel's language. Pure builders so the wording and escaping are
// unit-testable.

import { formatHotelDate } from "@/lib/dates/format";
import { documentLocale } from "@/lib/invoices/document";
import { formatMoneyCents } from "@/lib/invoices/money";
import type { SupportedLocale } from "@/lib/localization/registry";

export type BookingEmailData = {
  hotelName: string;
  guestFirstName: string;
  guestLastName: string;
  guestEmail: string;
  guestPhone: string;
  checkIn: string;
  checkOut: string;
  nights: number;
  adults: number;
  childAges: number[];
  roomTypeName: string;
  planLabel: string;
  totalCents: number;
  currency: string;
  reference: string;
  status: "inquiry" | "confirmed";
  note?: string | null;
  bookingUrl?: string | null;
};

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function rows(pairs: [string, string][]): string {
  return pairs
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#64748b;white-space:nowrap;">${escapeHtml(label)}</td><td style="padding:6px 0;font-weight:600;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
}

function wrap(title: string, intro: string, table: string, footer: string, link: { url: string; label: string } | null): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;">
  <h2 style="font-size:20px;">${escapeHtml(title)}</h2>
  <p style="font-size:14px;line-height:1.5;">${escapeHtml(intro)}</p>
  <table style="font-size:14px;border-collapse:collapse;">${table}</table>
  ${link ? `<p style="font-size:14px;"><a href="${escapeHtml(link.url)}" style="color:#4338ca;font-weight:600;">${escapeHtml(link.label)}</a></p>` : ""}
  <p style="font-size:12px;color:#64748b;line-height:1.5;">${escapeHtml(footer)}</p>
</div>`;
}

type MailStrings = {
  labels: { reference: string; checkIn: string; checkOut: string; room: string; plan: string; guests: string; total: string; guest: string; email: string; phone: string; note: string; status: string };
  nights: (count: number) => string;
  adults: (count: number) => string;
  children: (ages: number[]) => string;
  confirmed: { subject: (d: BookingEmailData) => string; line: string; status: string };
  inquiry: { subject: (d: BookingEmailData) => string; line: string; status: string };
  greeting: (d: BookingEmailData) => string;
  footer: string;
  manage: string;
  hotel: { subject: (d: BookingEmailData, checkIn: string) => string; intro: string; footer: string; page: string };
};

const STRINGS: Record<SupportedLocale, MailStrings> = {
  de: {
    labels: { reference: "Buchungsnummer", checkIn: "Anreise", checkOut: "Abreise", room: "Zimmer", plan: "Tarif", guests: "Gäste", total: "Gesamt", guest: "Gast", email: "E-Mail", phone: "Telefon", note: "Nachricht", status: "Status" },
    nights: (n) => `${n} ${n === 1 ? "Nacht" : "Nächte"}`,
    adults: (n) => `${n} ${n === 1 ? "Erwachsener" : "Erwachsene"}`,
    children: (ages) => `${ages.length} ${ages.length === 1 ? "Kind" : "Kinder"} (${ages.join(", ")} J.)`,
    confirmed: { subject: (d) => `${d.hotelName}: Buchungsbestätigung ${d.reference}`, line: "Ihre Buchung ist bestätigt. Wir freuen uns auf Sie!", status: "Bestätigt" },
    inquiry: { subject: (d) => `${d.hotelName}: Ihre Buchungsanfrage ${d.reference}`, line: "wir haben Ihre Buchungsanfrage erhalten. Sobald das Hotel sie bestätigt, melden wir uns.", status: "Anfrage" },
    greeting: (d) => `Guten Tag ${d.guestFirstName} ${d.guestLastName},`,
    footer: "Bezahlt wird im Hotel. Bei Fragen antworten Sie einfach auf diese E-Mail.",
    manage: "Buchung ansehen",
    hotel: { subject: (d, checkIn) => `Neue Online-Buchung: ${d.guestFirstName} ${d.guestLastName}, ${checkIn} (${d.reference})`, intro: "Über die Hotel-Website ist eine neue Buchung eingegangen.", footer: "Die Buchung steht im PMS unter Reservierungen.", page: "Buchungsseite des Gastes" },
  },
  en: {
    labels: { reference: "Booking number", checkIn: "Check-in", checkOut: "Check-out", room: "Room", plan: "Rate", guests: "Guests", total: "Total", guest: "Guest", email: "Email", phone: "Phone", note: "Message", status: "Status" },
    nights: (n) => `${n} ${n === 1 ? "night" : "nights"}`,
    adults: (n) => `${n} ${n === 1 ? "adult" : "adults"}`,
    children: (ages) => `${ages.length} ${ages.length === 1 ? "child" : "children"} (aged ${ages.join(", ")})`,
    confirmed: { subject: (d) => `${d.hotelName}: booking confirmation ${d.reference}`, line: "Your booking is confirmed. We look forward to welcoming you!", status: "Confirmed" },
    inquiry: { subject: (d) => `${d.hotelName}: your booking request ${d.reference}`, line: "We have received your booking request and will write to you as soon as the hotel confirms it.", status: "Request" },
    greeting: (d) => `Dear ${d.guestFirstName} ${d.guestLastName},`,
    footer: "You pay at the hotel. If you have any questions, simply reply to this email.",
    manage: "View booking",
    hotel: { subject: (d, checkIn) => `New online booking: ${d.guestFirstName} ${d.guestLastName}, ${checkIn} (${d.reference})`, intro: "A new booking has arrived via the hotel website.", footer: "You will find the booking in the PMS under Reservations.", page: "Guest's booking page" },
  },
  tr: {
    labels: { reference: "Rezervasyon numarası", checkIn: "Giriş", checkOut: "Çıkış", room: "Oda", plan: "Plan", guests: "Kişi", total: "Toplam", guest: "Misafir", email: "E-posta", phone: "Telefon", note: "Misafir notu", status: "Durum" },
    nights: (n) => `${n} gece`,
    adults: (n) => `${n} yetişkin`,
    children: (ages) => `${ages.length} çocuk (${ages.join(", ")})`,
    confirmed: { subject: (d) => `${d.hotelName}: Rezervasyon onayı ${d.reference}`, line: "Rezervasyonunuz onaylanmıştır. Sizi ağırlamaktan mutluluk duyacağız.", status: "Onaylı" },
    inquiry: { subject: (d) => `${d.hotelName}: Rezervasyon talebiniz ${d.reference}`, line: "Rezervasyon talebiniz alınmıştır; otel onayladığında ayrıca bilgilendirileceksiniz.", status: "Talep" },
    greeting: (d) => `Sayın ${d.guestFirstName} ${d.guestLastName},`,
    footer: "Ödemeniz otelde tahsil edilecektir. Sorularınız için bu e-postayı yanıtlayabilirsiniz.",
    manage: "Rezervasyonu görüntüle",
    hotel: { subject: (d, checkIn) => `Yeni online rezervasyon: ${d.guestFirstName} ${d.guestLastName}, ${checkIn} (${d.reference})`, intro: "Otel web sitesi üzerinden yeni bir rezervasyon geldi.", footer: "Rezervasyonu PMS'te Rezervasyonlar ekranında bulabilirsiniz.", page: "Misafirin rezervasyon sayfası" },
  },
};

export function bookingMailLocale(value: string | null | undefined): SupportedLocale {
  return value === "en" || value === "tr" ? value : "de";
}

function stayPairs(d: BookingEmailData, locale: SupportedLocale): [string, string][] {
  const t = STRINGS[locale];
  return [
    [t.labels.reference, d.reference],
    [t.labels.checkIn, formatHotelDate(d.checkIn, locale)],
    [t.labels.checkOut, `${formatHotelDate(d.checkOut, locale)} (${t.nights(d.nights)})`],
    [t.labels.room, d.roomTypeName],
    [t.labels.plan, d.planLabel],
    [t.labels.guests, [t.adults(d.adults), d.childAges.length ? t.children(d.childAges) : ""].filter(Boolean).join(" + ")],
    [t.labels.total, formatMoneyCents(d.totalCents, d.currency, documentLocale(locale))],
  ];
}

/** Confirmation for the guest, in the language of the website they booked on. */
export function buildGuestConfirmation(d: BookingEmailData, locale: SupportedLocale): { subject: string; html: string; text: string } {
  const t = STRINGS[locale];
  const state = d.status === "confirmed" ? t.confirmed : t.inquiry;
  const subject = state.subject(d);
  const pairs = stayPairs(d, locale);
  const html = wrap(subject, `${t.greeting(d)} ${state.line}`, rows(pairs), t.footer, d.bookingUrl ? { url: d.bookingUrl, label: t.manage } : null);
  const text = [
    t.greeting(d),
    state.line,
    "",
    ...pairs.map(([label, value]) => `${label}: ${value}`),
    "",
    ...(d.bookingUrl ? [`${t.manage}: ${d.bookingUrl}`, ""] : []),
    t.footer,
  ].join("\n");
  return { subject, html, text };
}

/** Notification for the hotel's reservation inbox, in the hotel's language. */
export function buildHotelNotification(d: BookingEmailData, locale: SupportedLocale): { subject: string; html: string; text: string } {
  const t = STRINGS[locale];
  const subject = t.hotel.subject(d, formatHotelDate(d.checkIn, locale));
  const pairs: [string, string][] = [
    ...stayPairs(d, locale),
    [t.labels.guest, `${d.guestFirstName} ${d.guestLastName}`],
    [t.labels.email, d.guestEmail],
    [t.labels.phone, d.guestPhone],
    ...(d.note ? ([[t.labels.note, d.note]] as [string, string][]) : []),
    [t.labels.status, d.status === "confirmed" ? t.confirmed.status : t.inquiry.status],
  ];
  const html = wrap(subject, t.hotel.intro, rows(pairs), t.hotel.footer, d.bookingUrl ? { url: d.bookingUrl, label: t.hotel.page } : null);
  const text = [t.hotel.intro, "", ...pairs.map(([label, value]) => `${label}: ${value}`), "", ...(d.bookingUrl ? [`${t.hotel.page}: ${d.bookingUrl}`] : []), t.hotel.footer].join("\n");
  return { subject, html, text };
}

/** The hotel's reservation inbox: the (previously dead) reservationEmail
 * setting first, then the hotel's general contact address. */
export function resolveHotelRecipient(settings: unknown, contactEmail: string | null | undefined): string | null {
  const definition =
    settings && typeof settings === "object" && !Array.isArray(settings)
      ? ((settings as Record<string, unknown>).hotelDefinition as Record<string, unknown> | undefined)
      : undefined;
  const general = definition && typeof definition === "object" ? (definition.general as Record<string, unknown> | undefined) : undefined;
  const configured = general && typeof general.reservationEmail === "string" ? general.reservationEmail.trim() : "";
  if (configured) return configured;
  return contactEmail && contactEmail.trim() ? contactEmail.trim() : null;
}
