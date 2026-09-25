import { moveReservationDates } from "@/server/actions/reservations";
import type { Dictionary } from "@/lib/i18n";
import type { FrontOfficeReservation } from "@/lib/front-office/metrics";

export function MoveDatesForm({
  reservation,
  t,
}: {
  reservation: Pick<FrontOfficeReservation, "id" | "check_in" | "check_out" | "rooms">;
  t: Dictionary;
}) {
  return (
    <form action={moveReservationDates} className="space-y-5">
      <input type="hidden" name="id" value={reservation.id} />
      {/* Land on the moved reservation, not the bare list. */}
      <input type="hidden" name="redirect_to" value={`/reservations?selected=${reservation.id}`} />
      <p className="text-sm text-muted-foreground">
        {t.reservationForm.room}{" "}
        <strong>{reservation.rooms?.number ?? "—"}</strong>
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="move-check-in" className="block text-sm font-medium">
            {t.reservationForm.arrival}
          </label>
          <input
            id="move-check-in"
            type="date"
            name="check_in"
            defaultValue={reservation.check_in}
            required
            className="w-full rounded-xl border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="move-check-out" className="block text-sm font-medium">
            {t.reservationForm.departure}
          </label>
          <input
            id="move-check-out"
            type="date"
            name="check_out"
            defaultValue={reservation.check_out}
            required
            className="w-full rounded-xl border bg-white px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
          />
        </div>
      </div>
      <div className="flex items-center gap-3 pt-1">
        <button
          type="submit"
          className="rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-blue-700 active:bg-blue-800"
        >
          {t.common.saveChanges}
        </button>
      </div>
    </form>
  );
}
