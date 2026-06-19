import { createReservation, updateReservation } from "@/server/actions/reservations";
import { reservationStatuses } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatGuestName, label } from "@/components/front-office-utils";
import { nextDate, normalizeDateInput, type FrontOfficeGuest, type FrontOfficeReservation } from "@/lib/front-office/metrics";

type RoomOption = { id: string; number: string; housekeeping_status: string };

export function ReservationForm({
  rooms,
  guests,
  reservation,
  defaults,
  id,
  submitLabel,
  compact = false,
  redirectTo,
}: {
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  reservation?: FrontOfficeReservation;
  defaults?: Partial<Pick<FrontOfficeReservation, "room_id" | "check_in" | "check_out" | "adults" | "children" | "status">>;
  id?: string;
  submitLabel: string;
  compact?: boolean;
  redirectTo?: string;
}) {
  const action = reservation ? updateReservation : createReservation;
  const disabled = !rooms.length || !guests.length;
  const checkIn = normalizeDateInput(reservation?.check_in ?? defaults?.check_in);
  const checkOut = normalizeDateInput(reservation?.check_out ?? defaults?.check_out, nextDate(checkIn));
  return <form id={id} action={action} className={compact ? "grid gap-3" : "grid gap-4 md:grid-cols-4"}>
    {reservation?.id ? <input type="hidden" name="id" value={reservation.id} /> : null}
    {redirectTo ? <input type="hidden" name="redirect_to" value={redirectTo} /> : null}
    <Select name="room_id" label="Room" defaultValue={reservation?.room_id ?? defaults?.room_id} required>
      <option value="">Select room</option>
      {rooms.map((room) => <option key={room.id} value={room.id}>{room.number}{room.housekeeping_status === "out_of_order" ? " (out of order)" : ""}</option>)}
    </Select>
    <Select name="primary_guest_id" label="Primary guest" defaultValue={reservation?.primary_guest_id} required>
      <option value="">Select guest</option>
      {guests.map((guest) => <option key={guest.id} value={guest.id}>{formatGuestName(guest)}{guest.email ? ` · ${guest.email}` : ""}</option>)}
    </Select>
    <Field name="check_in" label="Arrival" type="date" required defaultValue={checkIn} />
    <Field name="check_out" label="Departure" type="date" required defaultValue={checkOut} />
    <Field name="adults" label="Adults" type="number" required defaultValue={reservation?.adults ?? defaults?.adults ?? 1} />
    <Field name="children" label="Children" type="number" required defaultValue={reservation?.children ?? defaults?.children ?? 0} />
    <Select name="status" label="Status" defaultValue={reservation?.status ?? defaults?.status ?? "confirmed"} disabled={Boolean(reservation)}>
      {reservationStatuses.map((status) => <option key={status} value={status}>{label(status)}</option>)}
    </Select>
    <div className={compact ? "" : "md:col-span-2"}><Label>Notes</Label><Input name="notes" defaultValue={reservation?.notes ?? ""} placeholder="Internal reception notes" /></div>
    <Button type="submit" className="md:w-fit" disabled={disabled}>{submitLabel}</Button>
  </form>;
}

function Field(props: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string | number }) {
  return <div><Label htmlFor={props.name}>{props.label}</Label><Input id={props.name} {...props} /></div>;
}

function Select(props: { name: string; label: string; required?: boolean; defaultValue?: string; disabled?: boolean; children: React.ReactNode }) {
  return <div><Label htmlFor={props.name}>{props.label}</Label><select id={props.name} name={props.name} defaultValue={props.defaultValue} required={props.required} disabled={props.disabled} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground">{props.children}</select></div>;
}
