import { NoHotelState } from "@/components/no-hotel-state";
import { VrTabs } from "@/components/vacation-rentals/vr-tabs";
import { getCurrentMembership, requireUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/permissions";
import { hotelToday } from "@/lib/front-office/metrics";
import { getAppLanguage } from "@/lib/i18n";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { createClient } from "@/lib/supabase/server";
import { addDays } from "@/lib/vacation-rentals/portfolio";
import { vacationRentalTabs } from "@/lib/vacation-rentals/tabs";
import { cleaningWindow, type TurnoverJob } from "@/lib/vacation-rentals/turnover";
import { getTurnoverStrings, type TurnoverStrings } from "@/lib/vacation-rentals/turnover-i18n";
import { assignTurnover, refreshTurnoverPlan, sendCleaningDigestNow } from "@/server/actions/vacation-rentals";
import { loadMemberDirectory, type MemberDirectoryEntry } from "@/server/members/directory";
import type { VrProperty } from "@/server/vacation-rentals/portfolio";
import { loadTurnovers, type TurnoverTask } from "@/server/vacation-rentals/turnover";

const button = "inline-flex h-10 items-center justify-center rounded-xl bg-primary px-4 text-sm font-medium text-primary-foreground";

const PRIORITY_STYLE = {
  urgent: "bg-red-100 text-red-800",
  soon: "bg-amber-100 text-amber-800",
  normal: "bg-slate-100 text-slate-700",
} as const;

// Turnover cleaning plan: the next 14 days of departures across every Objekt,
// grouped by day, with the cleaning window, the next arrival and the cleaner.
export default async function ApartmentCleaningPage({ searchParams }: { searchParams?: Promise<Record<string, string | string[] | undefined>> }) {
  const language = await getAppLanguage();
  const tt = getTurnoverStrings(language);
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-GB" : "de-AT";
  const user = await requireUser();
  const membership = await getCurrentMembership(user.id);
  if (!membership) return <NoHotelState />;
  const hotel = membership.hotel;
  const canAssign = hasPermission(membership.role, "housekeeping.assign");
  const params = (await searchParams) ?? {};
  const message = typeof params.message === "string" ? params.message : null;
  const error = typeof params.error === "string" ? params.error : null;
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const [data, members] = await Promise.all([loadTurnovers(supabase, hotel.id, today), loadMemberDirectory(supabase, hotel.id)]);

  const propertyById = new Map(data.properties.map((p) => [p.id, p]));
  const unitById = new Map(data.units.map((u) => [u.id, u]));
  const taskByKey = new Map(data.tasks.map((t) => [`${t.room_id}|${t.work_date}`, t]));
  const memberLabel = new Map(members.map((m) => [m.user_id, m.email || m.user_id]));
  const days = new Map<string, TurnoverJob[]>();
  for (const job of data.jobs) days.set(job.date, [...(days.get(job.date) ?? []), job]);
  const dayLabel = (d: string) =>
    d === today
      ? tt.today
      : d === addDays(today, 1)
        ? tt.tomorrow
        : new Intl.DateTimeFormat(locale, { weekday: "long", day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const short = (d: string) => new Intl.DateTimeFormat(locale, { day: "2-digit", month: "2-digit", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-4 sm:p-5">
        <h1 className="text-2xl font-semibold sm:text-3xl">{tt.title}</h1>
        <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{tt.subtitle}</p>
      </header>
      <VrTabs tabs={vacationRentalTabs(language)} active="/apartments/cleaning" />
      {message ? <p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{message}</p> : null}
      {error ? <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">{translateActionMessage(error, language)}</p> : null}
      {!data.available ? <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{tt.unavailable}</p> : null}

      {canAssign && data.available ? (
        <div className="flex flex-wrap items-center gap-2">
          <form action={refreshTurnoverPlan}>
            <button className={button}>{tt.refresh}</button>
          </form>
          <form action={sendCleaningDigestNow}>
            <button className="inline-flex h-10 items-center rounded-xl border bg-white px-4 text-sm">{tt.sendDigest}</button>
          </form>
          <p className="text-xs text-muted-foreground">{tt.digestAuto}</p>
        </div>
      ) : null}

      {!data.jobs.length ? <p className="rounded-xl border bg-white p-4 text-sm text-muted-foreground">{tt.noJobs}</p> : null}

      {[...days.entries()].map(([date, jobs]) => (
        <section key={date} className="space-y-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
            {dayLabel(date)} · {short(date)} · {jobs.length}
          </h2>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">
            {jobs.map((job) => {
              const unit = unitById.get(job.roomId);
              const property = unit ? propertyById.get(unit.propertyId) ?? null : null;
              return (
                <JobCard
                  key={`${job.roomId}-${job.date}`}
                  tt={tt}
                  job={job}
                  unitNumber={unit?.number ?? "—"}
                  property={property}
                  task={taskByKey.get(`${job.roomId}|${job.date}`) ?? null}
                  members={members}
                  memberLabel={memberLabel}
                  short={short}
                  canAssign={canAssign && data.available}
                />
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}

function JobCard({
  tt, job, unitNumber, property, task, members, memberLabel, short, canAssign,
}: {
  tt: TurnoverStrings;
  job: TurnoverJob;
  unitNumber: string;
  property: VrProperty | null;
  task: TurnoverTask | null;
  members: MemberDirectoryEntry[];
  memberLabel: Map<string, string>;
  short: (d: string) => string;
  canAssign: boolean;
}) {
  const window = cleaningWindow(job, property?.check_out_time, property?.check_in_time);
  const windowText =
    window.until && window.minutes !== null
      ? tt.window.replace("{from}", window.from).replace("{until}", window.until).replace("{h}", (window.minutes / 60).toFixed(1).replace(/\.0$/, ""))
      : tt.windowOpen.replace("{from}", window.from);
  const address = property ? [property.address_line, [property.zip, property.city].filter(Boolean).join(" ")].filter(Boolean).join(", ") : "";
  const status = task ? tt.statuses[task.status] ?? task.status : tt.notPlanned;
  return (
    <article className={`min-w-0 space-y-2 rounded-xl border p-3 text-sm ${task?.status === "done" ? "bg-emerald-50/60" : "bg-white"}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-lg font-semibold leading-tight">{unitNumber}</p>
          <p className="truncate text-xs text-muted-foreground">{[property?.name, address].filter(Boolean).join(" · ")}</p>
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${PRIORITY_STYLE[job.priority]}`}>{tt.priority[job.priority]}</span>
      </div>
      <p className="text-xs font-medium">{windowText}</p>
      <dl className="grid grid-cols-[auto,1fr] gap-x-2 gap-y-0.5 text-xs">
        <dt className="text-muted-foreground">{tt.departing}</dt>
        <dd className="truncate">{job.departing.label}</dd>
        <dt className="text-muted-foreground">{tt.nextArrival}</dt>
        <dd className="truncate">
          {job.nextArrival
            ? `${short(job.nextArrival.start)} · ${job.nextArrival.label}${job.gapNights ? ` (${tt.gap.replace("{n}", String(job.gapNights))})` : ""}`
            : tt.noNextArrival}
        </dd>
        <dt className="text-muted-foreground">{tt.cleaner}</dt>
        <dd className="truncate">
          {task?.assignee_user_id ? memberLabel.get(task.assignee_user_id) ?? "—" : property?.cleaning_contact || "—"} · {status}
        </dd>
      </dl>
      {canAssign && task?.status !== "done" ? (
        <form action={assignTurnover} className="flex gap-1">
          <input type="hidden" name="unit_room_id" value={job.roomId} />
          <input type="hidden" name="work_date" value={job.date} />
          <select name="assignee" defaultValue={task?.assignee_user_id ?? ""} aria-label={tt.cleaner} className="h-9 min-w-0 flex-1 rounded-lg border bg-white px-2 text-xs">
            <option value="">{tt.none}</option>
            {members.map((m) => (
              <option key={m.user_id} value={m.user_id}>{m.email || m.user_id}</option>
            ))}
          </select>
          <button className="inline-flex h-9 items-center rounded-lg border bg-white px-3 text-xs">{tt.assign}</button>
        </form>
      ) : null}
    </article>
  );
}
