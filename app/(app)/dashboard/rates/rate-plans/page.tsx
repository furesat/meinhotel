import { redirect } from "next/navigation";

export const metadata = { title: "Price Codes | MeinHotel" };

export default function LegacyRatePlansPage() {
  // The old editor wrote the legacy single `rate_plans.agency_id` field. The
  // commercial resolver uses canonical `rate_plan_agencies` M:N links instead.
  // Keep this route for bookmarks, but never let it create split-brain config.
  redirect("/dashboard/rates/commercial?tab=price-codes");
}
