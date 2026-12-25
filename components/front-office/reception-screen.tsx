"use client";

import { formatHotelDate, formatHotelDateRange } from "@/lib/dates/format";
import { HotelDate } from "@/components/i18n/hotel-date";
import { translateActionMessage } from "@/lib/messages/action-messages";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useActionState, useEffect, useMemo, useRef, useState } from "react";
import { addDays, getDateRange } from "@/lib/calendar/date-range";
import { formatMoneyCents } from "@/lib/invoices/money";
import { cn } from "@/lib/utils";
import {
  type FrontOfficeGuest,
  type FrontOfficeReservation,
  type FrontOfficeRoom,
} from "@/lib/front-office/metrics";
import {
  createReceptionReservation,
  updateReceptionReservationPlacement,
} from "@/server/actions/reception";
import { updateRoomHousekeepingStatusAction } from "@/server/actions/rooms";
import { useRealtimeSync } from "@/lib/supabase/use-realtime-sync";
import type { HousekeepingStatus, ReservationStatus } from "@/types/domain";
import { EMPTY_GUEST_REQUIREMENTS, type GuestRequirements } from "@/lib/front-office/guest-requirements";
import { PrimaryGuestPicker } from "@/components/front-office/primary-guest-picker";
import type { GuestPickerHandle } from "@/components/front-office/guest-picker";
import {
  ReservationCommandList,
  useReservationCommandRuntime,
} from "@/components/front-office/reservation-command-menu";
import { useCurrentRole } from "@/components/auth/current-role";
import { toReservationCommandSnapshot } from "@/lib/front-office/reservation-commands";
import type { SelectedGuest } from "@/lib/front-office/guest-selection";
import {
  findRoomConflicts,
  mergeReservations,
  nightsBetween,
  reconciledLocalIds,
  validateReservationDraft,
  type DraftError,
} from "@/lib/front-office/reservation-draft";
import {
  buildAvailableRoomOptions,
  selectableRoomOptions,
  type AvailableRoomOption,
  type RoomAvailabilityState,
  type StayBlock,
} from "@/lib/front-office/room-availability";
import { loadAvailableRooms } from "@/server/actions/room-availability";
import { ReservationOccupants } from "@/components/front-office/reservation-occupants";
import { PricingPreview } from "@/components/front-office/pricing-preview";
import { previewReservationPricing } from "@/server/actions/reservation-pricing-preview";
import type { OccupantPayloadEntry } from "@/lib/front-office/occupant-payload";
import { buildQuickCreatePreviewIntent } from "@/lib/reservation-pricing/quick-create-intent";
import { defaultGuestPickerAdapters } from "@/components/front-office/guest-picker-adapters";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { receptionStrings } from "@/lib/front-office/reception-i18n";
import { blocksByRoomInView, type RoomBlock } from "@/lib/housekeeping/room-blocks";
import { roomBlockStrings } from "@/lib/housekeeping/room-blocks-i18n";

// Stable default so memoised block lookups do not recompute on every render.
const NO_ROOM_BLOCKS: RoomBlock[] = [];

type ReceptionScreenProps = {
  today: string;
  hotelId: string;
  rooms: FrontOfficeRoom[];
  guests: FrontOfficeGuest[];
  reservations: FrontOfficeReservation[];
  currency: string;
  folioBalances: Record<string, { paid: number; charges: number; refunds: number; balance: number }>;
  guestReq?: GuestRequirements;
  defaultAdults?: number;
  /** Active out-of-order / out-of-service periods (room_blocks). */
  roomBlocks?: RoomBlock[];
};

type ViewMode = "timeline" | "grid" | "list";
type FilterKey =
  | "all"
  | "today"
  | "tomorrow"
  | "week"
  | "in_house"
  | "arrivals"
  | "departures"
  | "vip"
  | "free"
  | "dirty"
  | "out_of_order"
  | "cancelled"
  | "no_show"
  | "checked_out";
type ColorMode = "status" | "housekeeping" | "guest";

type ContextState = {
  x: number;
  y: number;
  reservationId?: string;
  roomId?: string;
  date?: string;
} | null;
type NewReservationDraft = {
  roomId?: string;
  checkIn: string;
  checkOut: string;
} | null;
type DragDraft = {
  roomId: string;
  startIndex: number;
  endIndex: number;
  checkIn: string;
  checkOut: string;
};
type TimelineGeometry = {
  cellWidth: number;
  rowHeight: number;
  roomColWidth: number;
};
type TimelineDragState =
  | {
      type: "drag-to-create";
      initialDate: string;
      currentDate: string;
      currentRoomId: string;
      startClientX: number;
      startClientY: number;
      originalReservation?: never;
      geometry: TimelineGeometry;
    }
  | {
      type: "move" | "resize-start" | "resize-end";
      initialDate: string;
      currentDate: string;
      currentRoomId: string;
      startClientX: number;
      startClientY: number;
      originalReservation: FrontOfficeReservation;
      geometry: TimelineGeometry;
    };

const DAYS_IN_VIEW = 14;
const blockingStatuses: ReservationStatus[] = ["confirmed", "checked_in"];
const activeStatuses: ReservationStatus[] = [
  "inquiry",
  "confirmed",
  "checked_in",
];
const statusTone: Record<ReservationStatus, string> = {
  inquiry: "gray",
  confirmed: "green",
  checked_in: "blue",
  checked_out: "gray",
  cancelled: "gray",
  no_show: "red",
};
const hkTone: Record<HousekeepingStatus, string> = {
  clean: "green",
  dirty: "amber",
  inspected: "blue",
  out_of_order: "red",
};

