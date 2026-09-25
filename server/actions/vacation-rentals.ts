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
import { parseIcalBusyRanges } from "@/lib/vacation-rentals/ical";
import { planIcalSync } from "@/lib/vacation-rentals/portfolio";
import { getVacationRentalStrings } from "@/lib/vacation-rentals/i18n";
import { fetchIcalFeed } from "@/server/vacation-rentals/ical-fetch";
import { ensureTurnoverJobs } from "@/server/vacation-rentals/turnover";
import { loadMemberDirectory } from "@/server/members/directory";
import { getTurnoverStrings } from "@/lib/vacation-rentals/turnover-i18n";
import { hasPermission } from "@/lib/auth/permissions";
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
  const cleaner = formString(formData, "cleaner_user_id");
  const members = cleaner ? await loadMemberDirectory(supabase, hotel.id) : [];
  const phase2 = {
    cleaner_user_id: cleaner && members.some((m) => m.user_id === cleaner) ? cleaner : null,
    cleaning_contact: optional(formString(formData, "cleaning_contact")),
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

/** Pull each feed and reconcile its channel blocks (insert new, release cancelled / moved). */
async function syncFeeds(supabase: any, hotel: { id: string; timezone: string }, feedIds: string[]) {
  const today = hotelToday(hotel.timezone);
  const totals = { ok: 0, failed: 0, inserted: 0, released: 0 };
  for (const feedId of feedIds) {
    const { data: feed } = await supabase.from("vr_ical_feeds").select("id, room_id, label, url").eq("id", feedId).eq("hotel_id", hotel.id).maybeSingle();
    if (!feed) continue;
    const fetched = await fetchIcalFeed(feed.url);
    if (!fetched.ok) {
      totals.failed += 1;
      await supabase.from("vr_ical_feeds").update({ last_synced_at: new Date().toISOString(), last_status: "error", last_error: fetched.error }).eq("id", feed.id);
      continue;
    }
    const events = parseIcalBusyRanges(fetched.text);
    const { data: existing } = await supabase
      .from("room_blocks")
      .select("id, external_uid, start_date, end_date")
      .eq("hotel_id", hotel.id)
      .eq("source_feed_id", feed.id)
      .is("released_at", null);
    const plan = planIcalSync(existing ?? [], events, today);
    if (plan.release.length) {
      await supabase.from("room_blocks").update({ released_at: new Date().toISOString() }).eq("hotel_id", hotel.id).in("id", plan.release);
    }
    if (plan.insert.length) {
      const rows = plan.insert.map((e) => ({
        hotel_id: hotel.id,
        room_id: feed.room_id,
        start_date: e.start,
        end_date: e.end,
        kind: "channel",
        reason: `${feed.label}: ${e.summary || "Reservierung"}`.slice(0, 240),
        source_feed_id: feed.id,
        external_uid: e.uid,
      }));
      const { error } = await supabase.from("room_blocks").insert(rows);
      if (error) {
        totals.failed += 1;
        await supabase.from("vr_ical_feeds").update({ last_synced_at: new Date().toISOString(), last_status: "error", last_error: error.message.slice(0, 300) }).eq("id", feed.id);
        continue;
      }
    }
    totals.ok += 1;
    totals.inserted += plan.insert.length;
    totals.released += plan.release.length;
    await supabase
      .from("vr_ical_feeds")
      .update({ last_synced_at: new Date().toISOString(), last_status: "ok", last_error: null, last_event_count: events.length })
      .eq("id", feed.id);
  }
  return totals;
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
  const roomId = formString(formData, "room_id");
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
