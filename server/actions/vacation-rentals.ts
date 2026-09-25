/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

import { randomBytes } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { getAppLanguage } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { hotelToday } from "@/lib/front-office/metrics";
import { validateFeedUrl } from "@/lib/vacation-rentals/feed-url";
import { getVacationRentalStrings } from "@/lib/vacation-rentals/i18n";
import { syncFeeds } from "@/server/vacation-rentals/sync";
import { ensureTurnoverJobs } from "@/server/vacation-rentals/turnover";
import { loadMemberDirectory } from "@/server/members/directory";
import { getTurnoverStrings } from "@/lib/vacation-rentals/turnover-i18n";
import { hasPermission } from "@/lib/auth/permissions";
import { headers } from "next/headers";
import { mailConfigured, sendMail } from "@/lib/mail/send";
import { escapeHtml, resolveHotelRecipient } from "@/lib/mail/booking-confirmation";
import { buildCheckinLinkMail } from "@/lib/vacation-rentals/checkin-mail";
import { getCheckinAdminStrings } from "@/lib/vacation-rentals/checkin-admin-i18n";
import { resolveCheckinLanguage } from "@/lib/vacation-rentals/self-checkin-i18n";
import { createGuestCardsForReservation } from "@/server/actions/guest-cards";
import { formatMoneyCents } from "@/lib/invoices/money";
import { checkSettlement, DEPOSIT_METHODS } from "@/lib/vacation-rentals/deposit";
import { isMonth, OWNER_ENTRY_KINDS } from "@/lib/vacation-rentals/owner-statement";
import { getOwnerStatementStrings } from "@/lib/vacation-rentals/owner-statement-i18n";
import { buildOwnerStatementMail } from "@/lib/vacation-rentals/owner-statement-mail";
import { loadOwnerStatement } from "@/server/vacation-rentals/owner-statement";
import { sendCleaningDigest } from "@/server/vacation-rentals/cleaning-digest";
import { formString } from "@/server/actions/helpers";
import type { Json } from "@/types/database";

const PATH = "/apartments";
const back = (params: Record<string, string>) => `${PATH}?${new URLSearchParams(params).toString()}`;

async function context(roles: string[]) {
  const t = getVacationRentalStrings(await getAppLanguage());
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) redirect("/dashboard");
  if (!roles.includes(membership.role)) redirect(back({ error: t.forbidden }));
  return { t, hotel: membership.hotel, supabase: await createClient() };
}

function done(message: string): never {
  revalidatePath(PATH);
  revalidatePath("/reception");
  revalidatePath("/room-rack");
  redirect(back({ message }));
}

const optional = (value: string) => (value.trim() ? value.trim() : null);
function cents(value: string): number | null {
  const v = value.trim().replace(",", ".");
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : NaN;
}

/** Empty = automation off; otherwise 0–30 days before arrival. */
function autoCheckinDays(value: string): number | null {
  const v = value.trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(30, Math.max(0, Math.round(n))) : null;
}

function revealHours(value: string): number {
  const n = Number(value.trim());
  return Number.isFinite(n) && value.trim() ? Math.min(168, Math.max(0, Math.round(n))) : 24;
}

/** Module switch (hotels.settings.modules.vacationRentals). */
export async function setVacationRentalsModule(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager"]);
  const on = formString(formData, "enabled") === "1";
  const settings = hotel.settings && typeof hotel.settings === "object" && !Array.isArray(hotel.settings) ? (hotel.settings as Record<string, Json>) : {};
  const modules = settings.modules && typeof settings.modules === "object" && !Array.isArray(settings.modules) ? (settings.modules as Record<string, Json>) : {};
  const { error } = await supabase.from("hotels").update({ settings: { ...settings, modules: { ...modules, vacationRentals: on } } }).eq("id", hotel.id);
  if (error) redirect(back({ error: error.message }));
  revalidatePath("/", "layout");
  done(t.saved);
}