export function ReceptionScreen({
  today,
  hotelId,
  rooms,
  guests,
  reservations: serverReservations,
  currency,
  folioBalances,
  guestReq = EMPTY_GUEST_REQUIREMENTS,
  defaultAdults = 1,
  roomBlocks = NO_ROOM_BLOCKS,
}: ReceptionScreenProps) {
  const router = useRouter();
  const language = useAppLanguage();
  const ui = receptionStrings[language];
  // Optimistic overlay: reservations confirmed by the server but not yet in the
  // refetched server props. mergeReservations dedupes by id (server row wins),
  // so a refetch can never show the same reservation twice.
  const [localCreated, setLocalCreated] = useState<FrontOfficeReservation[]>([]);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [syncStale, setSyncStale] = useState(false);
  const reservations = useMemo(
    () => mergeReservations(serverReservations, localCreated),
    [serverReservations, localCreated],
  );
  useEffect(() => {
    const reconciled = reconciledLocalIds(serverReservations, localCreated);
    if (reconciled.length) {
      setLocalCreated((previous) =>
        previous.filter((reservation) => !reconciled.includes(reservation.id)),
      );
      setSyncStale(false);
    }
  }, [serverReservations, localCreated]);
  // The reservation IS committed — if the authoritative refetch lags, show a
  // recoverable sync hint instead of pretending the save failed.
  useEffect(() => {
    if (!localCreated.length) {
      setSyncStale(false);
      return;
    }
    const timer = window.setTimeout(() => setSyncStale(true), 8000);
    return () => window.clearTimeout(timer);
  }, [localCreated]);
  useEffect(() => {
    if (!highlightId) return;
    const timer = window.setTimeout(() => setHighlightId(null), 6000);
    return () => window.clearTimeout(timer);
  }, [highlightId]);
  useEffect(() => {
    if (!successToast) return;
    const timer = window.setTimeout(() => setSuccessToast(null), 4500);
    return () => window.clearTimeout(timer);
  }, [successToast]);
  const [view, setView] = useState<ViewMode>("timeline");
  const [filter, setFilter] = useState<FilterKey>("all");
  const colorMode: ColorMode = "status";
  const [operationsOpen, setOperationsOpen] = useState(true);
  const [search, setSearch] = useState("");
  const searchQuery = search.trim();
  const [dragDraft, setDragDraft] = useState<DragDraft | null>(null);
  const [ctx, setCtx] = useState<ContextState>(null);
  const [newDraft, setNewDraft] = useState<NewReservationDraft>(null);
  const [offline, setOffline] = useState(false);
  const [startDate, setStartDate] = useState(today);
  const [daysInView, setDaysInView] = useState(DAYS_IN_VIEW);
  const [zoom, setZoom] = useState(1);
  const isPhone = useIsPhone();
  const phoneDaysApplied = useRef(false);
  // On a phone the 14-day desktop default squeezes days into unusable slivers;
  // drop once to a week that fits the screen. Only the untouched default is
  // replaced — a range the user picked is never overridden.
  useEffect(() => {
    if (!isPhone || phoneDaysApplied.current) return;
    phoneDaysApplied.current = true;
    setDaysInView((days) => (days === DAYS_IN_VIEW ? 7 : days));
  }, [isPhone]);
  const [placementMessage, setPlacementMessage] = useState<string | null>(null);
  const dates = useMemo(
    () => getDateRange(startDate, daysInView),
    [startDate, daysInView],
  );
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    performance.mark("pms-reception-render");
    try {
      performance.measure(
        "pms:reception-render",
        "pms-reception-route-start",
        "pms-reception-render",
      );
    } catch {}
  }, []);
  useEffect(() => {
    const update = () => setOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  // Keep every connected workstation in sync. When any user creates, moves or
  // cancels a reservation (or a room/payment changes), all clients re-pull
  // fresh server data automatically — no manual reload needed.
  useRealtimeSync({
    hotelId,
    enabled: !offline,
    tables: ["reservations", "reservation_guests", "rooms", "payments"],
  });
  useEffect(() => {
    try {
      localStorage.setItem(
        "meinhotel_reception_cache",
        JSON.stringify({ rooms, reservations, guests, savedAt: Date.now() }),
      );
    } catch {}
  }, [rooms, reservations, guests]);
  const tomorrow = addDays(today, 1);
  const weekEnd = addDays(today, 7);
  function openNewReservation(
    draft?: Partial<NonNullable<NewReservationDraft>>,
  ) {
    if (process.env.NODE_ENV === "development")
      performance.mark("pms-new-reservation-open");
    const checkIn = draft?.checkIn ?? today;
    setNewDraft({
      roomId: draft?.roomId,
      checkIn,
      checkOut: draft?.checkOut ?? addDays(checkIn, 1),
    });
  }
  function openReservation(id: string) {
    if (process.env.NODE_ENV === "development")
      performance.mark("pms-reservation-workspace-open");
    router.push(`/reception?selected=${id}`, { scroll: false });
  }

  useEffect(() => {
    function onGlobalNewReservation() {
      if (process.env.NODE_ENV === "development")
        performance.mark("pms-new-reservation-open");
      setNewDraft({ checkIn: startDate, checkOut: addDays(startDate, 1) });
    }
    window.addEventListener("meinhotel:new-reservation", onGlobalNewReservation);
    return () =>
      window.removeEventListener(
        "meinhotel:new-reservation",
        onGlobalNewReservation,
      );
  }, [startDate]);

  const visibleReservations = useMemo(
    () =>
      reservations.filter(
        (reservation) =>
          reservation.check_in < addDays(startDate, daysInView) &&
          reservation.check_out >= startDate,
      ),
    [reservations, startDate, daysInView],
  );
  const operationalReservations = useMemo(
    () =>
      visibleReservations.filter((reservation) =>
        matchesFilter(reservation, filter, today, tomorrow, weekEnd),
      ),
    [visibleReservations, filter, today, tomorrow, weekEnd],
  );
  const filteredReservations = useMemo(
    () => operationalReservations.filter((reservation) => matchesSearch(reservation, search, ui.locale)),
    [operationalReservations, search, ui.locale],
  );
  const reservationsByRoom = useMemo(
    () => groupByRoom(operationalReservations),
    [operationalReservations],
  );
  const inHouse = reservations.filter(
    (reservation) =>
      reservation.status === "checked_in" &&
      reservation.check_in <= today &&
      reservation.check_out > today,
  );
  const occupiedRoomIds = new Set(
    inHouse.map((reservation) => reservation.room_id).filter(Boolean),
  );
  const outOfOrder = rooms.filter(
    (room) => room.housekeeping_status === "out_of_order",
  );
  const freeRooms = rooms.filter(
    (room) =>
      !occupiedRoomIds.has(room.id) &&
      room.housekeeping_status !== "out_of_order",
  );
  const filters = [
    [
      "all",
      ui.filters.all,
      filteredCount(visibleReservations, "all", today, tomorrow, weekEnd),
    ],
    [
      "today",
      ui.filters.today,
      filteredCount(visibleReservations, "today", today, tomorrow, weekEnd),
    ],
    [
      "tomorrow",
      ui.filters.tomorrow,
      filteredCount(visibleReservations, "tomorrow", today, tomorrow, weekEnd),
    ],
    [
      "week",
      ui.filters.week,
      filteredCount(visibleReservations, "week", today, tomorrow, weekEnd),
    ],
    [
      "in_house",
      ui.filters.in_house,
      filteredCount(visibleReservations, "in_house", today, tomorrow, weekEnd),
    ],
    [
      "arrivals",
      ui.filters.arrivals,
      filteredCount(visibleReservations, "arrivals", today, tomorrow, weekEnd),
    ],
    [
      "departures",
      ui.filters.departures,
      filteredCount(
        visibleReservations,
        "departures",
        today,
        tomorrow,
        weekEnd,
      ),
    ],
    [
      "vip",
      "VIP",
      filteredCount(visibleReservations, "vip", today, tomorrow, weekEnd),
    ],
    ["free", ui.filters.free, freeRooms.length],
    [
      "dirty",
      ui.filters.dirty,
      rooms.filter((room) => room.housekeeping_status === "dirty").length,
    ],
    ["out_of_order", ui.filters.out_of_order, outOfOrder.length],
    [
      "cancelled",
      ui.filters.cancelled,
      filteredCount(visibleReservations, "cancelled", today, tomorrow, weekEnd),
    ],
    [
      "no_show",
      ui.filters.no_show,
      filteredCount(visibleReservations, "no_show", today, tomorrow, weekEnd),
    ],
    [
      "checked_out",
      ui.filters.checked_out,
      filteredCount(
        visibleReservations,
        "checked_out",
        today,
        tomorrow,
        weekEnd,
      ),
    ],
  ] as const;

  return (
    <div
      className="h-[calc(100vh-8.5rem)] min-h-[420px] overflow-hidden rounded-2xl border border-[var(--pms-border)] bg-[var(--pms-bg)] text-[var(--pms-text)] shadow-[var(--pms-shadow)]"
      onClick={() => setCtx(null)}
    >
      <div className="flex h-full flex-col">
        {offline ? (
          <div className="shrink-0 bg-rose-700 px-4 py-2 text-sm font-semibold text-white">
            {ui.offline}
          </div>
        ) : null}
        <div className="shrink-0 border-b border-[var(--pms-border)] bg-[var(--pms-panel)]">
          <div className="flex items-center gap-4 px-4 py-2.5">
            <div className="relative w-full max-w-xl">
              <input
                value={search}
                onChange={(event) => {
                  if (process.env.NODE_ENV === "development")
                    performance.mark("pms-reception-list-filter");
                  setSearch(event.target.value);
                }}
                placeholder={ui.searchPlaceholder}
                className="h-10 w-full rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-9 text-sm outline-none"
              />
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--pms-text-faint)]">
                ⌕
              </span>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1">
          <aside
            className={cn(
              "shrink-0 overflow-y-auto border-r border-[var(--pms-border)] bg-[var(--pms-panel)] p-3 transition-[width] duration-200",
              operationsOpen ? "w-[222px]" : "w-[48px]",
            )}
          >
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                setOperationsOpen((value) => !value);
              }}
              className="mb-2 flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)] hover:bg-[var(--pms-card)]"
              aria-expanded={operationsOpen}
            >
              <span className={operationsOpen ? "" : "sr-only"}>{ui.operation}</span>
              <span aria-hidden="true">{operationsOpen ? "‹" : "›"}</span>
            </button>
            {operationsOpen ? (
              <>
            {filters.map(([key, label, count]) => (
              <button
                key={key}
                onClick={(event) => {
                  event.stopPropagation();
                  setFilter(key);
                }}
                className={cn(
                  "mb-1 flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] hover:bg-[var(--pms-card)]",
                  filter === key
                    ? "bg-[var(--pms-accent-soft)] text-[var(--pms-accent)]"
                    : "text-[var(--pms-text)]",
                )}
              >
                <span className="h-2 w-2 rounded-sm bg-[var(--pms-accent-fill)]" />
                <span className="flex-1">{label}</span>
                <span className="text-[11px] text-[var(--pms-text-dim)]">
                  {count}
                </span>
              </button>
            ))}
            <div className="my-3 h-px bg-[var(--pms-border)]" />
            <div className="mb-2 flex items-center justify-between px-2 text-[10px] uppercase tracking-[0.16em] text-[var(--pms-text-faint)]">
              <span>{ui.legend}</span>
              <span className="normal-case tracking-normal">{colorMode}</span>
            </div>
            {[
              ui.statusLabels.checked_in,
              ui.statusLabels.confirmed,
              ui.filters.departures,
              "VIP",
              ui.housekeepingLabels.out_of_order,
            ].map((label, idx) => (
              <Legend
                key={label}
                label={label}
                tone={["blue", "green", "amber", "purple", "red"][idx]}
              />
            ))}
            <div className="mt-4 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] p-3">
              <div className="mb-2 text-[11px] text-[var(--pms-text-dim)]">
                {ui.housekeeping}
              </div>
              <div className="grid grid-cols-3 gap-1.5 text-center text-[10px]">
                <HkCount status="clean" rooms={rooms} label={ui.housekeepingLabels.clean} />
                <HkCount status="dirty" rooms={rooms} label={ui.housekeepingLabels.dirty} />
                <HkCount status="inspected" rooms={rooms} label={ui.housekeepingLabels.inspected} />
              </div>
            </div>
              </>
            ) : null}
          </aside>

          <section className="min-w-0 flex-1 bg-[var(--pms-bg)]">
            {/* On phones the toolbar stays a single horizontally-swipeable row
                (it used to wrap into four rows and eat half the screen); the
                month jumps, large presets and zoom are desktop-only. */}
            <div className="pms-touch-scroll flex flex-nowrap items-center gap-2 overflow-x-auto border-b border-[var(--pms-border)] px-3 py-2.5 sm:flex-wrap sm:gap-3 sm:overflow-visible sm:px-4">
              <button
                type="button"
                onClick={() => setStartDate(addDays(startDate, -1))}
                className="shrink-0 rounded-lg border border-[var(--pms-border)] px-2 py-1 text-sm"
              >
                ‹
              </button>
              <button
                type="button"
                onClick={() => setStartDate(addMonths(startDate, -1))}
                className="hidden shrink-0 rounded-lg border border-[var(--pms-border)] px-2 py-1 text-xs font-semibold sm:inline-block"
              >
                {ui.previousMonth}
              </button>
              <PmsDatePicker value={startDate} onChange={setStartDate} />
              <span className="hidden text-xs text-[var(--pms-text-dim)] sm:inline">→</span>
              <div className="hidden sm:block">
                <PmsDatePicker
                  value={addDays(startDate, daysInView)}
                  onChange={(value) =>
                    setDaysInView(Math.min(50, Math.max(1, diffDays(startDate, value))))
                  }
                />
              </div>
              <button
                type="button"
                onClick={() => setStartDate(addMonths(startDate, 1))}
                className="hidden shrink-0 rounded-lg border border-[var(--pms-border)] px-2 py-1 text-xs font-semibold sm:inline-block"
              >
                {ui.nextMonth}
              </button>
              <button
                type="button"
                onClick={() => setStartDate(addDays(startDate, 1))}
                className="shrink-0 rounded-lg border border-[var(--pms-border)] px-2 py-1 text-sm"
              >
                ›
              </button>
              {[5, 7, 10, 15, 30, 45, 50].map((period) => (
                <button
                  key={period}
                  type="button"
                  onClick={() => setDaysInView(period)}
                  className={cn(
                    "shrink-0 rounded-lg px-2 py-1 text-xs font-semibold",
                    period === 7 && "sm:hidden",
                    (period === 30 || period === 45 || period === 50) && "hidden sm:inline-block",
                    daysInView === period
                      ? "bg-[var(--pms-accent-fill)] text-white"
                      : "border border-[var(--pms-border)] text-[var(--pms-text-dim)]",
                  )}
                >
                  {period}{ui.daySuffix}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setZoom((value) => Math.max(0.75, value - 0.25))}
                className="hidden shrink-0 rounded-lg border border-[var(--pms-border)] px-2 py-1 text-sm sm:inline-block"
              >
                −
              </button>
              <button
                type="button"
                onClick={() => setZoom((value) => Math.min(1.75, value + 0.25))}
                className="hidden shrink-0 rounded-lg border border-[var(--pms-border)] px-2 py-1 text-sm sm:inline-block"
              >
                ＋
              </button>
              <div className="shrink-0">
                <Segment
                  value={view}
                  setValue={setView}
                  options={[
                    ["timeline", ui.timeline],
                    ["grid", ui.densityGrid],
                    ["list", ui.list],
                  ]}
                />
              </div>
            </div>
            <div className="pms-touch-scroll h-[calc(100%-3.6rem)] overflow-auto p-2 sm:p-4">
              {view === "timeline" ? (
                <Timeline
                  rooms={rooms}
                  reservationsByRoom={reservationsByRoom}
                  dates={dates}
                  today={today}
                  colorMode={colorMode}
                  onSelect={openReservation}
                  onContext={setCtx}
                  onNew={openNewReservation}
                  dragDraft={dragDraft}
                  setDragDraft={setDragDraft}
                  zoom={zoom}
                  onPlacementMessage={setPlacementMessage}
                  searchQuery={searchQuery}
                  currency={currency}
                  folioBalances={folioBalances}
                  highlightId={highlightId}
                  roomBlocks={roomBlocks}
                />
              ) : null}
              {view === "grid" ? (
                <RoomGrid
                  rooms={rooms}
                  reservations={filteredReservations}
                  today={today}
                  colorMode={colorMode}
                  onSelect={openReservation}
                  onContext={setCtx}
                  onNew={openNewReservation}
                />
              ) : null}
              {view === "list" ? (
                <ReservationList
                  reservations={filteredReservations}
                  onSelect={openReservation}
                  onContext={setCtx}
                />
              ) : null}
            </div>
          </section>
        </div>
      </div>
      {newDraft ? (
        <NewReservationWorkspace
          draft={newDraft}
          rooms={rooms}
          guests={guests}
          reservations={reservations}
          hotelId={hotelId}
          today={today}
          offline={offline}
          onClose={() => setNewDraft(null)}
          onCreated={(reservation, message) => {
            setLocalCreated((previous) => [
              ...previous.filter((entry) => entry.id !== reservation.id),
              reservation,
            ]);
            setHighlightId(reservation.id);
            setSuccessToast(message);
            setNewDraft(null);
            router.refresh();
          }}
          guestReq={guestReq}
          defaultAdults={defaultAdults}
        />
      ) : null}
      {successToast ? (
        <div className="fixed bottom-4 left-1/2 z-[80] -translate-x-1/2 rounded-xl border border-[var(--pms-green)] bg-[var(--pms-green-soft)] px-4 py-3 text-sm font-semibold text-[var(--pms-green)] shadow-[var(--pms-shadow)]">
          {successToast}
        </div>
      ) : null}
      {syncStale ? (
        <div className="fixed bottom-16 left-1/2 z-[80] flex -translate-x-1/2 items-center gap-3 rounded-xl border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] px-4 py-2.5 text-sm text-[var(--pms-amber)] shadow-[var(--pms-shadow)]">
          {ui.syncPending}
          <button
            type="button"
            onClick={() => router.refresh()}
            className="rounded-lg border border-[var(--pms-amber)] px-2 py-1 text-xs font-bold"
          >
            {ui.refresh}
          </button>
        </div>
      ) : null}
      {placementMessage ? (
        <div className="fixed bottom-4 right-4 z-[70] rounded-xl border border-[var(--pms-border)] bg-[var(--pms-panel)] px-4 py-3 text-sm shadow-[var(--pms-shadow)]">
          {placementMessage}
        </div>
      ) : null}
      {ctx ? (
        <ContextMenu
          ctx={ctx}
          reservation={
            ctx.reservationId
              ? reservations.find((r) => r.id === ctx.reservationId)
              : null
          }
          hotelId={hotelId}
          today={today}
          onClose={() => setCtx(null)}
          onNew={openNewReservation}
          onShowDay={(kind, date) => {
            // Jump the visible window to the day and apply the matching filter.
            setStartDate(date);
            setFilter(kind);
          }}
        />
      ) : null}
    </div>
  );
}

// Timeline drags are mouse gestures. Touch devices replay a tap as an instant
// synthetic mousedown+mouseup+click — the mouseup fires BEFORE the drag's
// window listeners attach, leaving a stuck drag state that hijacks the next
// tap (feels like "taps don't register" and can even move a reservation to a
// stale position). On touch-primary devices skip drag initiation entirely:
// tap selects / opens the drawer, which is the mobile editing path.
function coarsePointer() {
  return typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches;
}

// Phone-sized viewport (not tablets/desktop). Drives the mobile-only compact
// timeline: fewer default days, narrower columns, collapsed pending pool.
// Starts false so SSR/hydration match; flips right after mount on phones.
function useIsPhone() {
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 640px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return phone;
}

