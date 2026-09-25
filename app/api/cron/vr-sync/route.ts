/* eslint-disable @typescript-eslint/no-explicit-any */
import { NextResponse, type NextRequest } from "next/server";
import { hotelToday } from "@/lib/front-office/metrics";
import { createServiceClient } from "@/lib/supabase/service";
import { pickDueFeeds, runWithBudget, verifyCronAuthorization } from "@/lib/vacation-rentals/cron";
import { syncFeed } from "@/server/vacation-rentals/sync";
import { ensureTurnoverJobs } from "@/server/vacation-rentals/turnover";
import { mailConfigured } from "@/lib/mail/send";
import { DIGEST_HOUR, localHour } from "@/lib/vacation-rentals/cleaning-digest";
import { sendCleaningDigest, serviceEmailResolver } from "@/server/vacation-rentals/cleaning-digest";
import { runAutoCheckinLinks, runOwnerStatements } from "@/server/vacation-rentals/automation";

export const dynamic = "force-dynamic";

// Scheduled Ferienwohnungen job, every 15 minutes (netlify/functions/vr-sync.mts):
// 1) pull the stalest iCal feeds of every hotel within a time budget — the
//    rest follow in the next run;
// 2) refresh each Objekt hotel's turnover cleaning plan from the new bookings;
// 3) from 17:00 hotel time, e-mail tomorrow's cleaning list (once per day);
// 4) e-mail self check-in links N days before arrival (Objekt setting);
// 5) from the 2nd of the month, last month's owner statement (Objekt setting).
const BUDGET_MS = 7_000;
const FEED_TIMEOUT_MS = 6_000;

async function run(request: NextRequest) {
  if (!verifyCronAuthorization(request.headers.get("authorization"), { serviceRoleKey: process.env.SUPABASE_SERVICE_ROLE_KEY, cronSecret: process.env.CRON_SECRET })) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const service = createServiceClient() as any;
  if (!service) return NextResponse.json({ error: "service_role_missing" }, { status: 503 });
  const started = Date.now();

  const { data: feedRows, error: feedError } = await service
    .from("vr_ical_feeds")
    .select("id, hotel_id, room_id, label, url, last_synced_at")
    .eq("is_active", true)
    .limit(2000);
  if (feedError) return NextResponse.json({ error: "feeds_unavailable" }, { status: 503 });
  const feeds = pickDueFeeds((feedRows ?? []) as any[], new Date());
  const hotelIds = [...new Set(feeds.map((f) => f.hotel_id as string))];
  const { data: hotelRows } = hotelIds.length ? await service.from("hotels").select("id, timezone").in("id", hotelIds) : { data: [] };
  const timezone = new Map(((hotelRows ?? []) as any[]).map((h) => [h.id, h.timezone as string]));
  const totals = { due: feeds.length, synced: 0, failed: 0, inserted: 0, released: 0 };
  await runWithBudget(feeds, 6, started + BUDGET_MS, async (feed: any) => {
    const result = await syncFeed(service, feed, hotelToday(timezone.get(feed.hotel_id) ?? "Europe/Vienna"), FEED_TIMEOUT_MS);
    if (result.ok) totals.synced += 1;
    else totals.failed += 1;
    totals.inserted += result.inserted;
    totals.released += result.released;
  });

  // Turnover plans: hotels with at least one Objekt.
  const { data: propertyHotels } = await service.from("vr_properties").select("hotel_id").eq("is_active", true).limit(5000);
  const planHotels = [...new Set(((propertyHotels ?? []) as any[]).map((p) => p.hotel_id as string))];
  const { data: planTz } = planHotels.length ? await service.from("hotels").select("id, name, timezone, default_language, country, currency").in("id", planHotels) : { data: [] };
  const turnover = { hotels: 0, created: 0, removed: 0 };
  const digest = { hotels: 0, sent: 0 };
  const automation = { checkinLinks: 0, ownerStatements: 0 };
  const origin = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") || request.nextUrl.origin;
  for (const hotel of (planTz ?? []) as any[]) {
    if (Date.now() > started + BUDGET_MS + 1_500) break;
    try {
      const result = await ensureTurnoverJobs(service, hotel.id, hotelToday(hotel.timezone), null);
      if (!result.available) continue;
      turnover.hotels += 1;
      turnover.created += result.created;
      turnover.removed += result.removed;
      // 3) Evening: tomorrow's cleaning list to each cleaner, once per day.
      if (mailConfigured() && localHour(new Date(), hotel.timezone) >= DIGEST_HOUR) {
        const sent = await sendCleaningDigest(service, hotel, hotelToday(hotel.timezone), serviceEmailResolver(service), { onceViaLog: true });
        if (sent.sent) {
          digest.hotels += 1;
          digest.sent += sent.sent;
        }
      }
      // 4) Guest self check-in links before arrival; 5) monthly owner statements.
      // Everything below is idempotent: what does not fit this run's time budget
      // is picked up 15 minutes later.
      if (mailConfigured() && Date.now() - started < BUDGET_MS) {
        const today = hotelToday(hotel.timezone);
        automation.checkinLinks += await runAutoCheckinLinks(service, hotel, today, origin);
        automation.ownerStatements += await runOwnerStatements(service, hotel, today, origin);
      }
    } catch {
      // One hotel's failure must not stop the others; the next run retries.
    }
  }
  return NextResponse.json({ ok: true, feeds: totals, turnover, digest, automation, ms: Date.now() - started });
}

export const POST = run;
export const GET = run;