export async function saveVacationProperty(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager"]);
  const id = formString(formData, "id");
  const name = formString(formData, "name").trim();
  const cityTax = cents(formString(formData, "city_tax"));
  const cleaningFee = cents(formString(formData, "cleaning_fee"));
  const commissionRaw = formString(formData, "commission_percent").trim().replace(",", ".");
  const commission = commissionRaw ? Number(commissionRaw) : null;
  if (!name || Number.isNaN(cityTax) || Number.isNaN(cleaningFee) || (commission !== null && !(commission >= 0 && commission <= 100))) {
    redirect(back({ error: t.invalid }));
  }
  const row = {
    hotel_id: hotel.id,
    name: name.slice(0, 160),
    address_line: optional(formString(formData, "address_line")),
    zip: optional(formString(formData, "zip")),
    city: optional(formString(formData, "city")),
    municipality: optional(formString(formData, "municipality")),
    country: (optional(formString(formData, "country")) ?? "AT").toUpperCase().slice(0, 2),
    registration_number: optional(formString(formData, "registration_number")),
    vienna_day_cap: formData.get("vienna_day_cap") === "on",
    city_tax_cents: cityTax,
    check_in_time: optional(formString(formData, "check_in_time")),
    check_out_time: optional(formString(formData, "check_out_time")),
    arrival_instructions: optional(formString(formData, "arrival_instructions")),
    access_code: optional(formString(formData, "access_code")),
    wifi_name: optional(formString(formData, "wifi_name")),
    wifi_password: optional(formString(formData, "wifi_password")),
    owner_name: optional(formString(formData, "owner_name")),
    owner_email: optional(formString(formData, "owner_email")),
    owner_iban: optional(formString(formData, "owner_iban"))?.replace(/\s+/g, "").toUpperCase() ?? null,
    commission_percent: commission,
    cleaning_fee_cents: cleaningFee,
    notes: optional(formString(formData, "notes")),
  };
  const percentRaw = formString(formData, "city_tax_percent").trim().replace(",", ".");
  const cityTaxPercent = percentRaw ? Number(percentRaw) : null;
  if (cityTaxPercent !== null && !(cityTaxPercent >= 0 && cityTaxPercent <= 100)) redirect(back({ error: t.invalid }));
  const depositCents = cents(formString(formData, "deposit"));
  if (Number.isNaN(depositCents)) redirect(back({ error: t.invalid }));
  const cleaner = formString(formData, "cleaner_user_id");
  const members = cleaner ? await loadMemberDirectory(supabase, hotel.id) : [];
  const phase2 = {
    cleaner_user_id: cleaner && members.some((m) => m.user_id === cleaner) ? cleaner : null,
    cleaning_contact: optional(formString(formData, "cleaning_contact")),
    code_reveal_hours: revealHours(formString(formData, "code_reveal_hours")),
    city_tax_mode: formString(formData, "city_tax_mode") === "percent_of_accommodation" ? "percent_of_accommodation" : "per_person_night",
    city_tax_percent: cityTaxPercent,
    deposit_cents: depositCents || null,
    deposit_before_code: formData.get("deposit_before_code") === "on",
    cleaning_email: optional(formString(formData, "cleaning_email"))?.toLowerCase() ?? null,
    auto_checkin_days: autoCheckinDays(formString(formData, "auto_checkin_days")),
    owner_statement_auto: formData.get("owner_statement_auto") === "on",
  };
  const write = (values: Record<string, unknown>) => {
    const table = supabase.from("vr_properties" as never) as any;
    return id ? table.update(values).eq("id", id).eq("hotel_id", hotel.id) : table.insert(values);
  };
  let { error } = await write({ ...row, ...phase2 });
  // Phase-2 columns not migrated yet: save the rest.
  if (error && (error.code === "42703" || error.code === "PGRST204")) ({ error } = await write(row));
  if (error) redirect(back({ error: error.message }));
  done(t.saved);
}

export async function deleteVacationProperty(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager"]);
  const id = formString(formData, "id");
  await (supabase.from("rooms") as any).update({ vr_property_id: null }).eq("hotel_id", hotel.id).eq("vr_property_id", id);
  const { error } = await (supabase.from("vr_properties" as never) as any).delete().eq("id", id).eq("hotel_id", hotel.id);
  if (error) redirect(back({ error: error.message }));
  done(t.saved);
}

export async function assignApartment(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager"]);
  const roomId = formString(formData, "unit_room_id");
  const propertyId = formString(formData, "property_id") || null;
  const { error } = await (supabase.from("rooms") as any).update({ vr_property_id: propertyId }).eq("id", roomId).eq("hotel_id", hotel.id);
  if (error) redirect(back({ error: error.message }));
  done(t.saved);
}

