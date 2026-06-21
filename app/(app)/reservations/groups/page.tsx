/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import { getCurrentHotel, requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getTranslations } from "@/lib/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { buildReservationFolioBalances } from "@/lib/payments/folio";
import {
  createReservationGroup,
  assignReservationGroup,
} from "@/server/actions/reservation-groups";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export default async function ReservationGroupsPage() {
  const user = await requireUser();
  const hotel = await getCurrentHotel(user.id);
  const t = await getTranslations();
  if (!hotel) return null;
  const supabase = await createClient();
  const [groupsResult, reservationsResult, paymentsResult, folioResult] =
    await Promise.all([
      supabase
        .from("reservation_groups")
        .select("*")
        .eq("hotel_id", hotel.id)
        .order("created_at", { ascending: false }),
      (supabase.from("reservations") as any)
        .select(
          "id, group_id, check_in, check_out, status, rooms(number), guests(first_name,last_name,company_name)",
        )
        .eq("hotel_id", hotel.id)
        .order("check_in", { ascending: false })
        .limit(1000),
      supabase
        .from("payments")
        .select("reservation_id, type, amount_cents")
        .eq("hotel_id", hotel.id),
      (supabase.from("folio_entries" as never) as any)
        .select("reservation_id, entry_type, amount_cents")
        .eq("hotel_id", hotel.id),
    ]);
  const groups = groupsResult.data ?? [];
  const reservations = (reservationsResult.data ?? []) as any[];
  const balances = buildReservationFolioBalances(
    (paymentsResult.data ?? []) as any[],
    (folioResult.data ?? []) as any[],
  );
  const groupReservations = (groupId: string) =>
    reservations.filter((r) => r.group_id === groupId);
  const ungrouped = reservations.filter((r) => !r.group_id);

  return (
    <div className="space-y-4">
      <header className="rounded-2xl border bg-card p-5">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-blue-700">
          {t.reservationGroups.eyebrow}
        </p>
        <h1 className="text-3xl font-semibold">{t.reservationGroups.title}</h1>
        <p className="mt-2 max-w-3xl text-sm text-muted-foreground">
          {t.reservationGroups.subtitle}
        </p>
      </header>
      <div className="grid gap-4 lg:grid-cols-[24rem_1fr]">
        <Card>
          <CardHeader>
            <CardTitle>{t.reservationGroups.newGroup}</CardTitle>
            <CardDescription>
              {t.reservationGroups.groupFolioHint}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form action={createReservationGroup} className="space-y-3">
              <input
                type="hidden"
                name="return_to"
                value="/reservations/groups"
              />
              <label className="grid gap-1 text-sm font-medium">
                {t.reservationGroups.name}
                <input
                  name="name"
                  required
                  className="h-10 rounded-xl border px-3 font-normal"
                />
              </label>
              <label className="grid gap-1 text-sm font-medium">
                {t.reservationGroups.notes}
                <textarea
                  name="notes"
                  rows={4}
                  className="rounded-xl border px-3 py-2 font-normal"
                />
              </label>
              <Button type="submit" className="w-full">
                {t.reservationGroups.create}
              </Button>
            </form>
          </CardContent>
        </Card>
        <section className="space-y-4">
          {groups.map((group) => {
            const rows = groupReservations(group.id);
            const balance = rows.reduce(
              (sum, r) => sum + (balances[r.id]?.balance ?? 0),
              0,
            );
            return (
              <Card key={group.id}>
                <CardHeader>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <CardTitle>{group.name}</CardTitle>
                      <CardDescription>
                        {group.notes || t.common.none}
                      </CardDescription>
                      <Button
                        asChild
                        size="sm"
                        variant="secondary"
                        className="mt-3"
                      >
                        <Link
                          href={`/reservations/groups/${group.id}/name-list`}
                        >
                          {t.reservationGroups.nameList}
                        </Link>
                      </Button>
                    </div>
                    <div className="rounded-xl bg-slate-50 px-3 py-2 text-right text-sm">
                      <p className="text-xs text-muted-foreground">
                        {t.reservationGroups.groupFolio}
                      </p>
                      <p className="font-semibold tabular-nums">
                        {formatMoneyCents(balance, hotel.currency)}
                      </p>
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <AssignForm
                    label={t.reservationGroups.assign}
                    groupId={group.id}
                    reservations={ungrouped}
                  />
                  <div className="grid gap-2">
                    {rows.map((r) => (
                      <ReservationRow
                        key={r.id}
                        reservation={r}
                        balance={balances[r.id]?.balance ?? 0}
                        currency={hotel.currency}
                        removeLabel={t.reservationGroups.unassign}
                        openLabel={t.reservationGroups.openReservation}
                      />
                    ))}
                    {!rows.length ? (
                      <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                        {t.reservationGroups.noReservations}
                      </p>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
            );
          })}
          {!groups.length ? (
            <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">
              {t.reservationGroups.noGroups}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}

function AssignForm({
  label,
  groupId,
  reservations,
}: {
  label: string;
  groupId: string;
  reservations: any[];
}) {
  return (
    <form
      action={assignReservationGroup}
      className="flex flex-wrap gap-2 rounded-xl border bg-slate-50 p-3"
    >
      <input type="hidden" name="group_id" value={groupId} />
      <input type="hidden" name="return_to" value="/reservations/groups" />
      <select
        name="reservation_id"
        required
        className="h-10 min-w-0 flex-1 rounded-xl border bg-white px-3 text-sm"
      >
        <option value="">—</option>
        {reservations.map((r) => (
          <option key={r.id} value={r.id}>
            {reservationLabel(r)}
          </option>
        ))}
      </select>
      <Button type="submit" variant="secondary">
        {label}
      </Button>
    </form>
  );
}

function ReservationRow({
  reservation,
  balance,
  currency,
  removeLabel,
  openLabel,
}: {
  reservation: any;
  balance: number;
  currency: string;
  removeLabel: string;
  openLabel: string;
}) {
  return (
    <div className="grid gap-2 rounded-xl border p-3 text-sm md:grid-cols-[1fr_auto_auto] md:items-center">
      <div>
        <p className="font-medium">{reservationLabel(reservation)}</p>
        <p className="text-xs text-muted-foreground">
          {reservation.status} · {reservation.check_in}–{reservation.check_out}
        </p>
      </div>
      <p className="font-semibold tabular-nums">
        {formatMoneyCents(balance, currency)}
      </p>
      <div className="flex gap-2">
        <Button asChild size="sm" variant="secondary">
          <Link href={`/reservations?selected=${reservation.id}`}>
            {openLabel}
          </Link>
        </Button>
        <form action={assignReservationGroup}>
          <input type="hidden" name="reservation_id" value={reservation.id} />
          <input type="hidden" name="group_id" value="" />
          <input type="hidden" name="return_to" value="/reservations/groups" />
          <Button type="submit" size="sm" variant="ghost">
            {removeLabel}
          </Button>
        </form>
      </div>
    </div>
  );
}

function reservationLabel(r: any) {
  const guest =
    r.guests?.company_name ||
    `${r.guests?.first_name ?? ""} ${r.guests?.last_name ?? ""}`.trim() ||
    r.id.slice(0, 8);
  return `${guest} · ${r.rooms?.number ? `Room ${r.rooms.number} · ` : ""}${r.check_in}`;
}
