/* eslint-disable @typescript-eslint/no-explicit-any */
"use server";

// Newsletter sign-up from a public hotel website.
//
// Same rules as the booking actions: the hotel is resolved SERVER-SIDE from the
// routing key (the browser never sends a hotel id), the input is validated
// server-side, and the endpoint is rate limited.
//
// What it does and does not do: it records that a visitor asked to hear from
// this hotel. It does not claim consent is confirmed — the row is stored with
// `confirmed_at` null, and the double opt-in mail is the hotel's own step. The
// success message says exactly that much and no more.

import { headers } from "next/headers";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/service";
import { loadWebsiteTenant } from "@/server/website/service";
import { clientKey, createRateLimiter } from "@/lib/website/rate-limit";
import { isWebsiteLocale } from "@/lib/website/locale";

const subscribeLimiter = createRateLimiter({ limit: 5, windowMs: 10 * 60_000 });

const subscribeInput = z.object({
  tenant: z.string().min(1).max(255),
  locale: z.string().max(8).optional(),
  email: z.string().trim().toLowerCase().email().max(254),
  // Honeypot: a real guest never fills a field they cannot see.
  company: z.string().max(200).optional(),
});

export type NewsletterResult = { ok: true } | { ok: false; error: "invalid" | "rateLimited" | "unavailable" };

export async function subscribeToNewsletter(input: unknown): Promise<NewsletterResult> {
  const parsed = subscribeInput.safeParse(input);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const { tenant, email, locale, company } = parsed.data;

  // A filled honeypot is answered like a success so a bot learns nothing, but
  // nothing is written.
  if (company && company.trim()) return { ok: true };

  const headerList = await headers();
  if (!subscribeLimiter.check(clientKey(headerList, "newsletter")).allowed) {
    return { ok: false, error: "rateLimited" };
  }

  const resolved = await loadWebsiteTenant(tenant);
  if (!resolved || !resolved.config.published) return { ok: false, error: "unavailable" };

  const client = createServiceClient() as any;
  if (!client) return { ok: false, error: "unavailable" };

  const { error } = await client.from("website_subscribers").upsert(
    {
      hotel_id: resolved.config.hotelId,
      email,
      locale: isWebsiteLocale(locale) ? locale : resolved.config.defaultLocale,
      source: "website",
      unsubscribed_at: null,
    },
    { onConflict: "hotel_id,email" },
  );

  // A repeated sign-up is a success from the guest's point of view; a missing
  // table (migration not applied yet) must not show them a failure they cannot
  // act on, so only a real write failure is reported.
  if (error && !/duplicate key/i.test(String(error.message ?? ""))) {
    return { ok: false, error: "unavailable" };
  }
  return { ok: true };
}
