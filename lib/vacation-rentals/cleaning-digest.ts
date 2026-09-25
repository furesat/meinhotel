// Evening cleaning digest: tomorrow's turnover jobs grouped per recipient
// (the assigned member's login e-mail, else the Objekt's cleaning e-mail).
// Pure; the scheduled job resolves e-mails and sends.

import { escapeHtml } from "@/lib/mail/booking-confirmation";
import { cleaningWindow, type TurnoverJob } from "@/lib/vacation-rentals/turnover";

export type DigestProperty = {
  name: string;
  address: string;
  access_code: string | null;
  check_in_time: string | null;
  check_out_time: string | null;
  cleaning_email: string | null;
};

export type DigestJob = { job: TurnoverJob; unit: string; property: DigestProperty; assigneeEmail: string | null; status: string };

export type DigestLine = { unit: string; propertyName: string; address: string; window: string; nextArrival: string; accessCode: string | null; urgent: boolean };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Recipient → lines. Finished jobs and jobs without any e-mail are left out. */
export function digestByRecipient(jobs: readonly DigestJob[], labels: { windowUntil: string; windowFrom: string; noArrival: string; arrival: string }): Map<string, DigestLine[]> {
  const out = new Map<string, DigestLine[]>();
  for (const item of jobs) {
    if (item.status === "done") continue;
    const recipient = (item.assigneeEmail ?? item.property.cleaning_email ?? "").trim().toLowerCase();
    if (!EMAIL.test(recipient)) continue;
    const w = cleaningWindow(item.job, item.property.check_out_time, item.property.check_in_time);
    const line: DigestLine = {
      unit: item.unit,
      propertyName: item.property.name,
      address: item.property.address,
      window: w.until ? labels.windowUntil.replace("{from}", w.from).replace("{until}", w.until) : labels.windowFrom.replace("{from}", w.from),
      nextArrival: item.job.nextArrival ? labels.arrival.replace("{date}", item.job.nextArrival.start) : labels.noArrival,
      accessCode: item.property.access_code,
      urgent: item.job.priority === "urgent",
    };
    out.set(recipient, [...(out.get(recipient) ?? []), line]);
  }
  for (const lines of out.values()) lines.sort((a, b) => Number(b.urgent) - Number(a.urgent) || a.propertyName.localeCompare(b.propertyName) || a.unit.localeCompare(b.unit, undefined, { numeric: true }));
  return out;
}

/** The hotel's local hour (0–23) right now. */
export function localHour(now: Date, timeZone: string): number {
  try {
    return Number(new Intl.DateTimeFormat("en-GB", { hour: "2-digit", hourCycle: "h23", timeZone }).format(now));
  } catch {
    return now.getUTCHours();
  }
}

/** The evening digest goes out from 17:00 local time (once per day, see the log). */
export const DIGEST_HOUR = 17;

export function buildCleaningDigestMail(input: {
  hotelName: string;
  dateLabel: string;
  lines: readonly DigestLine[];
  t: { subject: string; intro: string; code: string; urgent: string; footer: string };
}) {
  const subject = input.t.subject.replace("{date}", input.dateLabel).replace("{n}", String(input.lines.length));
  const rows = input.lines.map((l) => `${l.urgent ? `${input.t.urgent} · ` : ""}${l.propertyName} ${l.unit} · ${l.address} · ${l.window} · ${l.nextArrival}${l.accessCode ? ` · ${input.t.code}: ${l.accessCode}` : ""}`);
  const text = [input.t.intro.replace("{date}", input.dateLabel), "", ...rows.map((r) => `- ${r}`), "", input.t.footer, input.hotelName].join("\n");
  const html = `<div style="font-family:system-ui,sans-serif;max-width:640px;margin:auto;color:#0f172a">
<p>${escapeHtml(input.t.intro.replace("{date}", input.dateLabel))}</p>
<ul style="padding-left:18px">${input.lines
    .map(
      (l) =>
        `<li style="margin-bottom:8px">${l.urgent ? `<strong style="color:#b91c1c">${escapeHtml(input.t.urgent)}</strong> · ` : ""}<strong>${escapeHtml(`${l.propertyName} ${l.unit}`)}</strong><br>${escapeHtml(l.address)}<br>${escapeHtml(l.window)} · ${escapeHtml(l.nextArrival)}${
          l.accessCode ? `<br>${escapeHtml(input.t.code)}: <strong style="font-family:monospace">${escapeHtml(l.accessCode)}</strong>` : ""
        }</li>`,
    )
    .join("")}</ul>
<p style="font-size:12px;color:#64748b">${escapeHtml(input.t.footer)}<br>${escapeHtml(input.hotelName)}</p>
</div>`;
  return { subject, text, html };
}
