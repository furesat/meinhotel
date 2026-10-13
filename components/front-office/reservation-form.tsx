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
import { ManagedReferenceField } from "@/components/reference/managed-reference-field";
import { composeLabel } from "@/lib/reference-management/options";
import type { ReferenceOption } from "@/lib/reference-management/types";

type RoomOption = { id: string; number: string; housekeeping_status: string };
type DefinitionOption = { id: string; code?: string | null; name: string };
type RatePlanOption = DefinitionOption;

// Adapt a preloaded definition list to the reference-picker option shape. The
// preloaded lists are already active-only, so `active` defaults to true; a
// selected-but-inactive record is re-materialized by the picker on edit.
function toRefOptions(items: DefinitionOption[]): ReferenceOption[] {
  return items.map((item) => ({ id: item.id, label: composeLabel(item.code, item.name), code: item.code ?? null, active: true }));
}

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
  segmentGroups = [],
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
  segmentGroups?: DefinitionOption[];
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
  return <form id={id} action={action} className={compact ? "grid min-w-0 gap-3" : "grid min-w-0 gap-4 md:grid-cols-4"}>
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
    <ManagedReferenceField name="board_type_id" entityKey="board_type" label="Board / Pansiyon" options={toRefOptions(boardTypes)} defaultValue={(reservation as any)?.board_type_id ?? (reservation ? "" : resDefaults.boardTypeId ?? "")} />
    <ManagedReferenceField name="rate_type_id" entityKey="rate_type" label="Rate / Fiyat" options={toRefOptions(rateTypes)} defaultValue={(reservation as any)?.rate_type_id ?? (reservation ? "" : resDefaults.rateTypeId ?? "")} />
    <Select name="rate_plan_id" label={f.ratePlan} defaultValue={(reservation as any)?.rate_plan_id ?? ""}><option value="">—</option>{ratePlans.map((x) => <option key={x.id} value={x.id}>{[x.code, x.name].filter(Boolean).join(" · ")}</option>)}</Select>
    <ManagedReferenceField name="agency_id" entityKey="agency" label="Agency / Acente" options={toRefOptions(agencies)} defaultValue={(reservation as any)?.agency_id ?? (reservation ? "" : resDefaults.agencyId ?? "")} />
    {/* Always rendered — even with zero options — so an authorized user can
        create the FIRST market/segment/source inline (empty-list state, #6). */}
    <ManagedReferenceField name="market_id" entityKey="market" label="Market / Pazar" required={resRequirements.market && !reservation} options={toRefOptions(markets)} defaultValue={(reservation as any)?.market_id ?? (reservation ? "" : resDefaults.marketId ?? "")} />
    <ManagedReferenceField name="segment_id" entityKey="segment" label="Segment" required={resRequirements.segment && !reservation} options={toRefOptions(segments)} referenceOptions={{ segment_group: toRefOptions(segmentGroups) }} defaultValue={(reservation as any)?.segment_id ?? (reservation ? "" : resDefaults.segmentId ?? "")} />
    <ManagedReferenceField name="source_id" entityKey="source_code" label="Source / Kaynak" required={resRequirements.source && !reservation} options={toRefOptions(sources)} defaultValue={(reservation as any)?.source_id ?? (reservation ? "" : resDefaults.sourceId ?? "")} />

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
  // min-w-0: grid items default to their content width; iOS date inputs are wide
  // and pushed the phone form past the screen edge.
  return <div className="min-w-0"><Label htmlFor={name}>{label}</Label><Input id={name} name={name} type={type} required={required} defaultValue={defaultValue} min={min} step={step} inputMode={inputMode} placeholder={placeholder} className={type === "date" ? "min-w-0 appearance-none" : undefined} /></div>;
}

function Select(props: { name: string; label: string; required?: boolean; defaultValue?: string; disabled?: boolean; children: React.ReactNode }) {
  return <div className="min-w-0"><Label htmlFor={props.name}>{props.label}</Label><select id={props.name} name={props.name} defaultValue={props.defaultValue} required={props.required} disabled={props.disabled} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm disabled:cursor-not-allowed disabled:bg-muted disabled:text-muted-foreground">{props.children}</select></div>;
}
