/* eslint-disable @typescript-eslint/no-explicit-any */
import { createReservation, updateReservation } from "@/server/actions/reservations";
import { reservationStatuses } from "@/types/domain";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatGuestName } from "@/components/front-office-utils";
import { nextDate, normalizeDateInput, type FrontOfficeGuest, type FrontOfficeReservation } from "@/lib/front-office/metrics";
import type { Dictionary } from "@/lib/i18n";
import { EMPTY_GUEST_REQUIREMENTS, type GuestRequirements } from "@/lib/front-office/guest-requirements";
import { NewGuestRequiredFields } from "@/components/front-office/new-guest-required-fields";
import { EMPTY_RESERVATION_DEFAULTS, EMPTY_RESERVATION_REQUIREMENTS, type ReservationDefaults, type ReservationRequirements } from "@/lib/front-office/reservation-defaults";

type RoomOption = { id: string; number: string; housekeeping_status: string };
type DefinitionOption = { id: string; code?: string | null; name: string };
type RatePlanOption = DefinitionOption & { currency?: string | null };

export function ReservationForm({
  rooms,
  guests,
  reservation,
  defaults,
  id,
  submitLabel,
  compact = false,
  redirectTo,
  t,
  boardTypes = [],
  rateTypes = [],
  ratePlans = [],
  agencies = [],
  markets = [],
  segments = [],
  sources = [],
  guestReq = EMPTY_GUEST_REQUIREMENTS,
  resDefaults = EMPTY_RESERVATION_DEFAULTS,
  resRequirements = EMPTY_RESERVATION_REQUIREMENTS,
}: {
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  reservation?: FrontOfficeReservation;
  defaults?: Partial<Pick<FrontOfficeReservation, "room_id" | "primary_guest_id" | "check_in" | "check_out" | "adults" | "children" | "status">>;
  id?: string;
  submitLabel: string;
  compact?: boolean;
  redirectTo?: string;
  t: Dictionary;
  boardTypes?: DefinitionOption[];
  rateTypes?: DefinitionOption[];
  ratePlans?: RatePlanOption[];
  agencies?: DefinitionOption[];
  markets?: DefinitionOption[];
  segments?: DefinitionOption[];
  sources?: DefinitionOption[];
  guestReq?: GuestRequirements;
  resDefaults?: ReservationDefaults;
  resRequirements?: ReservationRequirements;
}) {
  const action = reservation ? updateReservation : createReservation;
  // Name + surname is always enough to open a reservation: a room is optional
  // (assign it later from anywhere) and the guest can be typed instead of picked
  // from the list. So the form is never hard-disabled.
  const disabled = false;
  const checkIn = normalizeDateInput(reservation?.check_in ?? defaults?.check_in);
  const checkOut = normalizeDateInput(reservation?.check_out ?? defaults?.check_out, nextDate(checkIn));
  const f = t.reservationForm;
  return <form id={id} action={action} className={compact ? "grid gap-3" : "grid gap-4 md:grid-cols-4"}>
    {reservation?.id ? <input type="hidden" name="id" value={reservation.id} /> : null}
    {redirectTo ? <input type="hidden" name="redirect_to" value={redirectTo} /> : null}
    <Select name="room_id" label={f.room} defaultValue={reservation?.room_id ?? defaults?.room_id ?? ""}>
      <option value="">{f.selectRoom}</option>
      {rooms.map((room) => <option key={room.id} value={room.id}>{room.number}{room.housekeeping_status === "out_of_order" ? f.outOfOrder : ""}</option>)}
    </Select>
    <Select name="primary_guest_id" label={f.primaryGuest} defaultValue={reservation?.primary_guest_id ?? defaults?.primary_guest_id}>
      <option value="">{f.selectGuest}</option>
      {guests.map((guest) => <option key={guest.id} value={guest.id}>{formatGuestName(guest)}{guest.email ? ` · ${guest.email}` : ""}{guest.phone ? ` · ${guest.phone}` : ""}{guest.vip ? " · VIP" : ""}{guest.blacklist || guest.internal_warning ? " · ⚠" : ""}</option>)}
    </Select>
    {reservation ? null : <Field name="guest_full_name" label={f.newGuestName} placeholder={f.newGuestNamePlaceholder} />}
    {reservation ? null : <div className={compact ? "" : "md:col-span-4"}><NewGuestRequiredFields req={guestReq} /></div>}
    <Field name="check_in" label={f.arrival} type="date" required defaultValue={checkIn} />
    <Field name="check_out" label={f.departure} type="date" required defaultValue={checkOut} min={nextDate(checkIn)} />
    <Select name="board_type_id" label="Board / Pansiyon" defaultValue={(reservation as any)?.board_type_id ?? (reservation ? "" : resDefaults.boardTypeId ?? "")}><option value="">—</option>{boardTypes.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name].filter(Boolean).join(" · ")}</option>)}</Select>
    <Select name="rate_type_id" label="Rate / Fiyat" defaultValue={(reservation as any)?.rate_type_id ?? (reservation ? "" : resDefaults.rateTypeId ?? "")}><option value="">—</option>{rateTypes.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name].filter(Boolean).join(" · ")}</option>)}</Select>
    <Select name="rate_plan_id" label="Rate plan / Preisplan" defaultValue={(reservation as any)?.rate_plan_id ?? ""}><option value="">—</option>{ratePlans.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name, x.currency].filter(Boolean).join(" · ")}</option>)}</Select>
    <Select name="agency_id" label="Agency / Acente" defaultValue={(reservation as any)?.agency_id ?? (reservation ? "" : resDefaults.agencyId ?? "")}><option value="">—</option>{agencies.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name].filter(Boolean).join(" · ")}</option>)}</Select>
    {markets.length ? <Select name="market_id" label={`Market / Pazar${resRequirements.market ? " *" : ""}`} required={resRequirements.market && !reservation} defaultValue={(reservation as any)?.market_id ?? (reservation ? "" : resDefaults.marketId ?? "")}><option value="">—</option>{markets.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name].filter(Boolean).join(" · ")}</option>)}</Select> : null}
    {segments.length ? <Select name="segment_id" label={`Segment${resRequirements.segment ? " *" : ""}`} required={resRequirements.segment && !reservation} defaultValue={(reservation as any)?.segment_id ?? (reservation ? "" : resDefaults.segmentId ?? "")}><option value="">—</option>{segments.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name].filter(Boolean).join(" · ")}</option>)}</Select> : null}
    {sources.length ? <Select name="source_id" label={`Source / Kaynak${resRequirements.source ? " *" : ""}`} required={resRequirements.source && !reservation} defaultValue={(reservation as any)?.source_id ?? (reservation ? "" : resDefaults.sourceId ?? "")}><option value="">—</option>{sources.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name].filter(Boolean).join(" · ")}</option>)}</Select> : null}
    <Field name="adults" label={f.adults} type="number" required defaultValue={reservation?.adults ?? defaults?.adults ?? (reservation ? 1 : resDefaults.adults ?? 1)} min={1} step={1} inputMode="numeric" />
    <Field name="children" label={f.children} type="number" required defaultValue={reservation?.children ?? defaults?.children ?? 0} min={0} step={1} inputMode="numeric" />
    <Select name="status" label={f.status} defaultValue={reservation?.status ?? defaults?.status ?? "confirmed"} disabled={Boolean(reservation)}>
      {reservationStatuses.map((status) => <option key={status} value={status}>{t.status[status]}</option>)}
    </Select>
    <div className={compact ? "" : "md:col-span-2"}><Label htmlFor={id ? `${id}-notes` : "res-notes"}>{f.notes}</Label><Input id={id ? `${id}-notes` : "res-notes"} name="notes" defaultValue={reservation?.notes ?? ""} placeholder={f.notesPlaceholder} /></div>
    <div className="flex flex-wrap items-center gap-2"><Button type="submit" className="md:w-fit" disabled={disabled}>{submitLabel}</Button><Button asChild variant="secondary" href="/guests#new-guest">{t.reservationForm.quickCreateGuest}</Button></div>
  </form>;
}

function Field({ name, label, type = "text", required, defaultValue, min, step, inputMode, placeholder }: { name: string; label: string; type?: string; required?: boolean; defaultValue?: string | number; min?: string | number; step?: string | number; inputMode?: "numeric" | "decimal" | "text"; placeholder?: string }) {
  return <div><Label htmlFor={name}>{label}</Label><Input id={name} name={name} type={type} required={required} defaultValue={defaultValue} min={min} step={step} inputMode={inputMode} placeholder={placeholder} /></div>;
}

function Select(props: { name: string; label: string; required?: boolean; defaultValue?: string; disabled?: boolean; children: React.ReactNode }) {
  return <div><Label htmlFor={props.name}>{props.label}</Label><select id={props.name} name={props.name} defaultValue={props.defaultValue} required={props.required} disabled={props.disabled} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground">{props.children}</select></div>;
}
