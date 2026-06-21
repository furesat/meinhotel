import { AppShell } from "@/components/app-shell";
import { WindowProvider } from "@/components/windows/window-context";
import { WindowHost } from "@/components/windows/window-host";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { getAppLanguage, getDictionary } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { calculateDashboard, hotelToday, type FrontOfficeReservation, type FrontOfficeRoom } from "@/lib/front-office/metrics";

export default async function ProtectedLayout({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const currentHotel = await getCurrentHotel(user.id);
  const language = await getAppLanguage();
  const dictionary = getDictionary(language);
  let shellKpis;
  if (currentHotel) {
    const today = hotelToday(currentHotel.timezone);
    const supabase = await createClient();
    const queryStart = process.env.NODE_ENV === "development" ? performance.now() : 0;
    const [roomsResult, reservationsResult] = await Promise.all([
      supabase.from("rooms").select("id, number, floor, housekeeping_status, room_categories(id, name, code, max_occupancy)").eq("hotel_id", currentHotel.id),
      supabase.from("reservations").select("id, room_id, primary_guest_id, status, check_in, check_out, adults, children, rooms(id, number, housekeeping_status), guests(id, first_name, last_name, email, phone, vip, blacklist, internal_warning)").eq("hotel_id", currentHotel.id).gte("check_out", today).limit(500),
    ]);
    if (process.env.NODE_ENV === "development") console.info("pms:shell-kpi-supabase-query", Math.round(performance.now() - queryStart));
    const metrics = calculateDashboard((roomsResult.data ?? []) as FrontOfficeRoom[], (reservationsResult.data ?? []) as FrontOfficeReservation[], today);
    shellKpis = { arrivals: metrics.arrivals.length, departures: metrics.departures.length, inHouse: metrics.inHouse.length, freeRooms: metrics.availableRooms.length, dirtyRooms: metrics.dirtyRooms.length, outOfOrder: metrics.outOfOrderRooms.length };
  }

  return (
    <WindowProvider>
      <AppShell userEmail={user.email ?? ""} hotelName={currentHotel?.name ?? null} language={language} nav={dictionary.nav} shell={dictionary.shell} kpis={shellKpis}>
        {children}
      </AppShell>
      <WindowHost language={language} />
    </WindowProvider>
  );
}