export async function createIcalExport(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager"]);
  const roomId = formString(formData, "unit_room_id");
  const token = randomBytes(20).toString("hex");
  const { error } = await (supabase.from("vr_ical_exports" as never) as any)
    .upsert({ hotel_id: hotel.id, room_id: roomId, token }, { onConflict: "hotel_id,room_id", ignoreDuplicates: true });
  if (error) redirect(back({ error: error.message }));
  done(t.saved);
}

export async function addIcalFeed(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager", "front_office"]);
  const roomId = formString(formData, "unit_room_id");
  const label = (formString(formData, "label").trim() || "iCal").slice(0, 60);
  const checked = validateFeedUrl(formString(formData, "url"));
  if (!checked.ok) redirect(back({ error: t.urlInvalid }));
  const { data, error } = await (supabase.from("vr_ical_feeds" as never) as any)
    .insert({ hotel_id: hotel.id, room_id: roomId, label, url: checked.url.toString() })
    .select("id")
    .single();
  if (error || !data) redirect(back({ error: error?.message ?? t.invalid }));
  const result = await syncFeeds(supabase, hotel, [data.id]);
  done(t.synced.replace("{ok}", String(result.ok)).replace("{inserted}", String(result.inserted)).replace("{released}", String(result.released)).replace("{failed}", String(result.failed)));
}

export async function removeIcalFeed(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager", "front_office"]);
  const id = formString(formData, "feed_id");
  // Future channel blocks go with the feed (FK on delete cascade).
  const { error } = await (supabase.from("vr_ical_feeds" as never) as any).delete().eq("id", id).eq("hotel_id", hotel.id);
  if (error) redirect(back({ error: error.message }));
  done(t.saved);
}

export async function syncIcalFeeds(formData: FormData) {
  const { t, hotel, supabase } = await context(["owner", "manager", "front_office"]);
  const one = formString(formData, "feed_id");
  let ids: string[] = one ? [one] : [];
  if (!ids.length) {
    const { data } = await (supabase.from("vr_ical_feeds" as never) as any).select("id").eq("hotel_id", hotel.id).eq("is_active", true).limit(200);
    ids = ((data ?? []) as { id: string }[]).map((f) => f.id);
  }
  const result = await syncFeeds(supabase, hotel, ids);
  done(t.synced.replace("{ok}", String(result.ok)).replace("{inserted}", String(result.inserted)).replace("{released}", String(result.released)).replace("{failed}", String(result.failed)));
}

// ---------------------------------------------------------------------------
// Phase 2: turnover cleaning (jobs = housekeeping_assignments rows).

const CLEANING_PATH = "/apartments/cleaning";
const cleaningBack = (params: Record<string, string>) => `${CLEANING_PATH}?${new URLSearchParams(params).toString()}`;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

async function cleaningContext() {
  const tt = getTurnoverStrings(await getAppLanguage());
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) redirect("/dashboard");
  if (!hasPermission(membership.role, "housekeeping.assign")) redirect(cleaningBack({ error: tt.forbidden }));
  return { tt, user, hotel: membership.hotel, supabase: await createClient() };
}

function cleaningDone(message: string): never {
  for (const p of [CLEANING_PATH, "/housekeeping", "/housekeeping/my"]) revalidatePath(p);
  redirect(cleaningBack({ message }));
}

/** Create missing turnover jobs for the next 14 days and drop cancelled ones. */
export async function refreshTurnoverPlan() {
  const { tt, user, hotel, supabase } = await cleaningContext();
  let result;
  try {
    result = await ensureTurnoverJobs(supabase, hotel.id, hotelToday(hotel.timezone), user.id);
  } catch (error) {
    redirect(cleaningBack({ error: error instanceof Error ? error.message : tt.invalid }));
  }
  if (!result.available) redirect(cleaningBack({ error: tt.unavailable }));
  cleaningDone(tt.refreshed.replace("{created}", String(result.created)).replace("{removed}", String(result.removed)));
}

