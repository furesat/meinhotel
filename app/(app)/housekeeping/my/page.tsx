import Link from "next/link";
import { NoHotelState } from "@/components/no-hotel-state";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hotelToday } from "@/lib/front-office/metrics";
import { canMoveTask, isHkTaskType } from "@/lib/housekeeping/assignments";
import { hkTaskStrings } from "@/lib/housekeeping/assignments-i18n";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { createClient } from "@/lib/supabase/server";
import { updateHousekeepingTask } from "@/server/actions/housekeeping-tasks";
import { loadHkAssignments, loadHkRooms } from "@/server/housekeeping/tasks";
import { getTurnoverStrings } from "@/lib/vacation-rentals/turnover-i18n";
import { loadApartmentInfo, loadMyUpcomingTasks } from "@/server/vacation-rentals/turnover";

// "My rooms" — the room attendant's phone screen: today's rooms assigned to the
// signed-in user with one big button per step. Plain server forms, so it works
// on any phone without client JavaScript state.
export default async function MyHousekeepingRoomsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const params = await searchParams;
  const language = await getAppLanguage();
  const t = hkTaskStrings[language];
  const tt = getTurnoverStrings(language);
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const [assignments, rooms] = await Promise.all([loadHkAssignments(supabase, hotel.id, today), loadHkRooms(supabase, hotel.id, today)]);
  const roomById = new Map(rooms.map((room) => [room.id, room]));
  const mine = assignments.rows
    .filter((row) => row.assignee_user_id === user.id)
    .map((row) => ({ row, room: roomById.get(row.room_id) }))
    .sort(
      (a, b) =>
        Number(a.row.status === "done") - Number(b.row.status === "done") ||
        (a.room?.number ?? "").localeCompare(b.room?.number ?? "", undefined, { numeric: true }),
    );
  const done = mine.filter((item) => item.row.status === "done").length;
  // Ferienwohnungen: apartments are spread over addresses — show where and how to get in.
  const [apartments, upcoming] = await Promise.all([
    loadApartmentInfo(supabase, hotel.id, mine.map((item) => item.row.room_id)),
    loadMyUpcomingTasks(supabase, hotel.id, user.id, today),
  ]);

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <header className="rounded-2xl border bg-card p-4">
        <h1 className="text-2xl font-semibold">{t.myTitle}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t.mySubtitle}</p>
        {mine.length ? (
          <p className="mt-2 text-sm font-medium">
            {done}/{mine.length}
          </p>
        ) : null}
      </header>
      {params.error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(params.error, language)}</p> : null}
      {params.notice ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-700">{translateActionMessage(params.notice, language)}</p> : null}
      {!assignments.available ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t.errors.unavailable}</p> : null}
      {assignments.available && !mine.length ? <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">{t.myEmpty}</p> : null}

      <ul className="space-y-3">
        {mine.map(({ row, room }) => {
          const task = isHkTaskType(row.task_type) ? t.tasks[row.task_type] : row.task_type;
          const status = t.statuses[row.status as keyof typeof t.statuses] ?? row.status;
          const next = row.status === "pending" ? "in_progress" : row.status === "in_progress" ? "done" : "pending";
          const buttonLabel = next === "in_progress" ? t.start : next === "done" ? t.finish : t.reopen;
          return (
            <li key={row.id} className={`rounded-2xl border p-4 ${row.status === "done" ? "bg-emerald-50/60" : "bg-white"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-3xl font-bold leading-none">{room?.number ?? "—"}</p>
                  <p className="mt-1 text-sm font-medium">{task}</p>
                  {room?.state.currentGuest ? (
                    <p className="text-xs text-muted-foreground">
                      {t.guest}: {room.state.currentGuest}
                    </p>
                  ) : null}
                  {room?.state.arrivalToday ? <p className="text-xs font-semibold text-blue-700">{t.arrivalToday}</p> : null}
                  {apartments.get(row.room_id) ? (
                    <div className="mt-1 space-y-0.5 text-xs">
                      <p className="font-medium">{apartments.get(row.room_id)!.propertyName}</p>
                      {apartments.get(row.room_id)!.address ? <p className="text-muted-foreground">{apartments.get(row.room_id)!.address}</p> : null}
                      {apartments.get(row.room_id)!.accessCode ? (
                        <p>
                          {tt.accessCode}: <span className="font-mono font-semibold">{apartments.get(row.room_id)!.accessCode}</span>
                        </p>
                      ) : null}
                      {room?.state.arrivalToday && apartments.get(row.room_id)!.checkInTime ? (
                        <p className="font-semibold text-red-700">{tt.checkInAt.replace("{time}", apartments.get(row.room_id)!.checkInTime!)}</p>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                <span className="shrink-0 rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold">{status}</span>
              </div>
              {canMoveTask(row.status, next) ? (
                <form action={updateHousekeepingTask} className="mt-3">
                  <input type="hidden" name="id" value={row.id} />
                  <input type="hidden" name="status" value={next} />
                  <input type="hidden" name="return_to" value="/housekeeping/my" />
                  <button
                    className={`h-12 w-full rounded-xl text-base font-semibold ${
                      next === "pending" ? "border bg-white text-slate-700" : "bg-primary text-primary-foreground"
                    }`}
                  >
                    {buttonLabel}
                  </button>
                </form>
              ) : null}
            </li>
          );
        })}
      </ul>
      {upcoming.length ? (
        <section className="rounded-2xl border bg-white p-4">
          <h2 className="text-sm font-semibold">{tt.myUpcoming}</h2>
          <ul className="mt-2 space-y-1 text-sm">
            {upcoming.map((task) => (
              <li key={task.id} className="flex justify-between gap-2">
                <span>{task.work_date.slice(8, 10)}.{task.work_date.slice(5, 7)}.</span>
                <span className="font-semibold">{task.number}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <Link href="/housekeeping" className="block text-center text-sm text-muted-foreground underline">
        ←
      </Link>
    </div>
  );
}
