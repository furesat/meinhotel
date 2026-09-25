// E-mail carrying the self check-in link to the guest (pure builder).

import { escapeHtml } from "@/lib/mail/booking-confirmation";
import type { CheckinLanguage } from "@/lib/vacation-rentals/self-checkin-i18n";

const COPY: Record<CheckinLanguage, { subject: string; hello: string; body: string; button: string; footer: string }> = {
  de: {
    subject: "Online-Check-in für Ihren Aufenthalt – {hotel}",
    hello: "Guten Tag {name},",
    body: "wir freuen uns auf Ihre Anreise am {date}. Bitte füllen Sie vorab das gesetzlich vorgeschriebene Gästeblatt aus. Danach finden Sie unter demselben Link rechtzeitig vor der Anreise Ihren Zugangscode und alle Anreise-Hinweise.",
    button: "Zum Online-Check-in",
    footer: "Bitte geben Sie diesen Link nicht weiter.",
  },
  en: {
    subject: "Online check-in for your stay – {hotel}",
    hello: "Hello {name},",
    body: "we look forward to your arrival on {date}. Please fill in the guest registration required by Austrian law in advance. The same link then shows your access code and arrival instructions shortly before arrival.",
    button: "Start online check-in",
    footer: "Please do not share this link.",
  },
  tr: {
    subject: "Konaklamanız için online check-in – {hotel}",
    hello: "Merhaba {name},",
    body: "{date} tarihindeki girişinizi bekliyoruz. Lütfen yasal olarak zorunlu misafir kayıt formunu önceden doldurun. Aynı linkte girişten önce kapı kodunuz ve varış talimatları görünecek.",
    button: "Online check-in'e başla",
    footer: "Lütfen bu linki paylaşmayın.",
  },
};

export function buildCheckinLinkMail(input: { language: CheckinLanguage; hotelName: string; guestName: string; arrival: string; url: string }) {
  const c = COPY[input.language];
  const fill = (s: string) => s.replace("{hotel}", input.hotelName).replace("{name}", input.guestName || "").replace("{date}", input.arrival);
  const subject = fill(c.subject);
  const text = `${fill(c.hello)}\n\n${fill(c.body)}\n\n${c.button}: ${input.url}\n\n${c.footer}\n${input.hotelName}`;
  const html = `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;color:#0f172a">
<p>${escapeHtml(fill(c.hello))}</p>
<p>${escapeHtml(fill(c.body))}</p>
<p><a href="${escapeHtml(input.url)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">${escapeHtml(c.button)}</a></p>
<p style="font-size:12px;color:#64748b">${escapeHtml(c.footer)}<br>${escapeHtml(input.hotelName)}</p>
</div>`;
  return { subject, text, html };
}