/** Assign (or re-assign) one apartment's cleaning job on a day; creates the job if missing. */
export async function assignTurnover(formData: FormData) {
  const { tt, user, hotel, supabase } = await cleaningContext();
  const roomId = formString(formData, "unit_room_id");
  const workDate = formString(formData, "work_date");
  const assignee = formString(formData, "assignee");
  if (!UUID.test(roomId) || !DATE.test(workDate) || (assignee && !UUID.test(assignee))) redirect(cleaningBack({ error: tt.invalid }));
  if (assignee) {
    const members = await loadMemberDirectory(supabase, hotel.id);
    if (!members.some((m) => m.user_id === assignee)) redirect(cleaningBack({ error: tt.invalid }));
  }
  const db = supabase as any;
  const { data: existing } = await db
    .from("housekeeping_assignments")
    .select("id")
    .eq("hotel_id", hotel.id)
    .eq("work_date", workDate)
    .eq("room_id", roomId)
    .maybeSingle();
  const { error } = existing
    ? await db.from("housekeeping_assignments").update({ assignee_user_id: assignee || null }).eq("hotel_id", hotel.id).eq("id", existing.id)
    : await db.from("housekeeping_assignments").insert({
        hotel_id: hotel.id,
        work_date: workDate,
        room_id: roomId,
        assignee_user_id: assignee || null,
        task_type: "departure",
        source: "vr_turnover",
        created_by: user.id,
      });
  if (error) redirect(cleaningBack({ error: error.message }));
  cleaningDone(tt.assigned);
}

// ---------------------------------------------------------------------------
// Phase 3: self check-in links.

const CHECKIN_PATH = "/apartments/checkin";
const checkinBack = (params: Record<string, string>) => `${CHECKIN_PATH}?${new URLSearchParams(params).toString()}`;

async function checkinContext() {
  const tc = getCheckinAdminStrings(await getAppLanguage());
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) redirect("/dashboard");
  if (!["owner", "manager", "front_office"].includes(membership.role)) redirect(checkinBack({ error: tc.forbidden }));
  return { tc, user, hotel: membership.hotel, supabase: await createClient() };
}

async function ensureCheckinLink(supabase: any, hotelId: string, reservationId: string, userId: string): Promise<{ token?: string; error?: string }> {
  const { data: reservation } = await supabase.from("reservations").select("id").eq("hotel_id", hotelId).eq("id", reservationId).maybeSingle();
  if (!reservation) return { error: "not_found" };
  // Every occupant needs a registration card for the guest to fill in.
  await createGuestCardsForReservation(reservationId, CHECKIN_PATH);
  const links = supabase.from("vr_checkin_links" as never) as any;
  const { data: existing, error: readError } = await links.select("token").eq("hotel_id", hotelId).eq("reservation_id", reservationId).maybeSingle();
  if (readError) return { error: readError.message };
  if (existing?.token) return { token: existing.token };
  const token = randomBytes(20).toString("hex");
  const { error } = await links.insert({ hotel_id: hotelId, reservation_id: reservationId, token, created_by: userId });
  if (error) return { error: error.message };
  return { token };
}

export async function createCheckinLink(formData: FormData) {
  const { tc, user, hotel, supabase } = await checkinContext();
  const reservationId = formString(formData, "reservation_id");
  if (!UUID.test(reservationId)) redirect(checkinBack({ error: tc.invalid }));
  const result = await ensureCheckinLink(supabase, hotel.id, reservationId, user.id);
  if (result.error) redirect(checkinBack({ error: result.error === "not_found" ? tc.invalid : tc.unavailable }));
  revalidatePath(CHECKIN_PATH);
  redirect(checkinBack({ message: tc.created }));
}

