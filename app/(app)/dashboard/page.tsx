import { NoHotelState } from "@/components/no-hotel-state";
import { getCurrentHotel, getCurrentMembership } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { formatHotelDate } from "@/lib/dates/format";
import { setupProgress, setupSteps } from "@/lib/onboarding/checklist";
import { SetupChecklist } from "@/components/onboarding/setup-checklist";
import { createClient } from "@/lib/supabase/server";
import { addDays } from "@/lib/calendar/date-range";
import { formatGuestName } from "@/components/front-office-utils";
import { getAppLanguage, getDictionary } from "@/lib/i18n";
import {
  calculateDashboard,
  dateNights,
  hotelToday,
  isBlockingOn,
  type FrontOfficeReservation,
  type FrontOfficeRoom,
} from "@/lib/front-office/metrics";
import {
  DashboardScreen,
  type Alert,
  type Arrival,
  type DashboardData,
  type MixRow,
} from "@/components/dashboard/dashboard-screen";

const MIX_TONES = ["green", "blue", "purple", "amber", "accent", "gray"] as const;

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "—";
  return ((parts[0][0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase();
}

/** Open setup steps for owners and managers; null once done, hidden or not allowed. */
async function loadSetupSteps(hotel: NonNullable<Awaited<ReturnType<typeof getCurrentHotel>>>, roomCount: number, today: string) {
  const membership = await getCurrentMembership();
  if (!hasPermission(membership?.role, "view_profile.hotel_manage")) return null;
  const settings = (hotel.settings ?? {}) as Record<string, unknown>;
  if (settings.setupListHidden === true) return null;
  const supabase = await createClient();
  const [rates, foodTaxes] = await Promise.all([
    supabase.from("rate_calendar" as never).select("id", { count: "exact", head: true }).eq("hotel_id", hotel.id).gte("date", today),
    supabase.from("tax_rates").select("rate_percent").eq("hotel_id", hotel.id).eq("kind", "food").eq("is_active", true),
  ]);
  // A failed read must not claim that something is missing.
  if (rates.error) return null;
  const steps = setupSteps({
    hotel,
    roomCount,
    futureRateCount: rates.count ?? 0,
    foodTaxPercents: foodTaxes.error ? null : (foodTaxes.data ?? []).map((row) => Number(row.rate_percent)),
  });
  return setupProgress(steps).complete ? null : steps;
}

export default async function DashboardPage() {
  const language = await getAppLanguage();
  const t = getDictionary(language).dashboard;
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-US" : "de-DE";
  const hotel = await getCurrentHotel();
  if (!hotel) return <NoHotelState />;
  const today = hotelToday(hotel.timezone);
  const windowStart = addDays(today, -1);
  const windowEnd = addDays(today, 8);
  const supabase = await createClient();
  const [roomsResult, reservationsResult] = await Promise.all([
    supabase
      .from("rooms")
      .select(
        "id, number, floor, housekeeping_status, room_categories(id, name, code, max_occupancy)",
        { count: "exact" },
      )
      .eq("hotel_id", hotel.id)
      .order("number"),
    supabase
      .from("reservations")
      .select(
        "id, room_id, primary_guest_id, status, check_in, check_out, adults, children, rooms(id, number), guests(id, first_name, last_name, vip)",
        { count: "exact" },
      )
      .eq("hotel_id", hotel.id)
      .lt("check_in", windowEnd)
      .or(`check_out.gt.${windowStart},status.eq.checked_in`)
      .order("check_in").order("id"),
  ]);
  const queryError = roomsResult.error ?? reservationsResult.error;
  if (queryError || roomsResult.count !== (roomsResult.data?.length ?? 0) || reservationsResult.count !== (reservationsResult.data?.length ?? 0)) {
    const message = language === "de" ? "Unvollständige Dashboard-Daten. Bitte erneut laden." : language === "tr" ? "Dashboard verileri eksik. Lütfen yeniden yükleyin." : "Incomplete dashboard data. Please reload.";
    return <p role="alert" className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-3 text-sm text-[var(--pms-red)]">{message}</p>;
  }
  const rooms = (roomsResult.data ?? []) as FrontOfficeRoom[];
  const reservations = (reservationsResult.data ?? []) as FrontOfficeReservation[];
  const metrics = calculateDashboard(rooms, reservations, today);

  const sellableRoomIds = new Set(rooms.filter((room) => room.housekeeping_status !== "out_of_order").map((room) => room.id));
  // 7-day forward occupancy trend.
  const trend = Array.from({ length: 7 }, (_, i) => {
    const date = addDays(today, i);
    const occupied = new Set(
      reservations
        .filter((r) => r.room_id && sellableRoomIds.has(r.room_id) && isBlockingOn(r, date))
        .map((r) => r.room_id),
    );
    const pct =
      metrics.sellableRooms > 0
        ? Math.round((occupied.size / metrics.sellableRooms) * 100)
        : 0;
    return { date, pct, today: i === 0 };
  });
  const occupancyAvg = Math.round(
    trend.reduce((sum, t) => sum + t.pct, 0) / (trend.length || 1),
  );

  // Housekeeping ring.
  const hkStats = [
    {
      label: t.clean,
      value: rooms.filter((r) => r.housekeeping_status === "clean").length,
      tone: "green" as const,
    },
    {
      label: t.dirty,
      value: metrics.dirtyRooms.length,
      tone: "amber" as const,
    },
    {
      label: t.inspected,
      value: metrics.inspectedRooms.length,
      tone: "blue" as const,
    },
    {
      label: t.maintenance,
      value: metrics.outOfOrderRooms.length,
      tone: "red" as const,
    },
  ];

  // Room-type mix (real distribution of inventory by category).
  const catCounts = new Map<string, number>();
  for (const room of rooms) {
    const label =
      room.room_categories?.code ?? room.room_categories?.name ?? t.other;
    catCounts.set(label, (catCounts.get(label) ?? 0) + 1);
  }
  const totalRooms = rooms.length || 1;
  const mixRows: MixRow[] = [...catCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([label, count], i) => ({
      label,
      pct: Math.round((count / totalRooms) * 100),
      tone: MIX_TONES[i % MIX_TONES.length],
    }));

  // Arrivals (today's, falling back to upcoming).
  const arrivalSource = metrics.arrivals.length
    ? metrics.arrivals
    : metrics.futureArrivals;
  const arrivals: Arrival[] = arrivalSource.slice(0, 5).map((r) => {
    const guest = formatGuestName(r.guests);
    const nights = dateNights(r.check_in, r.check_out);
    return {
      id: r.id,
      initials: initials(guest),
      guest,
      detail: `${r.rooms?.number ? `${t.room} ${r.rooms.number}` : t.roomUnassigned} · ${nights} ${t.nightUnit}`,
      tag: r.check_in === today ? t.today : formatHotelDate(r.check_in, language),
      tone: r.guests?.vip ? "purple" : "blue",
      vip: Boolean(r.guests?.vip),
      href: `/reservations?selected=${r.id}`,
    };
  });

  // Alerts from real operational state.
  const arrivalsNoRoom = metrics.arrivals.filter((r) => !r.room_id);
  const vipArrivals = metrics.arrivals.filter((r) => r.guests?.vip);
  const alerts: Alert[] = [];
  if (metrics.outOfOrderRooms.length)
    alerts.push({
      glyph: "⚒",
      title: `${metrics.outOfOrderRooms.length} ${t.outOfOrderRoomsLabel}`,
      sub: t.technicalReview,
      tone: "red",
      href: "/room-rack?status=out_of_order",
    });
  if (metrics.dirtyRooms.length)
    alerts.push({
      glyph: "✦",
      title: `${metrics.dirtyRooms.length} ${t.dirtyRoomsLabel}`,
      sub: t.cleaningPending,
      tone: "amber",
      href: "/housekeeping",
    });
  if (arrivalsNoRoom.length)
    alerts.push({
      glyph: "!",
      title: `${arrivalsNoRoom.length} ${t.unassignedArrivalsLabel}`,
      sub: t.assignRoom,
      tone: "blue",
      href: "/reception",
    });
  if (vipArrivals.length)
    alerts.push({
      glyph: "♛",
      title: `${vipArrivals.length} ${t.vipArrivalsLabel}`,
      sub: t.vipPreparation,
      tone: "purple",
      href: "/reservations?filter=arrivals",
    });
  if (!alerts.length)
    alerts.push({
      glyph: "✓",
      title: t.noPendingAlerts,
      sub: t.operationOnTrack,
      tone: "green",
      href: "/dashboard",
    });

  const arrivalsPending = metrics.arrivals.filter((r) => r.status === "confirmed").length;
  const arrivalsCheckedIn = reservations.filter(
    (r) => r.check_in === today && r.status === "checked_in",
  ).length;
  const departuresPending = metrics.departures.filter(
    (r) => r.status === "confirmed" || r.status === "checked_in",
  ).length;
  const departuresCheckedOut = reservations.filter(
    (r) => r.check_out === today && r.status === "checked_out",
  ).length;

  const data: DashboardData = {
    hotelName: hotel.name,
    occupancyAvg,
    kpis: [
      {
        label: t.occupancy,
        glyph: "▦",
        value: new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 0 }).format(metrics.occupancyPercent / 100),
        sub: `${metrics.occupiedTonight.length}/${metrics.sellableRooms} ${t.roomsUnit}`,
        tone: "blue",
        href: "/room-rack",
      },
      {
        label: t.inHouseGuests,
        glyph: "☺",
        value: String(metrics.inHouseGuestCount),
        sub: t.guestUnit,
        tone: "green",
        href: "/reservations?filter=in_house",
      },
      {
        label: t.arrivalsDepartures,
        glyph: "⇄",
        value: `${arrivalsPending}/${departuresPending}`,
        sub: `${t.pendingShort} · ${t.arrivedShort} ${arrivalsCheckedIn} / ${t.departedShort} ${departuresCheckedOut}`,
        tone: "purple",
        href: "/reservations?filter=arrivals",
      },
      {
        label: t.availableRooms,
        glyph: "◫",
        value: String(metrics.availableRooms.length),
        sub: `${rooms.length} ${t.roomsUnit}`,
        tone: "amber",
        href: "/rooms/available",
      },
    ],
    opStats: [
      {
        label: t.pendingArrival,
        value: String(arrivalsPending),
        tone: "green",
        href: "/reservations?filter=arrivals",
      },
      {
        label: t.checkedInToday,
        value: String(arrivalsCheckedIn),
        tone: "blue",
        href: "/reservations?filter=checked_in",
      },
      {
        label: t.pendingDeparture,
        value: String(departuresPending),
        tone: "amber",
        href: "/reservations?filter=departures",
      },
      {
        label: t.checkedOutToday,
        value: String(departuresCheckedOut),
        tone: "gray",
        href: "/reservations?filter=checked_out",
      },
    ],
    arrivals,
    trend,
    hk: { total: rooms.length, stats: hkStats },
    mix: { title: t.roomTypeDistribution, rows: mixRows },
    alerts,
  };

  const steps = await loadSetupSteps(hotel, rooms.length, today);

  return (
    <div className="space-y-3">
      {steps ? <SetupChecklist language={language} steps={steps} /> : null}
      <DashboardScreen
        data={data}
        language={language}
        hotelTimezone={hotel.timezone}
        ui={{
          greetingMorning: t.greetingMorning,
          greetingDay: t.greetingDay,
          greetingEvening: t.greetingEvening,
          welcome: t.welcome,
          shiftMorning: t.shiftMorning,
          shiftEvening: t.shiftEvening,
          shiftNight: t.shiftNight,
          openRoomPlan: t.openRoomPlan,
          todayOperations: t.todayOperations,
          occupancyTrend: t.occupancyTrend,
          averageShort: t.averageShort,
          realizedConfirmed: t.realizedConfirmed,
          housekeeping: t.housekeeping,
          all: t.all,
          roomsUnit: t.roomsUnit,
          current: t.current,
          noData: t.noData,
          alertsTasks: t.alertsTasks,
          upcomingArrivals: t.upcomingArrivals,
          noUpcomingArrivals: t.noFutureArrivals,
        }}
      />
    </div>
  );
}
