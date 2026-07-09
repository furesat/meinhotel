// E-mail content for online bookings: a Turkish confirmation for the guest
// and a notification for the hotel's reservation inbox. Pure builders so the
// wording and escaping are unit-testable.

import { formatMoneyCents } from "@/lib/invoices/money";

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

function wrap(title: string, intro: string, table: string, footer: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;">
  <h2 style="font-size:20px;">${escapeHtml(title)}</h2>
  <p style="font-size:14px;line-height:1.5;">${escapeHtml(intro)}</p>
  <table style="font-size:14px;border-collapse:collapse;">${table}</table>
  <p style="font-size:12px;color:#64748b;line-height:1.5;">${escapeHtml(footer)}</p>
</div>`;
}

function stayPairs(d: BookingEmailData): [string, string][] {
  return [
    ["Referans", d.reference],
    ["Giriş", d.checkIn],
    ["Çıkış", `${d.checkOut} (${d.nights} gece)`],
    ["Oda", d.roomTypeName],
    ["Plan", d.planLabel],
    ["Kişi", `${d.adults} yetişkin${d.childAges.length ? ` + ${d.childAges.length} çocuk (${d.childAges.join(", ")})` : ""}`],
    ["Toplam", formatMoneyCents(d.totalCents, d.currency)],
  ];
}

/** Confirmation for the guest (Turkish). */
export function buildGuestConfirmation(d: BookingEmailData): { subject: string; html: string; text: string } {
  const statusLine =
    d.status === "confirmed"
      ? "Rezervasyonunuz onaylanmıştır."
      : "Rezervasyon talebiniz alınmıştır; otel onayladığında ayrıca bilgilendirileceksiniz.";
  const subject = `${d.hotelName} — Rezervasyon ${d.status === "confirmed" ? "Onayı" : "Talebiniz"} (${d.reference})`;
  const pairs = stayPairs(d);
  const footer = "Ödemeniz otelde tahsil edilecektir. Sorularınız için bu e-postayı yanıtlayabilirsiniz.";
  const html = wrap(
    subject,
    `Sayın ${d.guestFirstName} ${d.guestLastName}, ${statusLine}`,
    rows(pairs),
    footer,
  );
  const text = [
    `Sayın ${d.guestFirstName} ${d.guestLastName},`,
    statusLine,
    "",
    ...pairs.map(([label, value]) => `${label}: ${value}`),
    "",
    footer,
  ].join("\n");
  return { subject, html, text };
}

/** Notification for the hotel's reservation inbox. */
export function buildHotelNotification(d: BookingEmailData): { subject: string; html: string; text: string } {
  const subject = `Yeni online rezervasyon — ${d.guestFirstName} ${d.guestLastName} · ${d.checkIn} (${d.reference})`;
  const pairs: [string, string][] = [
    ...stayPairs(d),
    ["Misafir", `${d.guestFirstName} ${d.guestLastName}`],
    ["E-posta", d.guestEmail],
    ["Telefon", d.guestPhone],
    ...(d.note ? ([["Misafir notu", d.note]] as [string, string][]) : []),
    ["Durum", d.status === "confirmed" ? "Onaylı" : "Talep (inquiry)"],
  ];
  const footer = d.bookingUrl
    ? `Rezervasyon PMS'te açıldı. Booking sayfası: ${d.bookingUrl}`
    : "Rezervasyon PMS'te açıldı — Rezervasyonlar ekranından yönetebilirsiniz.";
  const html = wrap(subject, "Booking engine üzerinden yeni bir rezervasyon geldi.", rows(pairs), footer);
  const text = [
    "Booking engine üzerinden yeni bir rezervasyon geldi.",
    "",
    ...pairs.map(([label, value]) => `${label}: ${value}`),
    "",
    footer,
  ].join("\n");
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