function Timeline({
  rooms,
  reservationsByRoom,
  dates,
  today,
  colorMode,
  onSelect,
  onContext,
  onNew,
  dragDraft,
  setDragDraft,
  zoom,
  onPlacementMessage,
  searchQuery,
  currency,
  folioBalances,
  highlightId = null,
  roomBlocks = NO_ROOM_BLOCKS,
}: {
  roomBlocks?: RoomBlock[];
  rooms: FrontOfficeRoom[];
  reservationsByRoom: Map<string, FrontOfficeReservation[]>;
  dates: string[];
  today: string;
  colorMode: ColorMode;
  onSelect: (id: string) => void;
  onContext: (ctx: ContextState) => void;
  onNew: (draft?: Partial<NonNullable<NewReservationDraft>>) => void;
  dragDraft: DragDraft | null;
  setDragDraft: (draft: DragDraft | null) => void;
  zoom: number;
  onPlacementMessage: (message: string | null) => void;
  searchQuery: string;
  currency: string;
  folioBalances: Record<string, { paid: number; charges: number; refunds: number; balance: number }>;
  highlightId?: string | null;
}) {
  const language = useAppLanguage();
  const ui = receptionStrings[language];
  const blockUi = roomBlockStrings[language];
  const blocksByRoom = useMemo(() => blocksByRoomInView(roomBlocks, dates), [roomBlocks, dates]);
  const baseReservations = useMemo(
    () => Array.from(reservationsByRoom.values()).flat(),
    [reservationsByRoom],
  );
  const [placements, setPlacements] = useState<
    Record<string, { roomId: string; checkIn: string; checkOut: string }>
  >({});
  const [dragState, setDragState] = useState<TimelineDragState | null>(null);
  const [timelineWidth, setTimelineWidth] = useState(0);
  const [isUnassignedPoolVisible, setIsUnassignedPoolVisible] = useState(true);
  const [assigningReservationId, setAssigningReservationId] = useState<string | null>(null);
  const timelineTrackRef = useRef<HTMLDivElement>(null);
  const dragStateRef = useRef<TimelineDragState | null>(null);
  const placementMsgTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savePendingRef = useRef(false);

  useEffect(() => {
    return () => {
      if (placementMsgTimerRef.current) clearTimeout(placementMsgTimerRef.current);
    };
  }, []);
  const effectiveReservations = useMemo(
    () =>
      baseReservations.map((reservation) => {
        const placement = placements[reservation.id];
        return placement
          ? {
              ...reservation,
              room_id: placement.roomId,
              check_in: placement.checkIn,
              check_out: placement.checkOut,
            }
          : reservation;
      }),
    [baseReservations, placements],
  );
  const effectiveReservationsByRoom = useMemo(
    () => groupByRoom(effectiveReservations),
    [effectiveReservations],
  );
  const unassignedReservations = useMemo(
    () => effectiveReservations.filter((reservation) => !reservation.room_id),
    [effectiveReservations],
  );

  useEffect(() => {
    dragStateRef.current = dragState;
  }, [dragState]);

  useEffect(() => {
    const track = timelineTrackRef.current;
    if (!track) return;
    const update = () => {
      const roomCol = track.querySelector<HTMLElement>("[data-room-label]");
      setTimelineWidth(
        Math.max(0, track.getBoundingClientRect().width - (roomCol?.offsetWidth ?? 108)),
      );
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(track);
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", update);
    };
  }, [dates.length, zoom, rooms.length]);

  function laneGeometry(element: HTMLElement): TimelineGeometry {
    const row = element.closest("[data-room-row]") as HTMLElement | null;
    const roomColWidth =
      row?.querySelector<HTMLElement>("[data-room-label]")?.offsetWidth ?? 108;
    return {
      cellWidth: element.getBoundingClientRect().width / dates.length,
      rowHeight: element.getBoundingClientRect().height,
      roomColWidth,
    };
  }
  function cellIndexFromDelta(
    initialIndex: number,
    deltaX: number,
    geometry: TimelineGeometry,
  ) {
    return clampIndex(
      initialIndex + Math.round(deltaX / geometry.cellWidth),
      dates.length,
    );
  }
  function cellIndexFromPointer(element: HTMLElement, clientX: number) {
    const rect = element.getBoundingClientRect();
    return clampIndex(
      Math.floor(((clientX - rect.left) / rect.width) * dates.length),
      dates.length,
    );
  }
  function roomIdFromPointer(
    clientX: number,
    clientY: number,
    fallbackRoomId: string,
  ) {
    const element = document.elementFromPoint(clientX, clientY);
    return (
      element?.closest<HTMLElement>("[data-room-id]")?.dataset.roomId ??
      fallbackRoomId
    );
  }
  function draftFromIndexes(
    roomId: string,
    startIndex: number,
    endIndex: number,
  ): DragDraft {
    const first = Math.min(startIndex, endIndex);
    const last = Math.max(startIndex, endIndex);
    return {
      roomId,
      startIndex,
      endIndex,
      checkIn: dates[first],
      checkOut: addDays(dates[last], 1),
    };
  }
  function nextPlacementFromDrag(state: TimelineDragState) {
    const initialIndex = dateIndex(dates, state.initialDate);
    const currentIndex = dateIndex(dates, state.currentDate);
    if (state.type === "drag-to-create") {
      const draft = draftFromIndexes(
        state.currentRoomId,
        initialIndex,
        currentIndex,
      );
      return {
        roomId: draft.roomId,
        checkIn: draft.checkIn,
        checkOut: draft.checkOut,
      };
    }
    const original = state.originalReservation;
    const duration = Math.max(
      1,
      diffDays(original.check_in, original.check_out),
    );
    if (state.type === "move") {
      return {
        roomId: state.currentRoomId,
        checkIn: state.currentDate,
        checkOut: addDays(state.currentDate, duration),
      };
    }
    if (state.type === "resize-start") {
      const latestStart = addDays(original.check_out, -1);
      const checkIn =
        state.currentDate > latestStart ? latestStart : state.currentDate;
      return {
        roomId: original.room_id ?? state.currentRoomId,
        checkIn,
        checkOut: original.check_out,
      };
    }
    const earliestEnd = addDays(original.check_in, 1);
    const checkOut =
      addDays(state.currentDate, 1) < earliestEnd
        ? earliestEnd
        : addDays(state.currentDate, 1);
    return {
      roomId: original.room_id ?? state.currentRoomId,
      checkIn: original.check_in,
      checkOut,
    };
  }
  function hasConflict(
    roomId: string,
    checkIn: string,
    checkOut: string,
    ignoreId?: string,
  ) {
    return (
      effectiveReservations.some(
        (reservation) =>
          reservation.id !== ignoreId &&
          reservation.room_id === roomId &&
          activeStatuses.includes(reservation.status) &&
          reservation.check_in < checkOut &&
          reservation.check_out > checkIn,
      ) ||
      // Mirrors pms_room_has_conflict: an active room block also blocks the room.
      roomBlocks.some(
        (block) => block.room_id === roomId && !block.released_at && block.start_date < checkOut && block.end_date > checkIn,
      )
    );
  }
  function dragPreviewPlacement() {
    return dragState ? nextPlacementFromDrag(dragState) : null;
  }
  function previewMetrics(checkIn: string, checkOut: string) {
    const visibleStart = dates[0];
    const start = Math.max(diffDays(visibleStart, checkIn), 0);
    const end = Math.min(diffDays(visibleStart, checkOut), dates.length);
    return { start, widthDays: Math.max(end - start, 0.5) };
  }
  function scheduleClearMsg() {
    if (placementMsgTimerRef.current) clearTimeout(placementMsgTimerRef.current);
    placementMsgTimerRef.current = setTimeout(() => onPlacementMessage(null), 2200);
  }
  function lockedMessage() {
    onPlacementMessage(ui.placementLocked);
    scheduleClearMsg();
  }
  async function savePlacement(
    reservation: FrontOfficeReservation,
    roomId: string,
    checkIn: string,
    checkOut: string,
  ) {
    if (savePendingRef.current) return false;
    if (hasConflict(roomId, checkIn, checkOut, reservation.id)) {
      onPlacementMessage(ui.roomConflict);
      scheduleClearMsg();
      return false;
    }
    savePendingRef.current = true;
    const form = new FormData();
    form.set("id", reservation.id);
    form.set("room_id", roomId);
    form.set("check_in", checkIn);
    form.set("check_out", checkOut);
    try {
      const result = await updateReceptionReservationPlacement(form);
      if (result.ok) {
        setPlacements((current) => ({
          ...current,
          [reservation.id]: { roomId, checkIn, checkOut },
        }));
        onPlacementMessage(ui.reservationUpdated);
      } else {
        onPlacementMessage(translateActionMessage(result.error, language) ?? ui.updateFailed);
      }
      scheduleClearMsg();
      return result.ok;
    } finally {
      savePendingRef.current = false;
    }
  }

  function dropUnassignedReservation(
    reservationId: string | null,
    roomId: string,
    date: string,
  ) {
    if (!reservationId) return;
    const reservation = effectiveReservations.find((item) => item.id === reservationId);
    if (!reservation) return;
    const duration = Math.max(1, diffDays(reservation.check_in, reservation.check_out));
    void savePlacement(reservation, roomId, date, addDays(date, duration));
    setAssigningReservationId(null);
  }

  useEffect(() => {
    if (!dragState) return;
    function onMove(event: MouseEvent) {
      const state = dragStateRef.current;
      if (!state) return;
      const nextIndex = cellIndexFromDelta(
        dateIndex(dates, state.initialDate),
        event.clientX - state.startClientX,
        state.geometry,
      );
      const nextRoomId =
        state.type === "move"
          ? roomIdFromPointer(event.clientX, event.clientY, state.currentRoomId)
          : state.currentRoomId;
      const nextState = {
        ...state,
        currentDate: dates[nextIndex],
        currentRoomId: nextRoomId,
      };
      setDragState(nextState);
      if (nextState.type === "drag-to-create") {
        setDragDraft(
          draftFromIndexes(
            nextState.currentRoomId,
            dateIndex(dates, nextState.initialDate),
            nextIndex,
          ),
        );
      }
    }
    function onUp() {
      const state = dragStateRef.current;
      if (!state) return;
      const next = nextPlacementFromDrag(state);
      if (state.type === "drag-to-create") {
        if (hasConflict(next.roomId, next.checkIn, next.checkOut)) {
          onPlacementMessage(ui.roomConflict);
          scheduleClearMsg();
        } else {
          onNew({
            roomId: next.roomId,
            checkIn: next.checkIn,
            checkOut: next.checkOut,
          });
        }
      } else if (
        next.roomId !== state.originalReservation.room_id ||
        next.checkIn !== state.originalReservation.check_in ||
        next.checkOut !== state.originalReservation.check_out
      ) {
        void savePlacement(
          state.originalReservation,
          next.roomId,
          next.checkIn,
          next.checkOut,
        );
      }
      setDragState(null);
      setDragDraft(null);
    }
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp, { once: true });
    return () => {
      window.removeEventListener("mousemove", onMove);
      // mouseup uses { once: true } — auto-removed after it fires; this cleanup
      // handles the case where the effect re-runs mid-drag (dependency change).
      window.removeEventListener("mouseup", onUp);
    };
    // Drag helpers intentionally live in render scope so they always read the current
    // timeline geometry, reservations and optimistic placements during a gesture.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dates, dragState, onNew, setDragDraft]);
  const isPhone = useIsPhone();
  // Phones: collapse the pending pool by default — it pushed the grid below
  // the fold. (Effect, not initial state, so SSR markup stays identical.)
  useEffect(() => {
    if (isPhone) setIsUnassignedPoolVisible(false);
  }, [isPhone]);
  const compactDateHeader = dates.length >= 45;
  // Phone column widths are tighter so a full week fits the screen exactly
  // ("iPhone takvimi" feel); desktop keeps its original metrics.
  const timelineDayMinWidth = Math.round(
    (isPhone
      ? dates.length >= 30
        ? 26
        : dates.length >= 10
          ? 36
          : 42
      : dates.length >= 45
        ? 30
        : dates.length >= 30
          ? 38
          : 52) * zoom,
  );
  const timelineGridStyle = {
    "--room-col-width": isPhone ? "70px" : "108px",
    "--total-days": dates.length,
    "--cell-width": `${timelineDayMinWidth}px`,
    gridTemplateColumns: `[room-col] var(--room-col-width) repeat(${dates.length}, minmax(var(--cell-width), 1fr))`,
    minWidth: `calc(var(--room-col-width) + (${dates.length} * var(--cell-width)))`,
  } as import("react").CSSProperties;
  const dayGridStyle = {
    gridTemplateColumns: `repeat(${dates.length}, minmax(0, 1fr))`,
  };
  const measuredCellWidth = timelineWidth > 0 ? timelineWidth / dates.length : 0;

  return (
    <div className="box-border min-h-0 min-w-0 overflow-hidden rounded-2xl border border-[var(--pms-border)] bg-[var(--pms-card2)]">
      <div className="border-b border-[var(--pms-border)] bg-[var(--pms-card)] px-3 py-2">
        <button
          type="button"
          onClick={() => setIsUnassignedPoolVisible((value) => !value)}
          className="rounded-lg border border-[var(--pms-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pms-text)] hover:bg-[var(--pms-card2)]"
          aria-expanded={isUnassignedPoolVisible}
        >
          {ui.unassignedReservations} ({unassignedReservations.length}) {isUnassignedPoolVisible ? "⌃" : "⌄"}
        </button>
        {isUnassignedPoolVisible ? (
          <div className="pms-touch-scroll mt-2 flex min-w-0 gap-2 overflow-x-auto pb-1">
            {unassignedReservations.length ? (
              unassignedReservations.map((reservation) => (
                <button
                  key={reservation.id}
                  type="button"
                  draggable
                  onDragStart={() => setAssigningReservationId(reservation.id)}
                  onDragEnd={() => setAssigningReservationId(null)}
                  onClick={() => onSelect(reservation.id)}
                  className="box-border flex min-w-[190px] max-w-[240px] items-center justify-between gap-2 rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] px-3 py-2 text-left text-xs shadow-sm hover:brightness-110"
                  title={`${formatGuestName(reservation.guests)} · ${formatHotelDateRange(reservation.check_in, reservation.check_out, language)}`}
                >
                  <span className="min-w-0 truncate font-semibold">{formatGuestName(reservation.guests)}</span>
                  <span className="shrink-0 text-[var(--pms-text-dim)]"><HotelDate value={reservation.check_in} /></span>
                </button>
              ))
            ) : (
              <span className="px-1 py-2 text-xs text-[var(--pms-text-dim)]">{ui.noUnassigned}</span>
            )}
          </div>
        ) : null}
      </div>
      <div className="pms-touch-scroll box-border min-h-0 min-w-0 overflow-auto [isolation:isolate]">
      <div ref={timelineTrackRef} className="grid box-border min-w-0" style={timelineGridStyle}>
        <div className="pms-sticky left-0 top-0 z-20 border-r border-[var(--pms-border-strong)] bg-[var(--pms-card)] p-2 text-xs text-[var(--pms-text-dim)]">
          {ui.room}
        </div>
        {dates.map((date) => (
          <div
            key={`header-${date}`}
            className={cn(
              "pms-sticky top-0 z-10 border-l border-[var(--pms-border)] bg-[var(--pms-card)] p-1.5 text-center",
              date === today &&
                "bg-[var(--pms-accent-soft)] text-[var(--pms-accent)]",
              isWeekend(date) && "bg-[var(--pms-panel)]/80",
            )}
          >
            <div className="text-[9px] text-[var(--pms-text-faint)]">
              {compactDateHeader ? monthLabel(date, ui.locale) : weekday(date, ui.locale)}
            </div>
            <div
              className={cn(
                "font-semibold",
                compactDateHeader ? "text-xs" : "text-sm",
              )}
            >
              {Number(date.slice(8))}
            </div>
            {!compactDateHeader ? (
              <div className="text-[9px] text-[var(--pms-text-faint)]">
                {monthLabel(date, ui.locale)}
              </div>
            ) : null}
          </div>
        ))}
        {rooms.length === 0 ? (
          <div
            className="col-span-full flex items-center justify-center py-20 text-sm text-[var(--pms-text-dim)]"
          >
            {ui.noRooms}
          </div>
        ) : null}
        {rooms.map((room) => (
          <Fragment key={room.id}>
            <div
              data-room-label
              onContextMenu={(event) => {
                event.preventDefault();
                onContext({
                  x: event.clientX,
                  y: event.clientY,
                  roomId: room.id,
                });
              }}
              className="pms-sticky left-0 z-[4] flex min-w-0 items-center gap-2 border-r border-t border-[var(--pms-border-strong)] bg-[var(--pms-card)] px-2 sm:px-3"
            >
              <span className="font-semibold tabular-nums">{room.number}</span>
              <span className="hidden rounded bg-[var(--pms-blue-soft)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--pms-blue)] sm:inline">
                {room.room_categories?.code ?? "—"}
              </span>
            </div>
            <div
              className={cn(
                "relative border-t border-[var(--pms-border)]",
                dragState?.currentRoomId === room.id &&
                  "bg-[var(--pms-accent-soft)]",
              )}
              style={{
                gridColumn: `2 / span ${dates.length}`,
                height: `${Math.round(42 * zoom)}px`,
              }}
              data-room-row
              data-room-id={room.id}
              onDragOver={(event) => {
                if (assigningReservationId) event.preventDefault();
              }}
              onDrop={(event) => {
                if (!assigningReservationId) return;
                event.preventDefault();
                const idx = cellIndexFromPointer(event.currentTarget, event.clientX);
                dropUnassignedReservation(assigningReservationId, room.id, dates[idx]);
              }}
              onMouseDown={(event) => {
                if (event.target !== event.currentTarget || event.button !== 0)
                  return;
                if (coarsePointer()) return;
                const idx = cellIndexFromPointer(
                  event.currentTarget,
                  event.clientX,
                );
                const draft = draftFromIndexes(room.id, idx, idx);
                setDragDraft(draft);
                setDragState({
                  type: "drag-to-create",
                  initialDate: dates[idx],
                  currentDate: dates[idx],
                  currentRoomId: room.id,
                  startClientX: event.clientX,
                  startClientY: event.clientY,
                  geometry: laneGeometry(event.currentTarget),
                });
                if (process.env.NODE_ENV === "development")
                  performance.mark("pms-timeline-drag-start");
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                const idx = cellIndexFromPointer(
                  event.currentTarget,
                  event.clientX,
                );
                onContext({
                  x: event.clientX,
                  y: event.clientY,
                  roomId: room.id,
                  date: dates[idx],
                });
              }}
            >
              <div className="pointer-events-none absolute inset-0 grid" style={dayGridStyle}>
                {dates.map((date) => (
                  <div
                    key={`${room.id}-${date}`}
                    className={cn(
                      "border-l border-[var(--pms-border)]",
                      isWeekend(date) && "bg-[var(--pms-panel)]/45",
                    )}
                  />
                ))}
              </div>
              {dragDraft?.roomId === room.id ? (
                <div
                  className={cn(
                    "pointer-events-none absolute bottom-2 top-2 z-[1] rounded-lg border border-dashed backdrop-blur-[1px] transition-[left,width,background-color,border-color] duration-75",
                    hasConflict(room.id, dragDraft.checkIn, dragDraft.checkOut)
                      ? "border-[var(--pms-red)] bg-[var(--pms-red-soft)]/80"
                      : "border-[var(--pms-accent)] bg-[var(--pms-accent-soft)]/70",
                  )}
                  style={dragTimelineStyle(
                    Math.min(dragDraft.startIndex, dragDraft.endIndex),
                    Math.abs(dragDraft.endIndex - dragDraft.startIndex) + 1,
                    measuredCellWidth,
                  )}
                />
              ) : null}
              {(() => {
                const preview = dragPreviewPlacement();
                const activeDrag = dragState;
                if (
                  !preview ||
                  !activeDrag ||
                  activeDrag.type === "drag-to-create" ||
                  preview.roomId !== room.id
                )
                  return null;
                const metrics = previewMetrics(preview.checkIn, preview.checkOut);
                const conflict = hasConflict(
                  preview.roomId,
                  preview.checkIn,
                  preview.checkOut,
                  activeDrag.originalReservation.id,
                );
                return (
                  <div
                    className="pointer-events-none absolute bottom-2 top-2 z-[3] rounded-lg border border-dashed backdrop-blur-[1px] transition-[left,width,background-color,border-color] duration-75"
                    style={{
                      ...dragTimelineStyle(metrics.start + 0.5, metrics.widthDays, measuredCellWidth),
                      background: conflict
                        ? "var(--pms-red-soft)"
                        : "var(--pms-accent-soft)",
                      borderColor: conflict
                        ? "var(--pms-red)"
                        : "var(--pms-accent)",
                      opacity: 0.78,
                    }}
                  />
                );
              })()}
              {(blocksByRoom.get(room.id) ?? []).map((block) => {
                const metrics = reservationTimelineMetrics(
                  { check_in: block.start_date, check_out: block.end_date } as FrontOfficeReservation,
                  dates,
                  timelineWidth,
                );
                const label = `${blockUi.kinds[block.kind as keyof typeof blockUi.kinds] ?? block.kind} · ${block.reason ?? ""}`;
                return (
                  <div
                    key={`block-${block.id}`}
                    data-room-block={block.id}
                    aria-label={label}
                    className="pointer-events-none absolute bottom-2 top-2 z-[1] flex items-center overflow-hidden rounded-lg border border-[var(--pms-red)] px-2 text-[11px] font-semibold text-[var(--pms-red)]"
                    style={{
                      left: `${metrics.left + 2}px`,
                      width: `${Math.max(metrics.width - 4, 12)}px`,
                      background:
                        "repeating-linear-gradient(135deg, var(--pms-red-soft) 0 6px, transparent 6px 12px)",
                    }}
                  >
                    <span className="truncate">⊘ {label}</span>
                  </div>
                );
              })}
              {(effectiveReservationsByRoom.get(room.id) ?? []).map(
                (reservation) => (
                  <ReservationBar
                    key={reservation.id}
                    reservation={reservation}
                    dates={dates}
                    laneWidth={timelineWidth}
                    searchQuery={searchQuery}
                    currency={currency}
                    balance={folioBalances[reservation.id]?.balance ?? 0}
                    colorMode={colorMode}
                    onSelect={onSelect}
                    onContext={onContext}
                    targetRoomId={room.id}
                    dragState={dragState}
                    startDrag={(nextDragState) => setDragState(nextDragState)}
                    onLockedInteraction={lockedMessage}
                    laneGeometry={laneGeometry}
                    highlighted={reservation.id === highlightId}
                  />
                ),
              )}
            </div>
          </Fragment>
        ))}
      </div>
      </div>
    </div>
  );
}

function dragTimelineStyle(
  startIndex: number,
  widthDays: number,
  cellWidth: number,
) {
  return {
    left: `${startIndex * cellWidth + 2}px`,
    width: `${Math.max(widthDays * cellWidth - 4, 12)}px`,
  };
}

function isWeekend(date: string) {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day === 0 || day === 6;
}

function reservationTimelineMetrics(
  reservation: FrontOfficeReservation,
  timelineDates: string[],
  laneWidth: number,
) {
  const visibleStart = timelineDates[0];
  const visibleEnd = addDays(timelineDates[timelineDates.length - 1], 1);
  const rawStartIndex = timelineDates.indexOf(reservation.check_in);
  const rawEndIndex = timelineDates.indexOf(reservation.check_out);
  const startIndex =
    rawStartIndex >= 0
      ? rawStartIndex
      : reservation.check_in < visibleStart
        ? 0
        : timelineDates.length;
  const endIndex =
    rawEndIndex >= 0
      ? rawEndIndex
      : reservation.check_out >= visibleEnd
        ? timelineDates.length
        : 0;
  const clampedStart = Math.max(0, Math.min(startIndex, timelineDates.length));
  const clampedEnd = Math.max(clampedStart + 0.5, Math.min(endIndex, timelineDates.length));
  const cellWidth = laneWidth > 0 ? laneWidth / timelineDates.length : 0;

  return {
    startIndex: clampedStart,
    endIndex: clampedEnd,
    left: clampedStart * cellWidth + cellWidth / 2,
    width: Math.max((clampedEnd - clampedStart) * cellWidth, cellWidth / 2),
  };
}

function reservationSmartBadges(
  reservation: FrontOfficeReservation,
  ui: (typeof receptionStrings)["de"],
) {
  const guests = [
    reservation.guests,
    ...(reservation.reservation_guests?.map((guest) => guest.guests) ?? []),
  ].filter(Boolean) as FrontOfficeGuest[];
  return [
    reservation.notes?.toLowerCase().includes("balance") ||
    reservation.notes?.toLowerCase().includes("payment") ||
    reservation.notes?.toLowerCase().includes("bakiye")
      ? { icon: "💳", label: ui.paymentPending }
      : null,
    guests.some((guest) => guest.vip) ? { icon: "⭐", label: "VIP" } : null,
    reservation.notes ? { icon: "📝", label: ui.specialNote } : null,
    guests.length > 1 || reservation.adults + reservation.children >= 4
      ? { icon: "👥", label: ui.groupBooking }
      : null,
  ].filter(Boolean) as { icon: string; label: string }[];
}


function reservationSpotlightMatches(
  reservation: FrontOfficeReservation,
  query: string,
) {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return [
    reservation.id,
    reservation.primary_guest_id,
    reservation.rooms?.number,
    formatGuestName(reservation.guests),
    reservation.guests?.email,
    reservation.guests?.phone,
    reservation.notes,
    (reservation as { agency_id?: string | null }).agency_id,
    (reservation as { source?: string | null }).source,
  ]
    .filter(Boolean)
    .some((value) => String(value).toLowerCase().includes(needle));
}

function paymentStatusFor(reservation: FrontOfficeReservation) {
  if (reservation.paymentStatus) return reservation.paymentStatus;
  const notes = reservation.notes?.toLowerCase() ?? "";
  if (notes.includes("paid") || notes.includes("bezahlt") || notes.includes("ödendi"))
    return "paid";
  if (notes.includes("partial") || notes.includes("teil") || notes.includes("kısmi"))
    return "partial";
  return reservation.status === "checked_out" ? "paid" : "unpaid";
}

function paymentAccent(status: "paid" | "partial" | "unpaid") {
  if (status === "paid") return "var(--pms-green)";
  if (status === "partial") return "var(--pms-amber)";
  return "var(--pms-red)";
}

function balanceLabel(
  reservation: FrontOfficeReservation,
  balance: number,
  currency: string,
  ui: (typeof receptionStrings)["de"],
) {
  if (balance > 0) return formatMoneyCents(balance, currency);
  const status = paymentStatusFor(reservation);
  if (status === "paid") return formatMoneyCents(0, currency);
  if (status === "partial") return ui.partialPaymentOpen;
  return ui.openBalanceLabel;
}

function reservationGuestNames(reservation: FrontOfficeReservation) {
  const names = [
    formatGuestName(reservation.guests),
    ...(reservation.reservation_guests?.map((item) => formatGuestName(item.guests)) ?? []),
  ].filter((name, index, array) => name && array.indexOf(name) === index);
  return names.length ? names : ["—"];
}

function sourceLabel(
  reservation: FrontOfficeReservation,
  ui: (typeof receptionStrings)["de"],
) {
  return (
    (reservation as { agency_id?: string | null }).agency_id ||
    (reservation as { source?: string | null }).source ||
    ui.frontDeskSource
  );
}

function ReservationBar({
  reservation,
  dates,
  laneWidth,
  searchQuery,
  currency,
  balance,
  colorMode,
  onSelect,
  onContext,
  targetRoomId,
  dragState,
  startDrag,
  onLockedInteraction,
  laneGeometry,
  highlighted = false,
}: {
  reservation: FrontOfficeReservation;
  dates: string[];
  laneWidth: number;
  searchQuery: string;
  currency: string;
  balance: number;
  colorMode: ColorMode;
  onSelect: (id: string) => void;
  onContext: (ctx: ContextState) => void;
  targetRoomId: string;
  dragState: TimelineDragState | null;
  startDrag: (dragState: TimelineDragState) => void;
  onLockedInteraction: () => void;
  laneGeometry: (element: HTMLElement) => TimelineGeometry;
  highlighted?: boolean;
}) {
  const language = useAppLanguage();
  const ui = receptionStrings[language];
  const visibleStart = dates[0];
  const visibleEnd = addDays(dates[dates.length - 1], 1);
  const metrics = reservationTimelineMetrics(reservation, dates, laneWidth);
  const tone = toneFor(reservation, colorMode);
  const isLocked = Boolean(reservation.isLocked ?? reservation.folio_locked);
  const smartBadges = reservationSmartBadges(reservation, ui);
  const isTooShort = metrics.width < 75;
  const showSmartBadges = metrics.width >= 132 && smartBadges.length > 0;
  const guestName = formatGuestName(reservation.guests);
  const occupantSummary = `${reservation.adults}+${reservation.children}`;
  const allGuestNames = reservationGuestNames(reservation);
  const warningText = reservation.guests?.internal_warning || reservation.notes;
  const fallbackInitial = guestName.trim().charAt(0).toUpperCase() || "•";
  const paymentStatus = balance > 0 ? "unpaid" : paymentStatusFor(reservation);
  const spotlightActive = searchQuery.trim().length > 0;
  const spotlightMatch = reservationSpotlightMatches(reservation, searchQuery);
  const [peek, setPeek] = useState<{ x: number; y: number } | null>(null);
  const hoverTimerRef = useRef<number | null>(null);
  const scrolledIntoViewRef = useRef(false);

  function clearPeekTimer() {
    if (hoverTimerRef.current !== null) {
      window.clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
  }

  return (
    <>
    <button
      ref={(element) => {
        // Bring a just-created reservation into view once (calendar focus restore).
        if (element && highlighted && !scrolledIntoViewRef.current) {
          scrolledIntoViewRef.current = true;
          element.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      }}
      title={`${guestName} · ${ui.people}: ${occupantSummary} · ${formatHotelDateRange(reservation.check_in, reservation.check_out, language)} · ${ui.balance}: ${balanceLabel(reservation, balance, currency, ui)}${warningText ? ` · ${ui.warning}: ${warningText}` : ""}`}
      onMouseEnter={(event) => {
        // No hover on touch — a tap would arm the peek popup and never get the
        // mouseleave that dismisses it.
        if (coarsePointer()) return;
        const rect = event.currentTarget.getBoundingClientRect();
        clearPeekTimer();
        hoverTimerRef.current = window.setTimeout(
          () => setPeek({ x: rect.left + rect.width / 2, y: rect.top }),
          2000,
        );
      }}
      onMouseLeave={() => {
        clearPeekTimer();
        setPeek(null);
      }}
      onMouseDown={(event) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        if (isLocked) {
          onLockedInteraction();
          return;
        }
        if (coarsePointer()) return;
        const lane = event.currentTarget.parentElement as HTMLElement;
        startDrag({
          type: "move",
          initialDate: reservation.check_in,
          currentDate: reservation.check_in,
          currentRoomId: targetRoomId,
          startClientX: event.clientX,
          startClientY: event.clientY,
          originalReservation: reservation,
          geometry: laneGeometry(lane),
        });
        if (process.env.NODE_ENV === "development")
          performance.mark("pms-reservation-drag-start");
      }}
      onClick={(event) => {
        event.stopPropagation();
        onSelect(reservation.id);
      }}
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        onContext({
          x: event.clientX,
          y: event.clientY,
          reservationId: reservation.id,
        });
      }}
      className="absolute bottom-2 top-2 z-[2] box-border flex min-w-0 items-center gap-1 overflow-hidden rounded-lg border border-[var(--pms-border-strong)] px-2 text-left text-xs text-[var(--pms-text)] shadow-sm hover:brightness-110"
      style={{
        left: `${metrics.left + 2}px`,
        width: `${Math.max(metrics.width - 4, 12)}px`,
        background: `var(--pms-${tone}-soft)`,
        boxShadow: highlighted
          ? `inset 4px 0 0 ${paymentAccent(paymentStatus)}, 0 0 0 2px var(--pms-green), 0 0 18px var(--pms-green-soft)`
          : spotlightActive && spotlightMatch
            ? `inset 4px 0 0 ${paymentAccent(paymentStatus)}, 0 0 0 1px var(--pms-accent), 0 0 22px var(--pms-accent-soft)`
            : `inset 4px 0 0 ${paymentAccent(paymentStatus)}`,
        zIndex: highlighted ? 9 : spotlightActive && spotlightMatch ? 8 : 2,
        filter: spotlightActive && !spotlightMatch ? "grayscale(100%)" : undefined,
        opacity: spotlightActive && !spotlightMatch
          ? 0.2
          : dragState?.originalReservation?.id === reservation.id
            ? 0.35
            : reservation.status === "cancelled" ||
                reservation.status === "no_show"
              ? 0.48
              : 1,
      }}
      disabled={
        reservation.check_in >= visibleEnd ||
        reservation.check_out <= visibleStart
      }
    >
      <span
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          if (isLocked) {
            onLockedInteraction();
            return;
          }
          if (coarsePointer()) return;
          const lane = event.currentTarget.parentElement
            ?.parentElement as HTMLElement;
          startDrag({
            type: "resize-start",
            initialDate: reservation.check_in,
            currentDate: reservation.check_in,
            currentRoomId: targetRoomId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            originalReservation: reservation,
            geometry: laneGeometry(lane),
          });
        }}
        className="absolute left-0 top-0 h-full w-2 cursor-ew-resize bg-white/10"
      />
      {isTooShort ? (
        <span className="mx-auto flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-[var(--pms-card)] text-[9px] font-bold leading-none">
          {fallbackInitial}
        </span>
      ) : (
        <span className="flex min-w-0 flex-1 items-center justify-between gap-1 overflow-hidden whitespace-nowrap px-2">
          <span className="min-w-0 truncate">{guestName}</span>
          {metrics.width >= 96 ? (
            <span className="shrink-0 rounded bg-[var(--pms-card)] px-1 py-0.5 text-[10px] font-semibold tabular-nums text-[var(--pms-text-dim)]">
              {occupantSummary}
            </span>
          ) : null}
          {showSmartBadges ? (
            <span className="flex shrink-0 items-center gap-0.5" aria-hidden="true">
              {smartBadges.map((badge) => (
                <span key={badge.label} title={badge.label} className="leading-none">
                  {badge.icon}
                </span>
              ))}
            </span>
          ) : null}
        </span>
      )}
      <span
        onMouseDown={(event) => {
          if (event.button !== 0) return;
          event.stopPropagation();
          if (isLocked) {
            onLockedInteraction();
            return;
          }
          if (coarsePointer()) return;
          const lane = event.currentTarget.parentElement
            ?.parentElement as HTMLElement;
          startDrag({
            type: "resize-end",
            initialDate: addDays(reservation.check_out, -1),
            currentDate: addDays(reservation.check_out, -1),
            currentRoomId: targetRoomId,
            startClientX: event.clientX,
            startClientY: event.clientY,
            originalReservation: reservation,
            geometry: laneGeometry(lane),
          });
        }}
        className="absolute right-0 top-0 h-full w-2 cursor-ew-resize bg-white/10"
      />
    </button>
    {peek ? (
      <div
        className="pointer-events-none fixed z-[80] w-64 -translate-x-1/2 -translate-y-[calc(100%+0.75rem)] rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-3 text-xs text-[var(--pms-text)] shadow-[var(--pms-shadow)]"
        style={{ left: peek.x, top: peek.y }}
      >
        <div className="mb-2 font-semibold">{guestName}</div>
        <div className="grid gap-1 text-[var(--pms-text-dim)]">
          <span>{ui.people}: {occupantSummary} ({reservation.adults} {ui.adults.toLocaleLowerCase(ui.locale)} · {reservation.children} {ui.children.toLocaleLowerCase(ui.locale)})</span>
          <span>{ui.names}: {allGuestNames.join(", ")}</span>
          <span>{ui.totalBalance}: {balanceLabel(reservation, balance, currency, ui)}</span>
          <span>{ui.phone}: {reservation.guests?.phone ?? "—"}</span>
          <span>{ui.source}: {sourceLabel(reservation, ui)}</span>
          <span>{ui.warningNote}: {warningText ?? "—"}</span>
        </div>
      </div>
    ) : null}
    </>
  );
}

