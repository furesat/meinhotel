/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// Scheduled Ferienwohnungen automations (service-role client, one hotel at a
// time): the self check-in link before arrival and the monthly owner statement.

import { randomBytes } from "node:crypto";
import { guestCardPayload, isMissingAustrianColumnError, withoutAustrianColumns } from "@/lib/guest-cards/payload";
import type { AppLanguage } from "@/lib/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { sendMail } from "@/lib/mail/send";
import { dueCheckinLinks, ownerStatementDue } from "@/lib/vacation-rentals/automation";
import { buildCheckinLinkMail } from "@/lib/vacation-rentals/checkin-mail";
import { getOwnerStatementStrings } from "@/lib/vacation-rentals/owner-statement-i18n";
import { buildOwnerStatementMail } from "@/lib/vacation-rentals/owner-statement-mail";
import { addDays } from "@/lib/vacation-rentals/portfolio";
import { resolveCheckinLanguage } from "@/lib/vacation-rentals/self-checkin-i18n";
import { loadOwnerStatement } from "@/server/vacation-rentals/owner-statement";
import type { VrProperty } from "@/server/vacation-rentals/portfolio";

export type AutomationHotel = { id: string; name: string; timezone: string; country?: string | null; currency?: string | null; default_language?: string | null };

const MAX_LINKS_PER_RUN = 10;

/** Registration cards for every occupant that has none yet (service-role twin of the desk action). */
export async function ensureGuestCards(service: any, hotel: AutomationHotel, reservationId: string): Promise<void> {
  const { data: occupants } = await service
    .from("stay_guests")
    .select("id, reservation_id, room_stay_id, guest_id, role, age_at_checkin, arrival_date, departure_date, occupant_status, guests(*), guest_cards(id)")
    .eq("hotel_id", hotel.id)
    .eq("reservation_id", reservationId)
    .neq("occupant_status", "REMOVED");
  for (const occupant of (occupants ?? []) as any[]) {
    const hasCard = Array.isArray(occupant.guest_cards) ? occupant.guest_cards.length > 0 : Boolean(occupant.guest_cards);
    if (hasCard) continue;
    const payload = guestCardPayload(hotel.id, hotel.country, occupant);
    let { error } = await service.from("guest_cards").upsert(payload, { onConflict: "stay_guest_id" });
    if (isMissingAustrianColumnError(error)) ({ error } = await service.from("guest_cards").upsert(withoutAustrianColumns(payload), { onConflict: "stay_guest_id" }));
  }
}

