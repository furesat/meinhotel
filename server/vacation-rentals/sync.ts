/* eslint-disable @typescript-eslint/no-explicit-any */
import "server-only";

// iCal channel sync: pull a feed and reconcile its channel blocks (insert new
// events, release cancelled / moved ones; the past is never rewritten). Used
// by the "sync now" buttons (member client) and the scheduled job (service
// client, every hotel).

import { hotelToday } from "@/lib/front-office/metrics";
import { parseIcalBusyRanges } from "@/lib/vacation-rentals/ical";
import { planIcalSync } from "@/lib/vacation-rentals/portfolio";
import { fetchIcalFeed } from "@/server/vacation-rentals/ical-fetch";

export type SyncTotals = { ok: number; failed: number; inserted: number; released: number };

type Feed = { id: string; hotel_id: string; room_id: string; label: string; url: string };

async function markFeed(supabase: any, feedId: string, patch: Record<string, unknown>) {
  await supabase.from("vr_ical_feeds").update({ last_synced_at: new Date().toISOString(), ...patch }).eq("id", feedId);
}

/** Sync one feed row; the result is also written onto the feed. */
export async function syncFeed(supabase: any, feed: Feed, today: string, timeoutMs?: number): Promise<{ ok: boolean; inserted: number; released: number }> {
  const fetched = await fetchIcalFeed(feed.url, timeoutMs);
  if (!fetched.ok) {
    await markFeed(supabase, feed.id, { last_status: "error", last_error: fetched.error });
    return { ok: false, inserted: 0, released: 0 };
  }
  const events = parseIcalBusyRanges(fetched.text);
  const { data: existing, error: readError } = await supabase
    .from("room_blocks")
    .select("id, external_uid, start_date, end_date")
    .eq("hotel_id", feed.hotel_id)
    .eq("source_feed_id", feed.id)
    .is("released_at", null);
  if (readError) {
    await markFeed(supabase, feed.id, { last_status: "error", last_error: readError.message.slice(0, 300) });
    return { ok: false, inserted: 0, released: 0 };
  }
  const plan = planIcalSync(existing ?? [], events, today);
  if (plan.release.length) {
    await supabase.from("room_blocks").update({ released_at: new Date().toISOString() }).eq("hotel_id", feed.hotel_id).in("id", plan.release);
  }
  if (plan.insert.length) {
    const rows = plan.insert.map((e) => ({
      hotel_id: feed.hotel_id,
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
      await markFeed(supabase, feed.id, { last_status: "error", last_error: error.message.slice(0, 300) });
      return { ok: false, inserted: 0, released: plan.release.length };
    }
  }
  await markFeed(supabase, feed.id, { last_status: "ok", last_error: null, last_event_count: events.length });
  return { ok: true, inserted: plan.insert.length, released: plan.release.length };
}

/** Sync the given feeds of one hotel (the "sync now" buttons). */
export async function syncFeeds(supabase: any, hotel: { id: string; timezone: string }, feedIds: string[]): Promise<SyncTotals> {
  const today = hotelToday(hotel.timezone);
  const totals: SyncTotals = { ok: 0, failed: 0, inserted: 0, released: 0 };
  if (!feedIds.length) return totals;
  const { data } = await supabase.from("vr_ical_feeds").select("id, hotel_id, room_id, label, url").eq("hotel_id", hotel.id).in("id", feedIds);
  for (const feed of (data ?? []) as Feed[]) {
    const result = await syncFeed(supabase, feed, today);
    if (result.ok) totals.ok += 1;
    else totals.failed += 1;
    totals.inserted += result.inserted;
    totals.released += result.released;
  }
  return totals;
}
