import { escapeHtml } from "@/lib/mail/booking-confirmation";
import type { AccountStrings } from "@/lib/account/i18n";

export type AccountMailKind = "signup" | "recovery" | "invite" | "added";

/** E-mails around a PMS account: confirmation, password reset, invitation. */
export function buildAccountMail(input: { kind: AccountMailKind; url: string; strings: AccountStrings; hotel?: string; role?: string }): { subject: string; html: string; text: string } {
  const { mail } = input.strings;
  const copy = mail[input.kind];
  const fill = (value: string) => value.replaceAll("{hotel}", input.hotel ?? "MeinHotel PMS").replaceAll("{role}", input.role ?? "");
  const subject = `${fill(copy.subject)} · MeinHotel PMS`;
  const body = fill(copy.body);
  const notes = input.kind === "added" ? [] : [mail.expiry, ...(input.kind === "invite" ? [] : [mail.ignore])];
  const html = `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;margin:0 auto;color:#0f172a;font-size:15px;line-height:1.55;">
  <p>${escapeHtml(mail.greeting)}</p>
  <p>${escapeHtml(body)}</p>
  <p style="margin:24px 0;"><a href="${escapeHtml(input.url)}" style="display:inline-block;padding:12px 20px;border-radius:10px;background:#4f46e5;color:#ffffff;font-weight:700;text-decoration:none;">${escapeHtml(copy.button)}</a></p>
  ${notes.map((note) => `<p style="font-size:13px;color:#475569;">${escapeHtml(note)}</p>`).join("\n  ")}
  <p style="font-size:12px;color:#475569;">${escapeHtml(mail.linkFallback)}<br><a href="${escapeHtml(input.url)}" style="color:#4f46e5;word-break:break-all;">${escapeHtml(input.url)}</a></p>
</div>`;
  const text = [mail.greeting, "", body, "", input.url, "", ...notes].join("\n");
  return { subject, html, text };
}
