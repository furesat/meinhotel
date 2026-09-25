"use server";

// Public self check-in submit (no login). The token is the only credential; it
// resolves the reservation, and only that reservation's cards can be written.

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createServiceClient } from "@/lib/supabase/service";
import { hotelToday } from "@/lib/front-office/metrics";
import { CHECKIN_TOKEN } from "@/lib/vacation-rentals/self-checkin";
import { getSelfCheckinStrings, resolveCheckinLanguage } from "@/lib/vacation-rentals/self-checkin-i18n";
import { loadCheckinContext, saveCheckinCards } from "@/server/vacation-rentals/self-checkin";

export async function submitSelfCheckin(formData: FormData) {
  const token = String(formData.get("token") ?? "");
  const lang = resolveCheckinLanguage(String(formData.get("lang") ?? ""), null);
  const t = getSelfCheckinStrings(lang);
  if (!CHECKIN_TOKEN.test(token)) redirect("/");
  const back = (params: Record<string, string>) => `/checkin/${token}?${new URLSearchParams({ lang, ...params }).toString()}`;
  const service = createServiceClient();
  if (!service) redirect(back({ error: t.unavailable }));
  const ctx = await loadCheckinContext(service, token);
  if (!ctx) redirect(back({ error: t.invalid }));
  if (formData.get("consent") !== "on") redirect(back({ error: t.consentRequired }));

  const submitted = new Map<string, Record<string, string>>();
  const ids = new Set(ctx.cards.map((c) => c.id));
  for (const [key, value] of formData.entries()) {
    const m = /^card:([0-9a-f-]{36}):([a-z_]+)$/.exec(key);
    if (!m || !ids.has(m[1]) || typeof value !== "string") continue;
    submitted.set(m[1], { ...(submitted.get(m[1]) ?? {}), [m[2]]: value.slice(0, 400) });
  }
  const result = await saveCheckinCards(service, ctx, submitted, hotelToday(ctx.hotel.timezone));
  if (result.error) redirect(back({ error: t.unavailable }));
  revalidatePath("/apartments/checkin");
  const message = t.saved.replace("{done}", String(result.complete)).replace("{total}", String(result.total));
  redirect(back(result.complete < result.total ? { error: `${message} ${t.incomplete}` } : { notice: message }));
}