export async function sendCheckinLink(formData: FormData) {
  const { tc, user, hotel, supabase } = await checkinContext();
  const reservationId = formString(formData, "reservation_id");
  if (!UUID.test(reservationId)) redirect(checkinBack({ error: tc.invalid }));
  if (!mailConfigured()) redirect(checkinBack({ error: tc.mailOff }));
  const { data: reservation } = await (supabase as any)
    .from("reservations")
    .select("id, check_in, guests(first_name, last_name, email)")
    .eq("hotel_id", hotel.id)
    .eq("id", reservationId)
    .maybeSingle();
  const email = reservation?.guests?.email as string | undefined;
  if (!reservation || !email) redirect(checkinBack({ error: tc.noEmail }));
  const link = await ensureCheckinLink(supabase, hotel.id, reservationId, user.id);
  if (!link.token) redirect(checkinBack({ error: tc.unavailable }));
  const language = resolveCheckinLanguage(null, (hotel as { default_language?: string }).default_language);
  const url = `${await appOrigin()}/checkin/${link.token}`;
  const mail = buildCheckinLinkMail({
    language,
    hotelName: hotel.name,
    guestName: [reservation.guests?.first_name, reservation.guests?.last_name].filter(Boolean).join(" "),
    arrival: new Intl.DateTimeFormat(language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(new Date(`${reservation.check_in}T00:00:00Z`)),
    url,
  });
  const sent = await sendMail({ to: email, ...mail, replyTo: resolveHotelRecipient(hotel.settings, (hotel as { contact_email?: string | null }).contact_email) });
  if (!sent.sent) redirect(checkinBack({ error: sent.error ?? tc.mailOff }));
  await (supabase.from("vr_checkin_links" as never) as any).update({ sent_at: new Date().toISOString() }).eq("hotel_id", hotel.id).eq("reservation_id", reservationId);
  revalidatePath(CHECKIN_PATH);
  redirect(checkinBack({ message: tc.sent.replace("{email}", email) }));
}

async function appOrigin(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (configured) return configured;
  const h = await headers();
  return `${h.get("x-forwarded-proto") ?? "https"}://${h.get("x-forwarded-host") ?? h.get("host") ?? "app.fures.tech"}`;
}

// ---------------------------------------------------------------------------
// Phase 4: owner statements (Eigentümerabrechnung).

const OWNERS_PATH = "/apartments/owners";
const ownersBack = (params: Record<string, string>) => `${OWNERS_PATH}?${new URLSearchParams(params).toString()}`;

async function ownersContext() {
  const to = getOwnerStatementStrings(await getAppLanguage());
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) redirect("/dashboard");
  if (!["owner", "manager"].includes(membership.role)) redirect(ownersBack({ error: to.forbidden }));
  return { to, user, hotel: membership.hotel, supabase: await createClient() };
}

export async function addOwnerEntry(formData: FormData) {
  const { to, user, hotel, supabase } = await ownersContext();
  const propertyId = formString(formData, "property_id");
  const month = formString(formData, "month");
  const kind = formString(formData, "kind");
  const description = formString(formData, "description").trim().slice(0, 200);
  const amount = cents(formString(formData, "amount"));
  const taxRaw = formString(formData, "tax_rate_percent").trim().replace(",", ".");
  const tax = taxRaw ? Number(taxRaw) : 0;
  const ctx = { property: propertyId, month };
  if (!UUID.test(propertyId) || !isMonth(month) || !(OWNER_ENTRY_KINDS as readonly string[]).includes(kind) || !description || !amount || Number.isNaN(amount) || !(tax >= 0 && tax <= 100)) {
    redirect(ownersBack({ ...ctx, error: to.invalid }));
  }
  const { error } = await (supabase.from("vr_owner_entries" as never) as any).insert({
    hotel_id: hotel.id,
    property_id: propertyId,
    month,
    kind,
    description,
    amount_cents: amount,
    tax_rate_percent: kind === "revenue" ? tax : 0,
    created_by: user.id,
  });
  if (error) redirect(ownersBack({ ...ctx, error: error.message }));
  revalidatePath(OWNERS_PATH);
  redirect(ownersBack({ ...ctx, message: to.saved }));
}

export async function deleteOwnerEntry(formData: FormData) {
  const { to, hotel, supabase } = await ownersContext();
  const id = formString(formData, "id");
  const ctx = { property: formString(formData, "property_id"), month: formString(formData, "month") };
  if (!UUID.test(id)) redirect(ownersBack({ ...ctx, error: to.invalid }));
  const { error } = await (supabase.from("vr_owner_entries" as never) as any).delete().eq("hotel_id", hotel.id).eq("id", id);
  if (error) redirect(ownersBack({ ...ctx, error: error.message }));
  revalidatePath(OWNERS_PATH);
  redirect(ownersBack({ ...ctx, message: to.saved }));
}