/** E-mail the self check-in link to arrivals inside their Objekt's lead window. */
export async function runAutoCheckinLinks(service: any, hotel: AutomationHotel, today: string, origin: string): Promise<number> {
  const { data: props, error } = await service.from("vr_properties").select("id, auto_checkin_days").eq("hotel_id", hotel.id).not("auto_checkin_days", "is", null);
  if (error || !props?.length) return 0;
  const days = new Map((props as any[]).map((p) => [p.id, p.auto_checkin_days as number]));
  const { data: rooms } = await service.from("rooms").select("id, vr_property_id").eq("hotel_id", hotel.id).in("vr_property_id", [...days.keys()]);
  const roomDays = new Map(((rooms ?? []) as any[]).map((r) => [r.id, days.get(r.vr_property_id) ?? null]));
  if (!roomDays.size) return 0;
  const { data: reservations } = await service
    .from("reservations")
    .select("id, room_id, check_in, status, guests(first_name, last_name, email)")
    .eq("hotel_id", hotel.id)
    .eq("status", "confirmed")
    .in("room_id", [...roomDays.keys()])
    .gte("check_in", today)
    .lte("check_in", addDays(today, 30))
    .limit(500);
  const list = (reservations ?? []) as any[];
  if (!list.length) return 0;
  const { data: links } = await service.from("vr_checkin_links").select("reservation_id, token, sent_at").eq("hotel_id", hotel.id).in("reservation_id", list.map((r) => r.id));
  const linkBy = new Map(((links ?? []) as any[]).map((l) => [l.reservation_id, l]));
  const due = dueCheckinLinks(
    list.map((r) => ({
      reservationId: r.id,
      checkIn: r.check_in,
      status: r.status,
      guestEmail: r.guests?.email ?? null,
      autoDays: roomDays.get(r.room_id) ?? null,
      sentAt: linkBy.get(r.id)?.sent_at ?? null,
      reservation: r,
    })),
    today,
  ).slice(0, MAX_LINKS_PER_RUN);
  const language = resolveCheckinLanguage(null, hotel.default_language);
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  let sent = 0;
  for (const item of due) {
    await ensureGuestCards(service, hotel, item.reservationId);
    let token: string | undefined = linkBy.get(item.reservationId)?.token;
    if (!token) {
      token = randomBytes(20).toString("hex");
      const { error: insertError } = await service.from("vr_checkin_links").insert({ hotel_id: hotel.id, reservation_id: item.reservationId, token });
      if (insertError) continue;
    }
    // Claim the send first so a concurrent run cannot mail the guest twice.
    const { data: claimed } = await service
      .from("vr_checkin_links")
      .update({ sent_at: new Date().toISOString() })
      .eq("hotel_id", hotel.id)
      .eq("reservation_id", item.reservationId)
      .is("sent_at", null)
      .select("id");
    if (!claimed?.length) continue;
    const r = item.reservation;
    const mail = buildCheckinLinkMail({
      language,
      hotelName: hotel.name,
      guestName: [r.guests?.first_name, r.guests?.last_name].filter(Boolean).join(" "),
      arrival: new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${r.check_in}T00:00:00Z`)),
      url: `${origin}/checkin/${token}`,
    });
    const result = await sendMail({ to: String(item.guestEmail).trim(), ...mail });
    if (result.sent) sent += 1;
    else await service.from("vr_checkin_links").update({ sent_at: null }).eq("hotel_id", hotel.id).eq("reservation_id", item.reservationId);
  }
  return sent;
}

/** From the 2nd of the month: last month's statement to each owner who wants it, once. */
export async function runOwnerStatements(service: any, hotel: AutomationHotel, today: string, origin: string): Promise<number> {
  const { due, month } = ownerStatementDue(today);
  if (!due) return 0;
  const { data: props, error } = await service.from("vr_properties").select("*").eq("hotel_id", hotel.id).eq("owner_statement_auto", true).not("owner_email", "is", null);
  if (error || !props?.length) return 0;
  const language = (hotel.default_language === "tr" || hotel.default_language === "en" ? hotel.default_language : "de") as AppLanguage;
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const t = getOwnerStatementStrings(language);
  let sent = 0;
  for (const property of props as VrProperty[]) {
    const email = String(property.owner_email).trim().toLowerCase();
    // One owner may own several Objekte: the log key is per Objekt.
    const recipient = `${email}#${property.id}`;
    const { error: claimError } = await service.from("vr_notification_log").insert({ hotel_id: hotel.id, kind: "owner_statement", recipient, ref_date: `${month}-01` });
    if (claimError) continue;
    const { statement } = await loadOwnerStatement(service, hotel.id, property, month);
    const mail = buildOwnerStatementMail({
      statement,
      t,
      money: (c) => formatMoneyCents(c, hotel.currency ?? "EUR", locale),
      propertyName: property.name,
      monthLabel: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`)),
      senderName: hotel.name,
    });
    const { data: link } = await service.from("vr_owner_links").select("token, revoked_at").eq("hotel_id", hotel.id).eq("property_id", property.id).maybeSingle();
    const portal = link && !link.revoked_at ? `${origin}/owner/${link.token}?month=${month}` : null;
    const result = await sendMail({
      to: email,
      subject: mail.subject,
      text: portal ? `${mail.text}\n\n${t.portalTitle}: ${portal}` : mail.text,
      html: portal ? mail.html.replace(/<\/div>$/, `<p><a href="${portal}">${t.portalTitle}</a></p></div>`) : mail.html,
    });
    if (result.sent) sent += 1;
    else await service.from("vr_notification_log").delete().eq("hotel_id", hotel.id).eq("kind", "owner_statement").eq("recipient", recipient).eq("ref_date", `${month}-01`);
  }
  return sent;
}