function RoomGrid({
  rooms,
  reservations,
  today,
  colorMode,
  onSelect,
  onContext,
  onNew,
}: {
  rooms: FrontOfficeRoom[];
  reservations: FrontOfficeReservation[];
  today: string;
  colorMode: ColorMode;
  onSelect: (id: string) => void;
  onContext: (ctx: ContextState) => void;
  onNew: (draft?: Partial<NonNullable<NewReservationDraft>>) => void;
}) {
  const ui = receptionStrings[useAppLanguage()];
  const byFloor = new Map<string, FrontOfficeRoom[]>();
  rooms.forEach((room) => {
    const key = room.floor == null ? ui.noFloor : ui.floor(room.floor);
    byFloor.set(key, [...(byFloor.get(key) ?? []), room]);
  });
  return (
    <div className="space-y-5">
      {Array.from(byFloor.entries()).map(([floor, floorRooms]) => (
        <div key={floor}>
          <div className="mb-2 text-sm font-semibold text-[var(--pms-text-dim)]">
            {floor}
          </div>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(158px,1fr))] gap-3">
            {floorRooms.map((room) => {
              const current = reservations.find(
                (reservation) =>
                  reservation.room_id === room.id &&
                  reservation.check_in <= today &&
                  reservation.check_out > today &&
                  activeStatuses.includes(reservation.status),
              );
              const tone = current
                ? toneFor(current, colorMode)
                : hkTone[room.housekeeping_status];
              return (
                <button
                  key={room.id}
                  onClick={() =>
                    current
                      ? onSelect(current.id)
                      : onNew({
                          roomId: room.id,
                          checkIn: today,
                          checkOut: addDays(today, 1),
                        })
                  }
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    onContext({
                      x: event.clientX,
                      y: event.clientY,
                      reservationId: current?.id,
                      roomId: room.id,
                    });
                  }}
                  className="min-h-[76px] rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] p-3 text-left hover:brightness-110"
                  style={{
                    borderLeft: `4px solid var(--pms-${tone})`,
                    background: `var(--pms-${tone}-soft)`,
                  }}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-base font-bold">{room.number}</span>
                    <span className="rounded bg-[var(--pms-card)] px-1.5 text-[9px]">
                      {room.room_categories?.code ?? "—"}
                    </span>
                  </div>
                  <div className="mt-2 truncate text-sm">
                    {current ? formatGuestName(current.guests) : ui.empty}
                  </div>
                  <div
                    className="text-[11px] font-semibold"
                    style={{ color: `var(--pms-${tone})` }}
                  >
                    {current
                      ? ui.statusLabels[current.status]
                      : ui.housekeepingLabels[room.housekeeping_status]}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}

const listColumns = [
  "room",
  "guest",
  "arrival",
  "departure",
  "nights",
  "status",
  "agency",
  "board",
  "rate",
  "adults",
  "children",
  "balance",
  "payment",
  "housekeeping",
  "source",
  "created",
  "notes",
] as const;
type ListColumn = (typeof listColumns)[number];
function ReservationList({
  reservations,
  onSelect,
  onContext,
}: {
  reservations: FrontOfficeReservation[];
  onSelect: (id: string) => void;
  onContext: (ctx: ContextState) => void;
}) {
  const ui = receptionStrings[useAppLanguage()];
  const localizedColumnLabels: Record<ListColumn, string> = {
    room: ui.room,
    guest: ui.guest,
    arrival: ui.arrival,
    departure: ui.departure,
    nights: ui.nights,
    status: ui.status,
    agency: ui.agency,
    board: ui.board,
    rate: ui.rate,
    adults: ui.adultsShort,
    children: ui.childrenShort,
    balance: ui.balance,
    payment: ui.payment,
    housekeeping: ui.housekeepingShort,
    source: ui.source,
    created: ui.created,
    notes: ui.notes,
  };
  const [managerOpen, setManagerOpen] = useState(false);
  const [visible, setVisible] = useState<ListColumn[]>(() => {
    try {
      const saved = localStorage.getItem("meinhotel_reception_cols");
      return saved ? JSON.parse(saved) : [...listColumns];
    } catch {
      return [...listColumns];
    }
  });
  const [widths, setWidths] = useState<Record<string, number>>(() => {
    try {
      return JSON.parse(
        localStorage.getItem("meinhotel_reception_col_widths") || "{}",
      );
    } catch {
      return {};
    }
  });
  function toggleColumn(column: ListColumn) {
    const next = visible.includes(column)
      ? visible.filter((item) => item !== column)
      : [...visible, column];
    setVisible(next);
    localStorage.setItem("meinhotel_reception_cols", JSON.stringify(next));
  }
  function setWidth(column: ListColumn, width: number) {
    const next = { ...widths, [column]: width };
    setWidths(next);
    localStorage.setItem(
      "meinhotel_reception_col_widths",
      JSON.stringify(next),
    );
  }
  const template = visible
    .map((column) => `${widths[column] ?? defaultWidth(column)}px`)
    .join(" ");
  return (
    <div className="space-y-2">
      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setManagerOpen((value) => !value)}
          className="rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 py-1.5 text-sm"
        >
          {ui.columns}
        </button>
      </div>
      {managerOpen ? (
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] p-3 text-sm md:grid-cols-4">
          {listColumns.map((column) => (
            <label key={column} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={visible.includes(column)}
                onChange={() => toggleColumn(column)}
              />
              {localizedColumnLabels[column]}
            </label>
          ))}
        </div>
      ) : null}
      <div className="overflow-auto rounded-2xl border border-[var(--pms-border)]">
        <div className="min-w-max">
          <div
            className="grid bg-[var(--pms-card)] text-xs font-semibold text-[var(--pms-text-dim)]"
            style={{ gridTemplateColumns: template }}
          >
            {visible.map((column) => (
              <div key={column} className="group relative p-3">
                {localizedColumnLabels[column]}
                <input
                  aria-label={`${localizedColumnLabels[column]} width`}
                  type="range"
                  min={70}
                  max={260}
                  value={widths[column] ?? defaultWidth(column)}
                  onChange={(event) =>
                    setWidth(column, Number(event.target.value))
                  }
                  className="absolute bottom-0 left-1 hidden w-[calc(100%-0.5rem)] group-hover:block"
                />
              </div>
            ))}
          </div>
          {reservations.map((reservation) => (
            <button
              key={reservation.id}
              onClick={(event) => {
                event.stopPropagation();
                onSelect(reservation.id);
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onContext({
                  x: event.clientX,
                  y: event.clientY,
                  reservationId: reservation.id,
                });
              }}
              className="grid w-full border-t border-[var(--pms-border)] bg-[var(--pms-card2)] text-left text-sm hover:bg-[var(--pms-card)]"
              style={{ gridTemplateColumns: template }}
            >
              {visible.map((column) => (
                <div key={column} className="truncate p-3">
                  {cellValue(reservation, column, ui)}
                </div>
              ))}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
function defaultWidth(column: ListColumn) {
  return column === "guest" || column === "notes"
    ? 180
    : column === "status" || column === "housekeeping"
      ? 130
      : 105;
}
function cellValue(
  reservation: FrontOfficeReservation,
  column: ListColumn,
  ui: (typeof receptionStrings)["de"],
) {
  if (column === "room") return reservation.rooms?.number ?? "—";
  if (column === "guest") return formatGuestName(reservation.guests);
  if (column === "arrival") return reservation.check_in;
  if (column === "departure") return reservation.check_out;
  if (column === "nights")
    return String(
      Math.max(1, diffDays(reservation.check_in, reservation.check_out)),
    );
  if (column === "status") return ui.statusLabels[reservation.status];
  if (column === "adults") return String(reservation.adults);
  if (column === "children") return String(reservation.children);
  if (column === "housekeeping")
    return reservation.rooms?.housekeeping_status
      ? ui.housekeepingLabels[reservation.rooms.housekeeping_status]
      : "—";
  if (column === "notes") return reservation.notes ?? "—";
  return "—";
}

function ContextMenu({
  ctx,
  reservation,
  hotelId,
  today,
  onClose,
  onNew,
  onShowDay,
}: {
  ctx: NonNullable<ContextState>;
  reservation: FrontOfficeReservation | null | undefined;
  hotelId: string;
  today: string;
  onClose: () => void;
  onNew: (draft?: Partial<NonNullable<NewReservationDraft>>) => void;
  onShowDay: (kind: "arrivals" | "departures", date: string) => void;
}) {
  const language = useAppLanguage();
  const ui = receptionStrings[language];
  const left = Math.min(ctx.x, window.innerWidth - 276);
  const top = Math.max(8, Math.min(ctx.y, window.innerHeight - 460));
  return (
    <>
      <button
        aria-label={ui.closeMenu}
        className="fixed inset-0 z-[59] cursor-default"
        type="button"
        onClick={onClose}
      />
      <div
        className="fixed z-[60] max-h-[70vh] min-w-60 overflow-y-auto rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-panel)] p-2 text-sm shadow-[var(--pms-shadow)]"
        style={{ left, top }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-3 py-2 text-xs font-semibold text-[var(--pms-text-dim)]">
          {reservation
            ? `${reservation.rooms?.number ?? "—"} · ${formatGuestName(reservation.guests)}`
            : `${ui.roomActions}${ctx.date ? ` · ${formatHotelDate(ctx.date, language)}` : ""}`}
        </div>
        {reservation ? (
          // Reservation bar → the SHARED command registry (same list as the
          // Reservations Center; no reception-only copy of the rules).
          <ReceptionReservationCommands
            reservation={reservation}
            hotelId={hotelId}
            today={today}
            onAction={onClose}
          />
        ) : (
          <>
            <CtxBtn
              glyph="＋"
              onClick={() => {
                onNew({
                  roomId: ctx.roomId,
                  checkIn: ctx.date,
                  checkOut: ctx.date ? addDays(ctx.date, 1) : undefined,
                });
                onClose();
              }}
            >
              {ui.newReservation}
            </CtxBtn>
            <CtxBtn
              glyph="→"
              onClick={() => {
                // Walk-in: today + this room through the SAME safe reservation
                // workspace (its "Kaydet + Check-in" appears for today+room).
                onNew({ roomId: ctx.roomId, checkIn: today, checkOut: addDays(today, 1) });
                onClose();
              }}
            >
              {ui.walkInToday}
            </CtxBtn>
            {ctx.date ? (
              <>
                <hr className="my-1 border-[var(--pms-border)]" />
                <CtxBtn glyph="▾" onClick={() => { onShowDay("arrivals", ctx.date!); onClose(); }}>
                  {ui.showArrivalsOnDate}
                </CtxBtn>
                <CtxBtn glyph="▴" onClick={() => { onShowDay("departures", ctx.date!); onClose(); }}>
                  {ui.showDeparturesOnDate}
                </CtxBtn>
              </>
            ) : null}
            <hr className="my-1 border-[var(--pms-border)]" />
            <div className="px-3 pb-0.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-[var(--pms-text-faint)]">
              {ui.housekeeping}
            </div>
            {(
              [
                ["clean", ui.markClean, "✦"],
                ["dirty", ui.markDirty, "▨"],
                ["inspected", ui.markInspected, "✓"],
                ["out_of_order", ui.markOutOfOrder, "⊘"],
              ] as const
            ).map(([status, label, glyph]) => (
              <form
                key={status}
                action={async (formData) => {
                  onClose();
                  await updateRoomHousekeepingStatusAction(formData);
                }}
              >
                <input type="hidden" name="id" value={ctx.roomId ?? ""} />
                <input type="hidden" name="hotel_id" value={hotelId} />
                <input type="hidden" name="housekeeping_status" value={status} />
                <button
                  type="submit"
                  className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-[var(--pms-card)]"
                >
                  <span className="w-4 text-center text-[var(--pms-text-dim)]">{glyph}</span>
                  {label}
                </button>
              </form>
            ))}
            <hr className="my-1 border-[var(--pms-border)]" />
            <CtxLink href={ctx.roomId ? `/rooms/${ctx.roomId}` : "/rooms"} onClose={onClose}>{ui.roomDetails}</CtxLink>
            <CtxLink href="/rooms/available" onClose={onClose}>{ui.availability}</CtxLink>
            <CtxLink href="/room-rack" onClose={onClose}>{ui.openRoomRack}</CtxLink>
          </>
        )}
      </div>
    </>
  );
}

// Bridges the reception reservation snapshot into the shared command list.
function ReceptionReservationCommands({
  reservation,
  hotelId,
  today,
  onAction,
}: {
  reservation: FrontOfficeReservation;
  hotelId: string;
  today: string;
  onAction: () => void;
}) {
  const router = useRouter();
  const runtime = useReservationCommandRuntime({ onMutated: () => router.refresh() });
  const currentUserRole = useCurrentRole();
  const ctx = useMemo(
    () => ({
      hotelId,
      reservationIds: [reservation.id],
      reservations: [
        toReservationCommandSnapshot({
          id: reservation.id,
          status: reservation.status,
          checkIn: reservation.check_in,
          checkOut: reservation.check_out,
          roomId: reservation.room_id,
          roomNumber: reservation.rooms?.number ?? null,
          guestName: formatGuestName(reservation.guests),
          email: reservation.guests?.email ?? null,
          phone: reservation.guests?.phone ?? null,
          folioLocked: Boolean(reservation.isLocked ?? reservation.folio_locked),
        }),
      ],
      surface: "reception-calendar" as const,
      currentUserRole,
      today,
    }),
    [reservation, hotelId, today, currentUserRole],
  );
  return <ReservationCommandList ctx={ctx} runtime={runtime} onAction={onAction} />;
}

function CtxBtn({
  glyph,
  onClick,
  children,
}: {
  glyph: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left hover:bg-[var(--pms-card)]"
    >
      <span className="w-4 text-center text-[var(--pms-text-dim)]">{glyph}</span>
      {children}
    </button>
  );
}

function CtxLink({
  href,
  onClose,
  children,
}: {
  href: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      onClick={onClose}
      className="flex w-full items-center rounded-lg px-3 py-2 hover:bg-[var(--pms-card)]"
    >
      {children}
    </Link>
  );
}

function PmsDatePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const ui = receptionStrings[useAppLanguage()];
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(value);
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((next) => !next)}
        className="rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 py-1.5 text-sm"
      >
        {value}
      </button>
      {open ? (
        <div className="absolute z-30 mt-2 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-panel)] p-3 shadow-xl">
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="YYYY-MM-DD"
            className="h-10 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
          />
          <div className="mt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg border border-[var(--pms-border)] px-3 py-1 text-sm"
            >
              {ui.cancel}
            </button>
            <button
              type="button"
              onClick={() => {
                if (/^\d{4}-\d{2}-\d{2}$/.test(draft)) onChange(draft);
                setOpen(false);
              }}
              className="rounded-lg bg-[var(--pms-accent-fill)] px-3 py-1 text-sm font-semibold text-white"
            >
              {ui.apply}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function NewReservationWorkspace({
  draft,
  rooms,
  guests,
  reservations,
  hotelId,
  today,
  offline,
  onClose,
  onCreated,
  guestReq = EMPTY_GUEST_REQUIREMENTS,
  defaultAdults = 1,
}: {
  draft: NonNullable<NewReservationDraft>;
  rooms: FrontOfficeRoom[];
  guests: FrontOfficeGuest[];
  reservations: FrontOfficeReservation[];
  hotelId: string;
  today: string;
  offline: boolean;
  onClose: () => void;
  onCreated: (reservation: FrontOfficeReservation, message: string) => void;
  guestReq?: GuestRequirements;
  defaultAdults?: number;
}) {
  const language = useAppLanguage();
  const ui = receptionStrings[language];
  const [state, action, pending] = useActionState(createReceptionReservation, {
    ok: false,
  } as {
    ok: boolean;
    error?: string;
    code?: string;
    reservationId?: string;
    primaryGuestId?: string;
    finalStatus?: string;
    checkInWarning?: string;
    priceWarning?: string;
  });
  // ONE controlled draft object — every field stays mounted for the whole
  // dialog lifetime, so no value can silently revert (the old tab layout
  // unmounted panels and lost edits, and dropped the guest id entirely when
  // submitting from another tab).
  const [guest, setGuest] = useState<SelectedGuest | null>(null);
  const [form, setForm] = useState(() => ({
    roomId: draft.roomId ?? "",
    status: "confirmed",
    checkIn: draft.checkIn,
    checkOut: draft.checkOut,
    adults: String(defaultAdults),
    children: "0",
  }));
  const [fieldErrors, setFieldErrors] = useState<DraftError[]>([]);
  const [moreOpen, setMoreOpen] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const comboRef = useRef<GuestPickerHandle>(null);
  const checkInRef = useRef<HTMLInputElement>(null);
  const checkOutRef = useRef<HTMLInputElement>(null);
  const roomRef = useRef<HTMLSelectElement>(null);
  const adultsRef = useRef<HTMLInputElement>(null);
  const childrenRef = useRef<HTMLInputElement>(null);
  const reportedRef = useRef<string | null>(null);

  useEffect(() => {
    comboRef.current?.focus();
  }, []);

  const adultsCount = Number.parseInt(form.adults, 10);
  const childrenCount = Number.parseInt(form.children, 10);
  // Live occupant entries (per-slot kind + derived child age) for the price preview.
  const [occupantEntries, setOccupantEntries] = useState<OccupantPayloadEntry[]>([]);
  // The total the operator was SHOWN, echoed back so the server can reject a
  // commit whose recomputation diverges (never a source of truth for money).
  const [previewedTotalCents, setPreviewedTotalCents] = useState<number | null>(null);
  // Adult 1 stay nationality, lifted out of the picker so the PREVIEW prices with
  // exactly the value the form submits as `primary_nationality`.
  const [primaryNationality, setPrimaryNationality] = useState<string | null>(null);
  const nights = nightsBetween(form.checkIn, form.checkOut);
  const selectedRoom = rooms.find((room) => room.id === form.roomId) ?? null;
  const roomCapacity = selectedRoom?.room_categories?.max_occupancy ?? null;
  // Canonical availability (#16): the ONLY rooms offered are selectable ones for
  // the CURRENT dates. Recomputes whenever the dates change (via the memo deps),
  // so a stale room list can never survive a date edit. The DB exclusion
  // constraint remains the final concurrency guard at insert time.
  const roomStrings = referenceStrings(language).rooms;
  const roomBlocks = useMemo<StayBlock[]>(
    () =>
      reservations.map((reservation) => ({
        reservation_id: reservation.id,
        room_id: reservation.room_id,
        status: reservation.status,
        source: "reservation" as const,
        check_in: reservation.check_in,
        check_out: reservation.check_out,
      })),
    [reservations],
  );
  // Server-reloaded availability after a save-time race (null = use the local
  // client preview computed from the preloaded reservations).
  const [serverAvailability, setServerAvailability] = useState<AvailableRoomOption[] | null>(null);
  const localRoomOptions = useMemo(
    () =>
      buildAvailableRoomOptions(rooms, roomBlocks, {
        from: form.checkIn,
        to: form.checkOut,
        adults: Number.isFinite(adultsCount) ? adultsCount : null,
        children: Number.isFinite(childrenCount) ? childrenCount : null,
      }),
    [rooms, roomBlocks, form.checkIn, form.checkOut, adultsCount, childrenCount],
  );
  const roomOptions = serverAvailability ?? localRoomOptions;
  const selectableRooms = useMemo(() => selectableRoomOptions(roomOptions), [roomOptions]);
  // The chosen room's real state (not always "occupied") — drives the label.
  const chosenState: RoomAvailabilityState | null = form.roomId
    ? roomOptions.find((room) => room.id === form.roomId)?.state ?? null
    : null;
  const chosenRoomUnavailable = Boolean(chosenState && chosenState !== "available");
  const chosenRoom = rooms.find((room) => room.id === form.roomId) ?? null;

  function roomStateLabel(state: RoomAvailabilityState): string {
    switch (state) {
      case "occupied": return roomStrings.occupied;
      case "out_of_order": return roomStrings.outOfOrder;
      case "maintenance_block": return roomStrings.maintenanceBlock;
      case "not_inspected": return roomStrings.notInspected;
      case "inactive": return roomStrings.inactive;
      case "wrong_type": return roomStrings.wrongType;
      case "adult_capacity": return roomStrings.adultCapacity;
      case "child_capacity": return roomStrings.childCapacity;
      case "total_capacity": return roomStrings.totalCapacity;
      case "below_min": return roomStrings.belowMin;
      case "dates_required": return roomStrings.datesRequired;
      case "invalid_date_range": return roomStrings.invalidDates;
      default: return roomStrings.unavailable;
    }
  }

  // Fresh inputs → drop any server-reloaded list and recompute locally; a new
  // race will refetch. (Preserves every other unsaved form field.)
  useEffect(() => {
    setServerAvailability(null);
  }, [form.checkIn, form.checkOut, adultsCount, childrenCount]);

  // Real race recovery (#16 Part 5): on a save-time room_unavailable conflict,
  // reload the AUTHORITATIVE availability from the server and replace the list —
  // the newly-occupied room drops out of alternatives for real.
  useEffect(() => {
    if (state.ok || state.code !== "room_unavailable") return;
    let alive = true;
    void loadAvailableRooms({
      from: form.checkIn,
      to: form.checkOut,
      adults: Number.isFinite(adultsCount) ? adultsCount : null,
      children: Number.isFinite(childrenCount) ? childrenCount : null,
    }).then((result) => {
      if (alive && result.ok) setServerAvailability(result.options);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  // Preview only — the visible reservation window may be partial; the database
  // exclusion constraint stays authoritative at insert time.
  const conflicts = useMemo(
    () =>
      form.roomId
        ? findRoomConflicts(reservations, form.roomId, form.checkIn, form.checkOut)
        : [],
    [reservations, form.roomId, form.checkIn, form.checkOut],
  );
  // Alternatives come from the SAME canonical selectable set as the dropdown, so
  // a suggested "free" room can never be one that was already occupied.
  const freeAlternatives = useMemo(() => {
    const selectableIds = new Set(selectableRooms.map((room) => room.id));
    return rooms.filter((room) => selectableIds.has(room.id)).slice(0, 8);
  }, [rooms, selectableRooms]);

  function setField<K extends keyof typeof form>(key: K, value: string) {
    setForm((current) => {
      const next = { ...current, [key]: value };
      // Changing check-in keeps the stay at least one night (check-out exclusive).
      if (key === "checkIn" && nightsBetween(value, current.checkOut) < 1) {
        next.checkOut = addDays(value, 1);
      }
      return next;
    });
  }

  function errorFor(field: DraftError["field"]) {
    return translateActionMessage(fieldErrors.find((entry) => entry.field === field)?.message, language) ?? null;
  }

  function focusField(field: DraftError["field"]) {
    if (field === "guest") comboRef.current?.focus();
    else if (field === "check_in") checkInRef.current?.focus();
    else if (field === "check_out") checkOutRef.current?.focus();
    else if (field === "room") roomRef.current?.focus();
    else if (field === "adults") adultsRef.current?.focus();
    else if (field === "children") childrenRef.current?.focus();
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (pending) {
      event.preventDefault(); // double-submit guard (repeat Enter / double click)
      return;
    }
    const errors = validateReservationDraft({
      hotelId,
      guest,
      roomId: form.roomId || null,
      checkIn: form.checkIn,
      checkOut: form.checkOut,
      adults: adultsCount,
      children: childrenCount,
      roomCapacity,
    });
    if (errors.length) {
      event.preventDefault();
      setFieldErrors(errors);
      focusField(errors[0].field);
      return;
    }
    setFieldErrors([]);
  }

  // Confirmed server success → report the real ids upward exactly once. The
  // dialog closes ONLY here — never on a timer, never before the server said ok.
  useEffect(() => {
    if (!state.ok || !state.reservationId || !guest) return;
    if (reportedRef.current === state.reservationId) return;
    reportedRef.current = state.reservationId;
    const status = (state.finalStatus ?? form.status) as ReservationStatus;
    const optimistic: FrontOfficeReservation = {
      id: state.reservationId,
      room_id: form.roomId || null,
      primary_guest_id: state.primaryGuestId ?? guest.id,
      status,
      check_in: form.checkIn,
      check_out: form.checkOut,
      adults: Number.isInteger(adultsCount) ? adultsCount : 1,
      children: Number.isInteger(childrenCount) ? childrenCount : 0,
      notes: null,
      rooms: selectedRoom
        ? {
            id: selectedRoom.id,
            number: selectedRoom.number,
            housekeeping_status: selectedRoom.housekeeping_status,
            room_categories: selectedRoom.room_categories
              ? {
                  code: selectedRoom.room_categories.code,
                  name: selectedRoom.room_categories.name,
                }
              : null,
          }
        : null,
      guests: {
        id: guest.id,
        first_name: guest.firstName,
        last_name: guest.lastName,
        email: guest.email,
        phone: guest.phone,
      },
      reservation_guests: [],
    };
    const message = state.checkInWarning
      ? ui.checkInFailed(guest.displayName, state.checkInWarning)
      : state.priceWarning ?? ui.createdReservation(guest.displayName);
    onCreated(optimistic, message);
  }, [state, guest, form, adultsCount, childrenCount, selectedRoom, onCreated, ui]);

  function onDialogKeyDown(event: React.KeyboardEvent) {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter") {
      event.preventDefault();
      formRef.current?.requestSubmit();
      return;
    }
    if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "g") {
      event.preventDefault();
      comboRef.current?.openCreate();
      return;
    }
    if (event.key === "Escape") onClose(); // combobox stops propagation first when its list is open
  }

  const showRoomConflict = conflicts.length > 0 && blockingStatuses.includes(form.status as ReservationStatus);
  const roomWasTaken = !state.ok && state.code === "room_unavailable";
  const summaryErrors = fieldErrors.length > 1 ? fieldErrors : [];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-3 max-sm:p-0"
      onKeyDown={onDialogKeyDown}
    >
      <section className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--pms-border)] bg-[var(--pms-panel)] shadow-[var(--pms-shadow)] max-sm:h-dvh max-sm:max-h-none max-sm:rounded-none">
        <header className="flex items-start justify-between border-b border-[var(--pms-border)] p-4">
          <div>
            <p className="text-xs uppercase tracking-[0.16em] text-[var(--pms-text-faint)]">
              {ui.newReservation}
            </p>
            <h2 className="text-xl font-bold">
              {selectedRoom ? `${ui.room} ${selectedRoom.number}` : ui.newReservation}
              <span className="ml-2 text-sm font-normal text-[var(--pms-text-dim)]">
                {formatHotelDateRange(form.checkIn, form.checkOut, language)}{nights > 0 ? ` · ${nights} ${nights === 1 ? ui.night : ui.nights}` : ""}
              </span>
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={ui.close}
            className="rounded-lg border border-[var(--pms-border)] px-2 py-1"
          >
            ✕
          </button>
        </header>
        <form ref={formRef} action={action} onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          {/* primary_guest_id is rendered by PrimaryGuestPicker (Adult 1). */}
          <input type="hidden" name="status" value={form.status} />
          <div className="min-h-0 flex-1 overflow-y-auto p-4">
            <div className="grid gap-3">
              <div>
                <span className="mb-1 block text-sm font-medium">{ui.guestAdultOne}</span>
                <PrimaryGuestPicker
                  ref={comboRef}
                  hotelId={hotelId}
                  initialGuests={guests as never}
                  value={guest}
                  onChange={(next) => {
                    setGuest(next);
                    if (next) setFieldErrors((errors) => errors.filter((e) => e.field !== "guest"));
                  }}
                  adapters={defaultGuestPickerAdapters}
                  guestReq={guestReq}
                  error={errorFor("guest")}
                  onCommitted={() => checkInRef.current?.focus()}
                  onNationalityChange={setPrimaryNationality}
                />
              </div>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <label className="text-sm">
                  <span className="mb-1 block font-medium">{ui.arrival}</span>
                  <input
                    ref={checkInRef}
                    type="date"
                    name="check_in"
                    required
                    value={form.checkIn}
                    onChange={(event) => setField("checkIn", event.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
                  />
                  {errorFor("check_in") ? (
                    <span className="mt-1 block text-xs text-[var(--pms-red)]">{errorFor("check_in")}</span>
                  ) : null}
                </label>
                <label className="text-sm">
                  <span className="mb-1 block font-medium">{ui.departure}</span>
                  <input
                    ref={checkOutRef}
                    type="date"
                    name="check_out"
                    required
                    min={addDays(form.checkIn, 1)}
                    value={form.checkOut}
                    onChange={(event) => setField("checkOut", event.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
                  />
                  {errorFor("check_out") ? (
                    <span className="mt-1 block text-xs text-[var(--pms-red)]">{errorFor("check_out")}</span>
                  ) : null}
                </label>
                <label className="text-sm">
                  <span className="mb-1 block font-medium">{ui.adults}</span>
                  <input
                    ref={adultsRef}
                    type="number"
                    name="adults"
                    required
                    min={1}
                    value={form.adults}
                    onChange={(event) => setField("adults", event.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
                  />
                  {errorFor("adults") ? (
                    <span className="mt-1 block text-xs text-[var(--pms-red)]">{errorFor("adults")}</span>
                  ) : null}
                </label>
                <label className="text-sm">
                  <span className="mb-1 block font-medium">{ui.children}</span>
                  <input
                    ref={childrenRef}
                    type="number"
                    name="children"
                    required
                    min={0}
                    value={form.children}
                    onChange={(event) => setField("children", event.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
                  />
                  {errorFor("children") ? (
                    <span className="mt-1 block text-xs text-[var(--pms-red)]">{errorFor("children")}</span>
                  ) : null}
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-sm">
                  <span className="mb-1 block font-medium">{ui.room}</span>
                  <select
                    ref={roomRef}
                    name="room_id"
                    value={form.roomId}
                    onChange={(event) => setField("roomId", event.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
                  >
                    <option value="">{roomStrings.noRoom}</option>
                    {/* Only selectable rooms for the chosen dates are offered. */}
                    {selectableRooms.map((room) => (
                      <option key={room.id} value={room.id}>
                        {room.number} · {room.roomTypeCode ?? "—"}
                      </option>
                    ))}
                    {/* A previously-chosen room that is now unavailable stays
                        visible (flagged) so the value never silently disappears. */}
                    {chosenRoomUnavailable && chosenRoom ? (
                      <option value={chosenRoom.id}>
                        {chosenRoom.number} · {chosenRoom.room_categories?.code ?? "—"} · {chosenState ? roomStateLabel(chosenState) : roomStrings.unavailable}
                      </option>
                    ) : null}
                  </select>
                  {selectableRooms.length === 0 && !chosenRoomUnavailable ? (
                    <span className="mt-1 block text-xs text-[var(--pms-amber)]">{roomStrings.emptyState}</span>
                  ) : null}
                  {chosenRoomUnavailable ? (
                    <span className="mt-1 block text-xs text-[var(--pms-red)]">{roomStrings.selectedUnavailable}</span>
                  ) : null}
                  {roomCapacity ? (
                    <span className="mt-1 block text-xs text-[var(--pms-text-dim)]">
                      {ui.capacity(roomCapacity)}
                    </span>
                  ) : null}
                </label>
                <label className="text-sm">
                  <span className="mb-1 block font-medium">{ui.status}</span>
                  <select
                    value={form.status}
                    onChange={(event) => setField("status", event.target.value)}
                    className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
                  >
                    <option value="confirmed">{ui.confirmed}</option>
                    <option value="inquiry">{ui.inquiry}</option>
                  </select>
                </label>
              </div>
              {showRoomConflict && !roomWasTaken ? (
                <div className="rounded-xl border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] p-3 text-sm">
                  <p className="font-semibold text-[var(--pms-amber)]">
                    {ui.selectedRoomUnavailable}
                  </p>
                  <FreeRoomChips rooms={freeAlternatives} onPick={(id) => setField("roomId", id)} />
                </div>
              ) : null}
              {/* Occupancy-first accompanying guests — ALWAYS visible after the
                  occupancy is chosen (never hidden under "more"). Every slot is a
                  real searchable GuestPicker (search/select/create/edit/full-card)
                  with ISO nationality + child DOB; the committed value is the
                  strict `occupants` JSON payload the server parses. */}
              <ReservationOccupants
                hotelId={hotelId}
                checkIn={form.checkIn}
                adults={adultsCount}
                childrenCount={childrenCount}
                adapters={defaultGuestPickerAdapters}
                initialGuests={guests as never}
                onOccupancyChange={(a, c) => {
                  // A gated occupancy reduction reverts/commits the counts here so
                  // the number inputs and the occupant slots never disagree.
                  setForm((current) => ({ ...current, adults: String(a), children: String(c) }));
                }}
                onOccupantsChange={setOccupantEntries}
              />
              {/* Authoritative price preview: the SERVER resolves the room type,
                  reloads the commercial configuration and runs the resolver. The
                  quick form never computes or submits money. */}
              {form.checkIn && form.checkOut && form.checkOut > form.checkIn ? (
                <PricingPreview
                  previewAction={previewReservationPricing}
                  intent={buildQuickCreatePreviewIntent({
                    checkIn: form.checkIn,
                    checkOut: form.checkOut,
                    roomId: form.roomId || null,
                    adults: Number.isFinite(adultsCount) ? adultsCount : 1,
                    children: Number.isFinite(childrenCount) ? childrenCount : 0,
                    occupantEntries,
                    primaryNationality,
                  })}
                  onResult={(result) =>
                    setPreviewedTotalCents(result.ok && result.preview.available ? result.preview.totalLocalCents : null)
                  }
                />
              ) : null}
              <input type="hidden" name="previewed_total_cents" value={previewedTotalCents == null ? "" : String(previewedTotalCents)} />
              <label className="text-sm">
                <span className="mb-1 block font-medium">{ui.manualDailyRate}</span>
                <input
                  name="manual_daily_price"
                  inputMode="decimal"
                  placeholder={ui.manualDailyRatePlaceholder}
                  className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3"
                />
              </label>
              <button
                type="button"
                onClick={() => setMoreOpen((open) => !open)}
                className="justify-self-start text-xs font-semibold text-[var(--pms-accent)]"
                aria-expanded={moreOpen}
              >
                {moreOpen ? "▾" : "▸"} {ui.note}
              </button>
              {/* CSS-hidden (NOT unmounted): collapsed fields keep their values
                  and still submit — unmounting was the original data-loss bug. */}
              <div className={moreOpen ? "grid gap-2" : "hidden"}>
                <textarea
                  name="notes"
                  placeholder={ui.note}
                  className="min-h-20 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] p-3 text-sm"
                />
              </div>
              {offline ? (
                <p className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-3 text-sm text-[var(--pms-red)]">
                  {ui.offlineWritesDisabled}
                </p>
              ) : null}
              {roomWasTaken ? (
                <div className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-3 text-sm">
                  {/* Race condition (#16.9): a safe, translated message + a list
                      refreshed from the canonical selectable set. */}
                  <p className="font-semibold text-[var(--pms-red)]">{roomStrings.roomTaken}</p>
                  <FreeRoomChips rooms={freeAlternatives} onPick={(id) => setField("roomId", id)} />
                </div>
              ) : state.error && !state.ok ? (
                <p className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-3 text-sm text-[var(--pms-red)]">
                  {translateActionMessage(state.error, language)}
                </p>
              ) : null}
            </div>
          </div>
          <footer className="shrink-0 border-t border-[var(--pms-border)] bg-[var(--pms-panel)] p-3">
            {summaryErrors.length ? (
              <ul className="mb-2 rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-2 text-xs text-[var(--pms-red)]">
                {summaryErrors.map((entry) => (
                  <li key={entry.field}>• {translateActionMessage(entry.message, language)}</li>
                ))}
              </ul>
            ) : null}
            <div className="flex items-center justify-end gap-2">
              <span className="mr-auto hidden text-[11px] text-[var(--pms-text-faint)] sm:block">
                {ui.keyboardHint}
              </span>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[var(--pms-border)] px-4 py-2"
              >
                {ui.cancel}
              </button>
              {form.roomId && form.checkIn === today ? (
                <button
                  type="submit"
                  name="then_check_in"
                  value="1"
                  disabled={offline || pending}
                  className="rounded-lg border border-[var(--pms-accent)] px-4 py-2 font-semibold text-[var(--pms-accent)] disabled:opacity-50"
                >
                  {ui.saveCheckIn}
                </button>
              ) : null}
              <button
                type="submit"
                disabled={offline || pending}
                className="rounded-lg bg-[var(--pms-accent-fill)] px-5 py-2 font-semibold text-white disabled:opacity-50"
              >
                {pending ? ui.saving : ui.saveReservation}
              </button>
            </div>
          </footer>
        </form>
      </section>
    </div>
  );
}

function FreeRoomChips({
  rooms,
  onPick,
}: {
  rooms: FrontOfficeRoom[];
  onPick: (roomId: string) => void;
}) {
  const ui = receptionStrings[useAppLanguage()];
  if (!rooms.length)
    return (
      <p className="mt-1 text-xs text-[var(--pms-text-dim)]">
        {ui.noFreeRooms}
      </p>
    );
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      <span className="py-1 text-xs text-[var(--pms-text-dim)]">{ui.freeRooms}</span>
      {rooms.map((room) => (
        <button
          key={room.id}
          type="button"
          onClick={() => onPick(room.id)}
          className="rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)] px-2 py-1 text-xs font-semibold hover:bg-[var(--pms-card)]"
        >
          {room.number} · {room.room_categories?.code ?? "—"}
        </button>
      ))}
    </div>
  );
}

function Segment<T extends string>({
  value,
  setValue,
  options,
}: {
  value: T;
  setValue: (value: T) => void;
  options: readonly (readonly [T, string])[];
}) {
  return (
    <div className="flex gap-1 rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] p-1">
      {options.map(([key, label]) => (
        <button
          key={key}
          onClick={() => setValue(key)}
          className={cn(
            "rounded-lg px-3 py-1.5 text-xs font-semibold",
            value === key
              ? "bg-[var(--pms-accent-fill)] text-white"
              : "text-[var(--pms-text-dim)]",
          )}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
function Legend({ label, tone }: { label: string; tone: string }) {
  return (
    <div className="flex items-center gap-2.5 px-2 py-1 text-xs text-[var(--pms-text-dim)]">
      <span
        className="h-3.5 w-3.5 rounded"
        style={{
          background: `var(--pms-${tone}-soft)`,
          boxShadow: `inset 3px 0 0 var(--pms-${tone})`,
        }}
      />
      {label}
    </div>
  );
}
function HkCount({
  status,
  rooms,
  label,
}: {
  status: HousekeepingStatus;
  rooms: FrontOfficeRoom[];
  label: string;
}) {
  const tone = hkTone[status];
  return (
    <div
      className="rounded-lg py-1.5 font-bold"
      style={{
        background: `var(--pms-${tone}-soft)`,
        color: `var(--pms-${tone})`,
      }}
    >
      {rooms.filter((room) => room.housekeeping_status === status).length}
      <br />
      {label.split(" ")[0]}
    </div>
  );
}
function toneFor(reservation: FrontOfficeReservation, colorMode: ColorMode) {
  if (colorMode === "housekeeping")
    return hkTone[reservation.rooms?.housekeeping_status ?? "clean"];
  if (colorMode === "guest")
    return reservation.guests?.vip
      ? "purple"
      : reservation.guests?.blacklist
        ? "red"
        : "blue";
  return statusTone[reservation.status];
}
function groupByRoom(reservations: FrontOfficeReservation[]) {
  const map = new Map<string, FrontOfficeReservation[]>();
  reservations.forEach((reservation) => {
    if (!reservation.room_id) return;
    map.set(reservation.room_id, [
      ...(map.get(reservation.room_id) ?? []),
      reservation,
    ]);
  });
  return map;
}
function matchesFilter(
  reservation: FrontOfficeReservation,
  filter: FilterKey,
  today: string,
  tomorrow: string,
  weekEnd: string,
) {
  if (filter === "all") return true;
  if (filter === "today")
    return reservation.check_in <= today && reservation.check_out > today;
  if (filter === "tomorrow") return reservation.check_in === tomorrow;
  if (filter === "week")
    return reservation.check_in >= today && reservation.check_in <= weekEnd;
  if (filter === "in_house") return reservation.status === "checked_in";
  if (filter === "arrivals") return reservation.status === "confirmed" && reservation.check_in === today;
  if (filter === "departures")
    return (
      blockingStatuses.includes(reservation.status) &&
      reservation.check_out === today
    );
  if (filter === "vip") return Boolean(reservation.guests?.vip);
  if (filter === "cancelled") return reservation.status === "cancelled";
  if (filter === "no_show") return reservation.status === "no_show";
  if (filter === "checked_out") return reservation.status === "checked_out";
  if (["free", "dirty", "out_of_order"].includes(filter)) return true;
  return true;
}
function filteredCount(
  reservations: FrontOfficeReservation[],
  filter: FilterKey,
  today: string,
  tomorrow: string,
  weekEnd: string,
) {
  return reservations.filter((reservation) =>
    matchesFilter(reservation, filter, today, tomorrow, weekEnd),
  ).length;
}
function matchesSearch(
  reservation: FrontOfficeReservation,
  search: string,
  locale: string,
) {
  const q = search.trim().toLocaleLowerCase(locale);
  if (!q) return true;
  return [
    formatGuestName(reservation.guests),
    reservation.rooms?.number,
    reservation.check_in,
    reservation.check_out,
    reservation.guests?.email,
    reservation.guests?.phone,
  ]
    .filter(Boolean)
    .join(" ")
    .toLocaleLowerCase(locale)
    .includes(q);
}
function addMonths(date: string, months: number) {
  const next = new Date(`${date}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + months);
  return next.toISOString().slice(0, 10);
}
function monthLabel(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}
function clampIndex(index: number, length: number) {
  return Math.max(0, Math.min(length - 1, index));
}
function dateIndex(dates: string[], date: string) {
  const index = dates.indexOf(date);
  return index >= 0
    ? index
    : clampIndex(diffDays(dates[0], date), dates.length);
}
function diffDays(start: string, end: string) {
  return Math.round(
    (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) /
      86400000,
  );
}
function weekday(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { weekday: "short", timeZone: "UTC" }).format(
    new Date(`${date}T00:00:00Z`),
  );
}
function formatGuestName(
  guest: FrontOfficeReservation["guests"] | FrontOfficeGuest | null | undefined,
) {
  const first = guest?.first_name?.trim() ?? "";
  const last = guest?.last_name?.trim() ?? "";
  return `${first} ${last}`.trim() || guest?.email || "—";
}
