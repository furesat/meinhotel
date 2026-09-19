"use server";

import { timingSafeEqual } from "node:crypto";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * A real Supabase session for a dedicated DEMO hotel, not a bypass of PMS auth.
 * Configure all values in the hosting provider's private server environment.
 * The demo user must belong to exactly one hotel: the isolated demo tenant.
 */
export async function enterRealDemo(formData: FormData) {
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const password = process.env.DEMO_USER_PASSWORD;
  const demoHotelId = process.env.DEMO_HOTEL_ID;
  const accessCode = process.env.DEMO_ACCESS_CODE;

  if (!email || !password || !demoHotelId || !accessCode) {
    redirect("/demo?error=unavailable");
  }

  const submitted = formData.get("demo_access_code");
  const attempt = typeof submitted === "string" ? submitted : "";
  const supplied = Buffer.from(attempt, "utf8");
  const expected = Buffer.from(accessCode, "utf8");
  if (
    supplied.length === 0 ||
    supplied.length !== expected.length ||
    !timingSafeEqual(supplied, expected)
  ) {
    redirect("/demo?error=invalid");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user || data.user.email?.toLowerCase() !== email) {
    await supabase.auth.signOut();
    redirect("/demo?error=unavailable");
  }

  // A shared account must NEVER open the owner's or another customer's hotel.
  // getCurrentMembership selects the oldest membership; enforce a single demo
  // membership for this login to keep the normal PMS tenant routing identical.
  const { data: memberships, error: membershipError } = await supabase
    .from("hotel_members")
    .select("hotel_id")
    .eq("user_id", data.user.id)
    .limit(2);
  if (
    membershipError ||
    !memberships ||
    memberships.length !== 1 ||
    memberships[0].hotel_id !== demoHotelId
  ) {
    await supabase.auth.signOut();
    redirect("/demo?error=unavailable");
  }

  redirect("/dashboard");
}
