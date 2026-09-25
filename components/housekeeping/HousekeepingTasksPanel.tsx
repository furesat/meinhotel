import { HK_TASK_TYPES, isHkTaskType, suggestTask, summarizeAssignments, type HkTaskType } from "@/lib/housekeeping/assignments";
import type { hkTaskStrings } from "@/lib/housekeeping/assignments-i18n";
import type { HkRoom } from "@/lib/housekeeping/room-state";
import { autoAssignHousekeeping, saveHousekeepingAssignments } from "@/server/actions/housekeeping-tasks";
import type { HkAssignmentRow, HkMember } from "@/server/housekeeping/tasks";

type Strings = (typeof hkTaskStrings)["tr"];

function label(member: HkMember | undefined) {
  if (!member) return "—";
  return member.email ? member.email.split("@")[0] : member.user_id.slice(0, 8);
}

/** Supervisor panel: today's rooms that need work, attendant + task pickers. */
export function HousekeepingTasksPanel({
  rooms,
  assignments,
  members,
  available,
  t,
}: {
  rooms: HkRoom[];
  assignments: HkAssignmentRow[];
  members: HkMember[];
  available: boolean;
  t: Strings;
}) {
  const byRoom = new Map(assignments.map((row) => [row.room_id, row]));
  const lines = rooms
    .map((room) => {
      const row = byRoom.get(room.id);
      const task: HkTaskType | null = row && isHkTaskType(row.task_type) ? row.task_type : suggestTask(room);
      return task ? { room, row, task } : null;
    })
    .filter((line): line is NonNullable<typeof line> => Boolean(line))
    .sort((a, b) => a.room.number.localeCompare(b.room.number, undefined, { numeric: true }));
  const staff = [...members].sort((a, b) => Number(b.role === "housekeeping") - Number(a.role === "housekeeping"));
  const summary = summarizeAssignments(assignments);
  const input = "h-10 w-full rounded-xl border bg-white px-2 text-sm";

  return (
    <section className="rounded-2xl border bg-white p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-semibold">{t.panelTitle}</h2>
          <p className="mt-1 max-w-3xl text-xs text-muted-foreground">{t.panelHint}</p>
        </div>
        {available ? (
          <form action={autoAssignHousekeeping}>
            <button className="h-10 rounded-xl border px-4 text-sm font-medium" title={t.autoAssignHint}>
              {t.autoAssign}
            </button>
          </form>
        ) : null}
      </div>
      {!available ? <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{t.errors.unavailable}</p> : null}

      {available && summary.length ? (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {summary.map((item) => (
            <span key={item.assignee ?? "none"} className="rounded-full bg-slate-100 px-3 py-1">
              <strong>{item.assignee ? label(members.find((m) => m.user_id === item.assignee)) : t.unassigned}</strong>{" "}
              {t.progress.replace("{done}", String(item.done)).replace("{total}", String(item.total)).replace("{credits}", String(item.credits))}
            </span>
          ))}
        </div>
      ) : null}

      {available && !lines.length ? <p className="mt-3 text-sm text-muted-foreground">{t.noTasks}</p> : null}
      {available && lines.length ? (
        <form action={saveHousekeepingAssignments} className="mt-3">
          <div className="grid gap-2">
            {lines.map(({ room, row, task }) => (
              <div key={room.id} className="grid grid-cols-2 items-center gap-2 rounded-xl border p-2 sm:grid-cols-[80px_1fr_1fr_120px]">
                <input type="hidden" name="hk_room_id" value={room.id} />
                <div className="font-semibold">
                  {room.number}
                  {room.floor ? <span className="ml-1 text-xs font-normal text-muted-foreground">· {room.floor}</span> : null}
                </div>
                <div className="text-right text-xs text-muted-foreground sm:order-last">
                  {row ? t.statuses[row.status as keyof Strings["statuses"]] ?? row.status : t.statuses.pending}
                </div>
                <select name={`task:${room.id}`} defaultValue={task} aria-label={t.task} className={input}>
                  {HK_TASK_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {t.tasks[type]}
                    </option>
                  ))}
                </select>
                <select name={`assignee:${room.id}`} defaultValue={row?.assignee_user_id ?? ""} aria-label={t.assignee} className={input}>
                  <option value="">{t.unassigned}</option>
                  {staff.map((member) => (
                    <option key={member.user_id} value={member.user_id}>
                      {label(member)}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
          <button className="mt-3 h-10 w-full rounded-xl bg-primary px-4 text-sm text-primary-foreground sm:w-auto">{t.save}</button>
        </form>
      ) : null}
    </section>
  );
}
