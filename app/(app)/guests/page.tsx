import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import {
  createGuestAction,
  deleteGuestAction,
  updateGuestAction,
} from "@/server/actions/guests";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { hotelToday } from "@/lib/front-office/metrics";
import type { Database } from "@/types/database";
import type { Dictionary } from "@/lib/i18n";

type Guest = Database["public"]["Tables"]["guests"]["Row"];
type GuestStay = {
  id: string;
  primary_guest_id: string;
  status: string;
  check_in: string;
  check_out: string;
  rooms: { number: string } | null;
};
type Params = {
  error?: string;
  q?: string;
  filter?: string;
  sort?: string;
  selected?: string;
};
const guestFilterValues = ["", "vip", "returning", "current", "past"] as const;

export default async function GuestsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const params = await searchParams;
  const t = await getTranslations();
  if (!hotel)
    return (
      <Card>
        <CardHeader>
          <CardTitle>{t.noHotel.needHotelTitle}</CardTitle>
          <CardDescription>{t.noHotel.needHotelBody}</CardDescription>
        </CardHeader>
      </Card>
    );
  const q = (params.q ?? "").trim();
  const today = hotelToday(hotel.timezone);
  const supabase = await createClient();
  const guestQuery = supabase
    .from("guests")
    .select("*")
    .eq("hotel_id", hotel.id)
    .order(params.sort === "created" ? "created_at" : "last_name");
  const [guestsResult, staysResult] = await Promise.all([
    guestQuery,
    supabase
      .from("reservations")
      .select(
        "id, primary_guest_id, status, check_in, check_out, rooms(number)",
      )
      .eq("hotel_id", hotel.id)
      .order("check_in"),
  ]);
  const queryError = guestsResult.error ?? staysResult.error;
  const stays = (staysResult.data ?? []) as GuestStay[];
  const stayMap = buildStayMap(stays, today);
  const guests = (guestsResult.data ?? []).filter(
    (guest) =>
      matchesGuestSearch(guest, stayMap.get(guest.id), q) &&
      matchesGuestFilter(guest, stayMap, params.filter),
  );
  const selected = guests.find((guest) => guest.id === params.selected);

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">
          {t.guests.eyebrow}
        </p>
        <h1 className="text-2xl font-bold sm:text-3xl">{t.guests.title}</h1>
        <p className="text-muted-foreground">{t.guests.subtitle}</p>
      </div>
      {params.error ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {params.error}
        </p>
      ) : null}
      {queryError ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {t.guests.loadError(queryError.message)}
        </p>
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle>{t.guests.searchTitle}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <form className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
            <Input
              name="q"
              defaultValue={q}
              placeholder={t.guests.searchPlaceholder}
              aria-label={t.common.search}
            />
            {params.filter ? (
              <input type="hidden" name="filter" value={params.filter} />
            ) : null}
            <select
              name="sort"
              defaultValue={params.sort ?? "name"}
              aria-label={t.guests.sortAria}
              className="h-10 rounded-xl border bg-white px-3 text-sm"
            >
              <option value="name">{t.guests.sortName}</option>
              <option value="created">{t.guests.sortCreated}</option>
            </select>
            <Button type="submit">{t.common.search}</Button>
          </form>
          <div className="flex flex-wrap gap-2">
            {guestFilterValues.map((value) => (
              <Button
                key={value || "all"}
                asChild
                href={filterHref(value, q, params.sort)}
                variant={
                  (params.filter ?? "") === value ? "default" : "secondary"
                }
                size="sm"
              >
                {t.guests.filters[value]}
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <Card className="overflow-hidden">
          <div className="overflow-auto">
            <table className="w-full min-w-[60rem] text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  {[
                    t.guests.headers.name,
                    t.guests.headers.birthday,
                    t.guests.headers.nationality,
                    t.guests.headers.email,
                    t.guests.headers.phone,
                    t.guests.headers.lastStay,
                    t.guests.headers.upcomingStay,
                    t.guests.headers.total,
                    t.guests.headers.vip,
                    "",
                  ].map((heading, index) => (
                    <th
                      key={index}
                      className="border-b px-3 py-3 font-semibold"
                    >
                      {heading}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {guests.map((guest) => {
                  const summary = stayMap.get(guest.id) ?? emptyStaySummary();
                  return (
                    <tr
                      key={guest.id}
                      className={`border-b hover:bg-blue-50/40 ${selected?.id === guest.id ? "bg-blue-50/60" : ""}`}
                    >
                      <td className="px-3 py-3 font-semibold">
                        <Link
                          href={guestHref(
                            guest.id,
                            q,
                            params.filter,
                            params.sort,
                          )}
                          className="text-blue-700 hover:underline"
                        >
                          {guest.first_name} {guest.last_name}
                        </Link>
                      </td>
                      <td className="px-3 py-3">
                        {guest.date_of_birth ?? "—"}
                      </td>
                      <td className="px-3 py-3">{guest.nationality ?? "—"}</td>
                      <td className="px-3 py-3">{guest.email ?? "—"}</td>
                      <td className="px-3 py-3">{guest.phone ?? "—"}</td>
                      <td className="px-3 py-3">{summary.lastStay ?? "—"}</td>
                      <td className="px-3 py-3">
                        {summary.upcomingStay ?? "—"}
                      </td>
                      <td className="px-3 py-3">{summary.total}</td>
                      <td className="px-3 py-3">
                        {isVip(guest) ? (
                          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                            {t.guests.vip}
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                            {t.guests.standard}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <Button
                          asChild
                          size="sm"
                          variant="secondary"
                          href={guestHref(
                            guest.id,
                            q,
                            params.filter,
                            params.sort,
                          )}
                        >
                          {t.guests.open}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!guests.length ? (
            <p className="p-6 text-sm text-muted-foreground">
              {t.guests.noGuests}
            </p>
          ) : null}
        </Card>

        {selected ? (
          <GuestProfilePanel
            guest={selected}
            hotelId={hotel.id}
            summary={stayMap.get(selected.id) ?? emptyStaySummary()}
            t={t}
          />
        ) : (
          <Card id="new-guest">
            <CardHeader>
              <CardTitle>{t.guests.newGuest}</CardTitle>
              <CardDescription>{t.guests.newGuestDesc}</CardDescription>
            </CardHeader>
            <CardContent>
              <GuestForm
                action={createGuestAction}
                hotelId={hotel.id}
                submit={t.guests.create}
                t={t}
              />
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function GuestProfilePanel({
  guest,
  hotelId,
  summary,
  t,
}: {
  guest: Guest;
  hotelId: string;
  summary: GuestStaySummary;
  t: Dictionary;
}) {
  return (
    <Card className="xl:sticky xl:top-20 xl:h-fit">
      <CardHeader>
        <CardTitle>
          {guest.first_name} {guest.last_name}
        </CardTitle>
        <CardDescription>
          {t.guests.summary(
            summary.lastStay ?? "—",
            summary.upcomingStay ?? "—",
            summary.total,
            summary.current ? t.guests.currentlyInHouse : "",
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <section className="grid gap-2 rounded-xl border bg-slate-50 p-3 text-sm sm:grid-cols-2">
          <ProfileInfo label="Email" value={guest.email} />
          <ProfileInfo label="Phone" value={guest.phone} />
          <ProfileInfo label="Nationality" value={guest.nationality} />
          <ProfileInfo label="Date of birth" value={guest.date_of_birth} />
          <ProfileInfo
            label="Address"
            value={[guest.address_line, guest.zip, guest.city, guest.country]
              .filter(Boolean)
              .join(", ")}
          />
        </section>
        <section className="grid grid-cols-2 gap-2 text-sm">
          <ProfileMetric label="Total stays" value={String(summary.total)} />
          <ProfileMetric label="First stay" value={summary.firstStay ?? "—"} />
          <ProfileMetric label="Last stay" value={summary.lastStay ?? "—"} />
          <ProfileMetric label="Upcoming" value={summary.upcomingStay ?? "—"} />
        </section>
        <div className="flex flex-wrap gap-2 text-xs font-semibold">
          <Indicator active={summary.total > 1} label="Returning guest" />
          <Indicator active={isVip(guest)} label="VIP guest" />
          <Indicator active={summary.total >= 5} label="Frequent guest" />
          <Indicator active={summary.current} label="Current stay" />
        </div>
        <section className="rounded-xl border">
          <div className="border-b px-3 py-2 text-sm font-semibold">
            Reservation history
          </div>
          <div className="max-h-64 overflow-auto">
            {summary.history.length ? (
              summary.history.map((stay) => (
                <Link
                  key={stay.id}
                  href={`/reservations?selected=${stay.id}`}
                  className="grid grid-cols-[1fr_auto] gap-2 border-b px-3 py-2 text-sm last:border-b-0 hover:bg-blue-50"
                >
                  <span>
                    <span className="font-medium">
                      {stay.check_in} → {stay.check_out}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      Room {stay.rooms?.number ?? "—"} · {stay.status}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {Math.max(
                      0,
                      Math.round(
                        (Date.parse(`${stay.check_out}T00:00:00Z`) -
                          Date.parse(`${stay.check_in}T00:00:00Z`)) /
                          86400000,
                      ),
                    )}{" "}
                    nights
                  </span>
                </Link>
              ))
            ) : (
              <p className="px-3 py-3 text-sm text-muted-foreground">
                No reservations yet.
              </p>
            )}
          </div>
        </section>
        <GuestForm
          id={`guest-${guest.id}`}
          action={updateGuestAction}
          hotelId={hotelId}
          guest={guest}
          submit={t.common.save}
          t={t}
        />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" form={`guest-${guest.id}`}>
            {t.common.saveChanges}
          </Button>
          <Button asChild variant="ghost" href="/guests">
            {t.common.close}
          </Button>
          <form action={deleteGuestAction}>
            <input type="hidden" name="id" value={guest.id} />
            <input type="hidden" name="hotel_id" value={hotelId} />
            <ConfirmSubmit variant="secondary" message={t.guests.deleteConfirm}>
              {t.common.delete}
            </ConfirmSubmit>
          </form>
        </div>
      </CardContent>
    </Card>
  );
}

function matchesGuestSearch(
  guest: Guest,
  summary: GuestStaySummary | undefined,
  query: string,
) {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [
    guest.first_name,
    guest.last_name,
    guest.email,
    guest.phone,
    guest.notes,
    ...(summary?.history.map((stay) => stay.rooms?.number) ?? []),
  ].some((value) => (value ?? "").toLowerCase().includes(q));
}

function matchesGuestFilter(
  guest: Guest,
  stayMap: Map<string, GuestStaySummary>,
  filter: string | undefined,
) {
  const summary = stayMap.get(guest.id) ?? emptyStaySummary();
  if (filter === "vip") return isVip(guest);
  if (filter === "returning") return summary.total > 1;
  if (filter === "current") return summary.current;
  if (filter === "past") return summary.lastStay !== null;
  return true;
}

type GuestStaySummary = {
  total: number;
  firstStay: string | null;
  lastStay: string | null;
  upcomingStay: string | null;
  current: boolean;
  history: GuestStay[];
};
function emptyStaySummary(): GuestStaySummary {
  return {
    total: 0,
    firstStay: null,
    lastStay: null,
    upcomingStay: null,
    current: false,
    history: [],
  };
}
function buildStayMap(stays: GuestStay[], today: string) {
  const map = new Map<string, GuestStaySummary>();
  for (const stay of stays) {
    if (stay.status === "cancelled" || stay.status === "no_show") continue;
    const summary = map.get(stay.primary_guest_id) ?? emptyStaySummary();
    summary.history.push(stay);
    summary.total += 1;
    if (!summary.firstStay || stay.check_in < summary.firstStay)
      summary.firstStay = stay.check_in;
    if (
      stay.check_out <= today &&
      (!summary.lastStay || stay.check_out > summary.lastStay)
    )
      summary.lastStay = stay.check_out;
    if (
      stay.check_in >= today &&
      (stay.status === "confirmed" || stay.status === "inquiry") &&
      (!summary.upcomingStay || stay.check_in < summary.upcomingStay)
    )
      summary.upcomingStay = stay.check_in;
    if (
      stay.check_in <= today &&
      stay.check_out > today &&
      stay.status === "checked_in"
    )
      summary.current = true;
    map.set(stay.primary_guest_id, summary);
  }
  for (const summary of map.values())
    summary.history.sort((a, b) => b.check_in.localeCompare(a.check_in));
  return map;
}

function ProfileInfo({
  label,
  value,
}: {
  label: string;
  value?: string | null;
}) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="font-medium">{value || "—"}</p>
    </div>
  );
}
function ProfileMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-semibold">{value}</p>
    </div>
  );
}
function Indicator({ active, label }: { active: boolean; label: string }) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 ${active ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-500"}`}
    >
      {label}
    </span>
  );
}

function isVip(guest: Guest) {
  return guest.notes?.toLowerCase().includes("vip") ?? false;
}

function filterHref(filter: string, q: string, sort: string | undefined) {
  const params = new URLSearchParams();
  if (filter) params.set("filter", filter);
  if (q) params.set("q", q);
  if (sort) params.set("sort", sort);
  const query = params.toString();
  return query ? `/guests?${query}` : "/guests";
}

function guestHref(
  id: string,
  q: string,
  filter: string | undefined,
  sort: string | undefined,
) {
  const params = new URLSearchParams({ selected: id });
  if (q) params.set("q", q);
  if (filter) params.set("filter", filter);
  if (sort) params.set("sort", sort);
  return `/guests?${params.toString()}`;
}

function GuestForm({
  action,
  hotelId,
  guest,
  submit,
  id,
  t,
}: {
  action: (formData: FormData) => Promise<void>;
  hotelId: string;
  guest?: Guest;
  submit: string;
  id?: string;
  t: Dictionary;
}) {
  return (
    <form id={id} action={action} className="grid gap-4 md:grid-cols-2">
      <input type="hidden" name="hotel_id" value={hotelId} />
      {guest?.id ? <input type="hidden" name="id" value={guest.id} /> : null}
      <Field
        name="first_name"
        label={t.guests.firstName}
        defaultValue={guest?.first_name ?? ""}
      />
      <Field
        name="last_name"
        label={t.guests.lastName}
        required
        defaultValue={guest?.last_name ?? ""}
      />
      <Field
        name="email"
        label={t.guests.email}
        type="email"
        defaultValue={guest?.email ?? ""}
      />
      <Field
        name="phone"
        label={t.guests.phone}
        defaultValue={guest?.phone ?? ""}
      />
      <Field
        name="address_line"
        label={t.guests.address}
        defaultValue={guest?.address_line ?? ""}
      />
      <Field
        name="city"
        label={t.guests.city}
        defaultValue={guest?.city ?? ""}
      />
      <Field name="zip" label={t.guests.zip} defaultValue={guest?.zip ?? ""} />
      <Field
        name="country"
        label={t.guests.country}
        defaultValue={guest?.country ?? ""}
      />
      <Field
        name="date_of_birth"
        label={t.guests.dateOfBirth}
        type="date"
        defaultValue={guest?.date_of_birth ?? ""}
      />
      <Field
        name="nationality"
        label={t.guests.nationality}
        defaultValue={guest?.nationality ?? ""}
      />
      <div className="md:col-span-2">
        <Label htmlFor={id ? `${id}-notes` : "guest-notes"}>
          {t.guests.notes}
        </Label>
        <Input
          id={id ? `${id}-notes` : "guest-notes"}
          name="notes"
          defaultValue={guest?.notes ?? ""}
          placeholder={t.guests.notesPlaceholder}
        />
      </div>
      {!id ? (
        <Button type="submit" className="md:w-fit">
          {submit}
        </Button>
      ) : null}
    </form>
  );
}

function Field(props: {
  name: string;
  label: string;
  type?: string;
  required?: boolean;
  defaultValue?: string;
}) {
  return (
    <div>
      <Label htmlFor={props.name}>{props.label}</Label>
      <Input id={props.name} {...props} />
    </div>
  );
}
