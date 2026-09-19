"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

/**
 * Real PMS sign-in for a dedicated fictional demo hotel.
 * The visitor supplies the DEMO user's own Supabase Auth password; no shared
 * password or alternate access code is stored in the app or in public env vars.
 * Normal Supabase auth and hotel RLS remain enforced for every PMS operation.
 */
export async function enterRealDemo(formData: FormData) {
  const email = process.env.DEMO_USER_EMAIL?.trim().toLowerCase();
  const demoHotelId = process.env.DEMO_HOTEL_ID;
  if (!email || !demoHotelId) {
    redirect("/demo?error=unavailable");
  }

  const submitted = formData.get("demo_access_code");
  const password = typeof submitted === "string" ? submitted : "";
  if (!password || password.length > 256) {
    redirect("/demo?error=invalid");
  }

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error || !data.user || data.user.email?.toLowerCase() !== email) {
    redirect("/demo?error=invalid");
  }

  // Auth success alone must not ever expose the owner's/another hotel's data.
  // The normal PMS chooses a user's first hotel membership: demand EXACTLY
  // one membership and verify it matches the configured sample tenant.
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
