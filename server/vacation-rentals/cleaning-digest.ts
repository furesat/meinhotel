/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Sends tomorrow's cleaning list to every recipient (assigned member or the
// Objekt's cleaning e-mail). Used by the evening scheduled job (once per day
// per recipient, via vr_notification_log) and by the manual button.

import { mailConfigured, sendMail } from "@/lib/mail/send";
import { addDays } from "@/lib/vacation-rentals/portfolio";
import { buildCleaningDigestMail, digestByRecipient, type DigestJob } from "@/lib/vacation-rentals/cleaning-digest";
import { getTurnoverStrings } from "@/lib/vacation-rentals/turnover-i18n";
import type { AppLanguage } from "@/lib/i18n";
import { loadTurnovers } from "@/server/vacation-rentals/turnover";

export type EmailResolver = (userIds: string[]) => Promise<Map<string, string>>;

export async function sendCleaningDigest(
  db: any,
  hotel: { id: string; name: string; timezone: string; default_language?: string | null },
  today: string,
  resolveEmails: EmailResolver,
  opts: { onceViaLog: boolean },
): Promise<{ sent: number; skipped: number; recipients: number; error?: string }> {
  if (!mailConfigured()) return { sent: 0, skipped: 0, recipients: 0, error: "mail_off" };
  const date = addDays(today, 1);
  const data = await loadTurnovers(db, hotel.id, today);
  if (!data.available) return { sent: 0, skipped: 0, recipients: 0, error: "unavailable" };
  const jobs = data.jobs.filter((j) => j.date === date);
  if (!jobs.length) return { sent: 0, skipped: 0, recipients: 0 };
  const taskByKey = new Map(data.tasks.map((t) => [`${t.room_id}|${t.work_date}`, t]));
  const unitById = new Map(data.units.map((u) => [u.id, u]));
  const propertyById = new Map(data.properties.map((p) => [p.id, p]));
  const emails = await resolveEmails([...new Set(jobs.map((j) => taskByKey.get(`${j.roomId}|${j.date}`)?.assignee_user_id).filter(Boolean) as string[])]);
  const items: DigestJob[] = [];
  for (const job of jobs) {
    const unit = unitById.get(job.roomId);
    const p = unit ? propertyById.get(unit.propertyId) : undefined;
    if (!unit || !p) continue;
    const task = taskByKey.get(`${job.roomId}|${job.date}`);
    items.push({
      job,
      unit: unit.number,
      status: task?.status ?? "pending",
      assigneeEmail: task?.assignee_user_id ? emails.get(task.assignee_user_id) ?? null : null,
      property: {
        name: p.name,
        address: [p.address_line, [p.zip, p.city].filter(Boolean).join(" ")].filter(Boolean).join(", "),
        access_code: p.access_code,
        check_in_time: p.check_in_time,
        check_out_time: p.check_out_time,
        cleaning_email: (p as { cleaning_email?: string | null }).cleaning_email ?? null,
      },
    });
  }
  const language = (hotel.default_language === "tr" || hotel.default_language === "en" ? hotel.default_language : "de") as AppLanguage;
  const t = getTurnoverStrings(language).mail;
  const byRecipient = digestByRecipient(items, t);
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const dateLabel = new Intl.DateTimeFormat(locale, { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
  let sent = 0;
  let skipped = 0;
  for (const [recipient, lines] of byRecipient) {
    if (opts.onceViaLog) {
      // Claim the (recipient, day) slot first: a concurrent run loses the insert.
      const { error } = await db.from("vr_notification_log").insert({ hotel_id: hotel.id, kind: "cleaning_digest", recipient, ref_date: date });
      if (error) {
        skipped += 1;
        continue;
      }
    }
    const mail = buildCleaningDigestMail({ hotelName: hotel.name, dateLabel, lines, t });
    const result = await sendMail({ to: recipient, ...mail });
    if (result.sent) sent += 1;
    else if (opts.onceViaLog) {
      // Release the slot so the next run retries.
      await db.from("vr_notification_log").delete().eq("hotel_id", hotel.id).eq("kind", "cleaning_digest").eq("recipient", recipient).eq("ref_date", date);
    }
  }
  return { sent, skipped, recipients: byRecipient.size };
}

/** Login e-mails through the Auth admin API (service-role client only). */
export function serviceEmailResolver(service: any): EmailResolver {
  return async (ids) => {
    const out = new Map<string, string>();
    for (const id of ids) {
      const { data } = await service.auth.admin.getUserById(id);
      if (data?.user?.email) out.set(id, data.user.email);
    }
    return out;
  };
}
