// Scheduled Ferienwohnungen job (iCal sync + turnover plan): authorization and
// which feeds are due. The scheduler (netlify/functions/vr-sync.mts) derives
// its bearer token from SUPABASE_SERVICE_ROLE_KEY, which both it and the app
// already have — no extra secret to configure. CRON_SECRET, when set, is
// accepted too (e.g. for an external cron service).

import { createHmac, timingSafeEqual } from "node:crypto";

export const CRON_TOKEN_CONTEXT = "meinhotel:vr-cron:v1";

export function cronToken(serviceRoleKey: string): string {
  return createHmac("sha256", serviceRoleKey).update(CRON_TOKEN_CONTEXT).digest("hex");
}

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function verifyCronAuthorization(header: string | null | undefined, env: { serviceRoleKey?: string; cronSecret?: string }): boolean {
  const match = /^Bearer\s+(\S+)$/i.exec(header ?? "");
  if (!match) return false;
  const presented = match[1];
  if (env.cronSecret && env.cronSecret.length >= 16 && same(presented, env.cronSecret)) return true;
  if (env.serviceRoleKey && same(presented, cronToken(env.serviceRoleKey))) return true;
  return false;
}

export type DueFeed = { id: string; last_synced_at: string | null };

/**
 * Feeds to pull in this run: never synced first, then the stalest; a feed
 * synced less than `minAgeMinutes` ago waits. Capped at `limit`.
 */
export function pickDueFeeds<T extends DueFeed>(feeds: readonly T[], now: Date, minAgeMinutes = 10, limit = 60): T[] {
  const cutoff = now.getTime() - minAgeMinutes * 60_000;
  return feeds
    .filter((f) => !f.last_synced_at || Date.parse(f.last_synced_at) <= cutoff)
    .sort((a, b) => (a.last_synced_at ? Date.parse(a.last_synced_at) : 0) - (b.last_synced_at ? Date.parse(b.last_synced_at) : 0) || a.id.localeCompare(b.id))
    .slice(0, limit);
}

/**
 * Run `worker` over `items` with at most `concurrency` in flight, starting no
 * new item once `deadline` (ms timestamp) has passed. Returns how many ran.
 */
export async function runWithBudget<T>(items: readonly T[], concurrency: number, deadline: number, worker: (item: T) => Promise<void>): Promise<number> {
  let next = 0;
  let started = 0;
  const lane = async () => {
    while (next < items.length && Date.now() < deadline) {
      const item = items[next];
      next += 1;
      started += 1;
      await worker(item);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, items.length)) }, lane));
  return started;
}