export async function sendOwnerStatement(formData: FormData) {
  const { to, hotel, supabase } = await ownersContext();
  const propertyId = formString(formData, "property_id");
  const month = formString(formData, "month");
  const ctx = { property: propertyId, month };
  if (!UUID.test(propertyId) || !isMonth(month)) redirect(ownersBack({ ...ctx, error: to.invalid }));
  if (!mailConfigured()) redirect(ownersBack({ ...ctx, error: to.mailOff }));
  const { data: property } = await (supabase.from("vr_properties" as never) as any).select("*").eq("hotel_id", hotel.id).eq("id", propertyId).maybeSingle();
  if (!property) redirect(ownersBack({ ...ctx, error: to.invalid }));
  if (!property.owner_email) redirect(ownersBack({ ...ctx, error: to.noOwnerEmail }));
  const language = await getAppLanguage();
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const { statement } = await loadOwnerStatement(supabase, hotel.id, property, month);
  const mail = buildOwnerStatementMail({
    statement,
    t: to,
    money: (c) => formatMoneyCents(c, hotel.currency ?? "EUR", locale),
    propertyName: property.name,
    monthLabel: new Intl.DateTimeFormat(locale, { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T00:00:00Z`)),
    senderName: hotel.name,
  });
  const sent = await sendMail({ to: property.owner_email, ...mail, replyTo: resolveHotelRecipient(hotel.settings, (hotel as { contact_email?: string | null }).contact_email) });
  if (!sent.sent) redirect(ownersBack({ ...ctx, error: sent.error ?? to.mailOff }));
  redirect(ownersBack({ ...ctx, message: to.emailed.replace("{email}", property.owner_email) }));
}

// ---------------------------------------------------------------------------
// Phase 7: Kaution (security deposit).

export async function receiveDeposit(formData: FormData) {
  const { tc, user, hotel, supabase } = await checkinContext();
  const reservationId = formString(formData, "reservation_id");
  const amount = cents(formString(formData, "amount"));
  const method = formString(formData, "method");
  if (!UUID.test(reservationId) || !amount || Number.isNaN(amount) || !(DEPOSIT_METHODS as readonly string[]).includes(method)) {
    redirect(checkinBack({ error: tc.depositInvalid }));
  }
  const { data: reservation } = await (supabase as any).from("reservations").select("id").eq("hotel_id", hotel.id).eq("id", reservationId).maybeSingle();
  if (!reservation) redirect(checkinBack({ error: tc.invalid }));
  const { error } = await (supabase.from("vr_deposits" as never) as any).insert({
    hotel_id: hotel.id,
    reservation_id: reservationId,
    received_cents: amount,
    method,
    created_by: user.id,
  });
  // 23505: already recorded (double click) — nothing to do.
  if (error && error.code !== "23505") redirect(checkinBack({ error: tc.unavailable }));
  revalidatePath(CHECKIN_PATH);
  redirect(checkinBack({ message: tc.depositSaved }));
}

export async function settleDeposit(formData: FormData) {
  const { tc, hotel, supabase } = await checkinContext();
  const id = formString(formData, "deposit_id");
  const refund = cents(formString(formData, "refund")) ?? 0;
  const withheld = cents(formString(formData, "withheld")) ?? 0;
  const reason = formString(formData, "reason").trim().slice(0, 300);
  if (!UUID.test(id) || Number.isNaN(refund) || Number.isNaN(withheld)) redirect(checkinBack({ error: tc.depositInvalid }));
  const table = () => supabase.from("vr_deposits" as never) as any;
  const { data: deposit } = await table().select("id, received_cents, settled_at").eq("hotel_id", hotel.id).eq("id", id).maybeSingle();
  if (!deposit || deposit.settled_at) redirect(checkinBack({ error: tc.invalid }));
  const check = checkSettlement({ receivedCents: deposit.received_cents, refundCents: refund, withheldCents: withheld, reason });
  if (!check.ok) redirect(checkinBack({ error: tc.depositInvalid }));
  const { error } = await table()
    .update({ refunded_cents: refund, withheld_cents: withheld, withheld_reason: withheld ? reason : null, settled_at: new Date().toISOString() })
    .eq("hotel_id", hotel.id)
    .eq("id", id)
    .is("settled_at", null);
  if (error) redirect(checkinBack({ error: error.message }));
  revalidatePath(CHECKIN_PATH);
  redirect(checkinBack({ message: tc.depositSaved }));
}

// ---------------------------------------------------------------------------
// Phase 8: cleaning e-mails.

export async function sendCleaningDigestNow() {
  const { tt, hotel, supabase } = await cleaningContext();
  if (!mailConfigured()) redirect(cleaningBack({ error: tt.mailOff }));
  const members = await loadMemberDirectory(supabase, hotel.id);
  const byId = new Map(members.map((m) => [m.user_id, m.email]));
  const result = await sendCleaningDigest(
    supabase,
    hotel,
    hotelToday(hotel.timezone),
    async (ids) => new Map(ids.filter((id) => byId.get(id)).map((id) => [id, byId.get(id) as string])),
    { onceViaLog: false },
  );
  if (result.error === "unavailable") redirect(cleaningBack({ error: tt.unavailable }));
  if (!result.recipients) redirect(cleaningBack({ error: tt.digestNone }));
  redirect(cleaningBack({ message: tt.digestSent.replace("{n}", String(result.sent)) }));
}

// ---------------------------------------------------------------------------
// Phase 9: owner portal links.

/** Create the Objekt's portal link, or rotate it (the old link stops working). */
export async function rotateOwnerLink(formData: FormData) {
  const { to, user, hotel, supabase } = await ownersContext();
  const propertyId = formString(formData, "property_id");
  const ctx = { property: propertyId, month: formString(formData, "month") };
  if (!UUID.test(propertyId)) redirect(ownersBack({ ...ctx, error: to.invalid }));
  const token = randomBytes(20).toString("hex");
  const { error } = await (supabase.from("vr_owner_links" as never) as any).upsert(
    { hotel_id: hotel.id, property_id: propertyId, token, created_by: user.id, created_at: new Date().toISOString(), revoked_at: null, last_viewed_at: null },
    { onConflict: "hotel_id,property_id" },
  );
  if (error) redirect(ownersBack({ ...ctx, error: error.message }));
  revalidatePath(OWNERS_PATH);
  redirect(ownersBack({ ...ctx, message: to.portalSaved }));
}

export async function revokeOwnerLink(formData: FormData) {
  const { to, hotel, supabase } = await ownersContext();
  const propertyId = formString(formData, "property_id");
  const ctx = { property: propertyId, month: formString(formData, "month") };
  const { error } = await (supabase.from("vr_owner_links" as never) as any)
    .update({ revoked_at: new Date().toISOString() })
    .eq("hotel_id", hotel.id)
    .eq("property_id", propertyId);
  if (error) redirect(ownersBack({ ...ctx, error: error.message }));
  revalidatePath(OWNERS_PATH);
  redirect(ownersBack({ ...ctx, message: to.portalSaved }));
}

export async function sendOwnerLink(formData: FormData) {
  const { to, hotel, supabase } = await ownersContext();
  const propertyId = formString(formData, "property_id");
  const ctx = { property: propertyId, month: formString(formData, "month") };
  if (!mailConfigured()) redirect(ownersBack({ ...ctx, error: to.mailOff }));
  const { data: property } = await (supabase.from("vr_properties" as never) as any).select("name, owner_email").eq("hotel_id", hotel.id).eq("id", propertyId).maybeSingle();
  if (!property?.owner_email) redirect(ownersBack({ ...ctx, error: to.noOwnerEmail }));
  const { data: link } = await (supabase.from("vr_owner_links" as never) as any).select("token, revoked_at").eq("hotel_id", hotel.id).eq("property_id", propertyId).maybeSingle();
  if (!link || link.revoked_at) redirect(ownersBack({ ...ctx, error: to.invalidLink }));
  const url = `${await appOrigin()}/owner/${link.token}`;
  const subject = to.portalMailSubject.replace("{property}", property.name);
  const body = to.portalMailBody.replace("{property}", property.name);
  const sent = await sendMail({
    to: property.owner_email,
    subject,
    text: `${body}\n\n${url}\n\n${hotel.name}`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:560px;margin:auto;color:#0f172a"><p>${escapeHtml(body)}</p><p><a href="${escapeHtml(url)}" style="display:inline-block;background:#1d4ed8;color:#fff;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:600">${escapeHtml(to.portalTitle)}</a></p><p style="font-size:12px;color:#64748b">${escapeHtml(hotel.name)}</p></div>`,
    replyTo: resolveHotelRecipient(hotel.settings, (hotel as { contact_email?: string | null }).contact_email),
  });
  if (!sent.sent) redirect(ownersBack({ ...ctx, error: sent.error ?? to.mailOff }));
  redirect(ownersBack({ ...ctx, message: to.portalSent.replace("{email}", property.owner_email) }));
}
