/* eslint-disable @typescript-eslint/no-explicit-any */
import { countryLabel } from "@/lib/geo/countries";
import { HotelDate } from "@/components/i18n/hotel-date";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { formatHotelDateTime } from "@/lib/dates/format";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { createClient } from "@/lib/supabase/server";
import { Button } from "@/components/ui/button";
import { PrintButton } from "./print-button";

type PageProps = { params: Promise<{ id: string }> };

export default async function GroupNameListPage({ params }: PageProps) {
  const { id } = await params;
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const t = await getTranslations();
  const language = await getAppLanguage();
  if (!hotel) return null;

  const supabase = await createClient();
  const [groupResult, reservationsResult] = await Promise.all([
    supabase
      .from("reservation_groups")
      .select("id, name, notes, created_at")
      .eq("hotel_id", hotel.id)
      .eq("id", id)
      .maybeSingle(),
    (supabase.from("reservations") as any)
      .select(
        "id, check_in, check_out, status, adults, children, notes, rooms(number), guests(id, first_name, last_name, company_name, email, phone, nationality, document_number), reservation_guests(guest_id, guests(id, first_name, last_name, company_name, email, phone, nationality, document_number))",
      )
      .eq("hotel_id", hotel.id)
      .eq("group_id", id)
      .order("check_in", { ascending: true }),
  ]);

  if (groupResult.error || !groupResult.data) notFound();

  const reservations = (reservationsResult.data ?? []) as any[];
  const totalGuests = reservations.reduce(
    (sum, reservation) => sum + reservationGuests(reservation).length,
    0,
  );

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-5 print:border-0 print:p-0">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700 print:text-slate-600">
              {t.reservationGroups.nameList}
            </p>
            <h1 className="text-3xl font-semibold">{groupResult.data.name}</h1>
            <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
              {groupResult.data.notes || t.common.none}
            </p>
          </div>
          <div className="flex gap-2 print:hidden">
            <Button asChild variant="secondary">
              <Link href="/reservations/groups">
                {t.reservationGroups.backToGroups}
              </Link>
            </Button>
            <PrintButton label={t.reservationGroups.print} />
          </div>
        </div>
        <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-3">
          <Info
            label={t.reservationGroups.reservations}
            value={String(reservations.length)}
          />
          <Info
            label={t.reservationGroups.totalGuests}
            value={String(totalGuests)}
          />
          <Info
            label={t.reservationGroups.generated}
            value={formatHotelDateTime(new Date().toISOString(), hotel.timezone, language)}
          />
        </dl>
      </header>

      <section className="overflow-hidden rounded-2xl border bg-card print:rounded-none print:border-slate-300">
        <table className="w-full border-collapse text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-muted-foreground print:bg-white">
            <tr>
              <th className="border-b p-3">{t.reservationGroups.room}</th>
              <th className="border-b p-3">{t.reservationGroups.stay}</th>
              <th className="border-b p-3">{t.reservationGroups.guest}</th>
              <th className="border-b p-3">{t.reservationGroups.contact}</th>
              <th className="border-b p-3">
                {t.reservationGroups.nationality}
              </th>
              <th className="border-b p-3">{t.reservationGroups.document}</th>
            </tr>
          </thead>
          <tbody>
            {reservations.flatMap((reservation) =>
              reservationGuests(reservation).map((guest, index) => (
                <tr
                  key={`${reservation.id}-${guest.id ?? index}`}
                  className="align-top odd:bg-white even:bg-slate-50/60 print:break-inside-avoid print:bg-white"
                >
                  <td className="border-b p-3 font-medium">
                    {index === 0
                      ? reservation.rooms?.number || t.common.none
                      : ""}
                  </td>
                  <td className="border-b p-3 text-xs text-muted-foreground">
                    {index === 0
                      ? <HotelDate value={reservation.check_in} to={reservation.check_out} />
                      : ""}
                  </td>
                  <td className="border-b p-3">{guestName(guest)}</td>
                  <td className="border-b p-3 text-xs text-muted-foreground">
                    {[guest.email, guest.phone].filter(Boolean).join(" · ") ||
                      t.common.none}
                  </td>
                  <td className="border-b p-3">
                    {countryLabel(guest.nationality, language) || t.common.none}
                  </td>
                  <td className="border-b p-3">
                    {guest.document_number || t.common.none}
                  </td>
                </tr>
              )),
            )}
            {!reservations.length ? (
              <tr>
                <td
                  colSpan={6}
                  className="p-6 text-center text-muted-foreground"
                >
                  {t.reservationGroups.noReservations}
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </section>
    </div>
  );
}

function reservationGuests(reservation: any) {
  return [
    reservation.guests,
    ...(reservation.reservation_guests ?? []).map((entry: any) => entry.guests),
  ].filter(Boolean);
}

function guestName(guest: any) {
  return (
    guest.company_name ||
    `${guest.first_name ?? ""} ${guest.last_name ?? ""}`.trim() ||
    guest.id?.slice(0, 8) ||
    "—"
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-3 py-2 print:border print:bg-white">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="font-semibold">{value}</dd>
    </div>
  );
}
