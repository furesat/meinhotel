"use client";

// Edit an EXISTING reservation's occupants with the SAME components as create:
// PrimaryGuestPicker (Adult 1) + ReservationOccupants (Adult 2…, Child 1…), both
// SEEDED from the persisted occupant context so every guest loads into its stable
// slot and never migrates on re-render. Dates / room / occupancy are editable.
//
// AUTHORITATIVE ROOMS (item 3): the room list is refreshed from the SERVER on
// every date/adults/children change (loadRooms, excludeReservationId so the
// reservation never conflicts with itself). A monotonic guard drops stale
// responses; the form state is preserved across a refresh. If the currently
// assigned room is invalid for the new inputs its reason is shown and a valid
// selection is required before saving.
//
// The server access (availability + the update action + guest adapters) is
// INJECTED so the panel mounts in a DOM harness with mocks and imports no server
// action itself; the real wiring lives in edit-reservation-occupants-mount.tsx.

import { translateActionMessage } from "@/lib/messages/action-messages";
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { PrimaryGuestPicker } from "@/components/front-office/primary-guest-picker";
import { ReservationOccupants } from "@/components/front-office/reservation-occupants";
import type { GuestPickerAdapters } from "@/components/front-office/guest-picker";
import type { GuestRequirements } from "@/lib/front-office/guest-requirements";
import type { SelectedGuest } from "@/lib/front-office/guest-selection";
import {
  dateValidity,
  selectableRoomOptions,
  type AvailableRoomOption,
  type RoomAvailabilityState,
} from "@/lib/front-office/room-availability";
import type { AvailabilityInput, AvailabilityResult } from "@/server/room-availability/service";
import type { EditOccupantsInitial } from "@/lib/front-office/edit-occupants-initial";
import { PricingPreview, type PreviewFn, type PricingCommitContext } from "@/components/front-office/pricing-preview";
import type { PreviewPricingInput } from "@/server/actions/reservation-pricing-preview";
import type { OccupantPayloadEntry } from "@/lib/front-office/occupant-payload";

export type { EditOccupantsInitial };

type UpdateOccupantsState = { ok: boolean; error?: string; code?: string };
export type UpdateOccupantsAction = (
  state: UpdateOccupantsState,
  formData: FormData,
) => Promise<UpdateOccupantsState> | UpdateOccupantsState;
export type LoadRooms = (input: AvailabilityInput) => Promise<AvailabilityResult>;

/** Optional live-pricing context: the reservation's commercial fields + the
 *  injected preview action; when present the panel shows a live price preview. */
export type EditPricingContext = {
  previewAction: PreviewFn;
  roomTypeId: string | null;
  agencyId: string | null;
  ratePlanId: string | null;
  contractId: string | null;
  boardTypeId: string | null;
  rateTypeId: string | null;
  marketId: string | null;
  segmentId: string | null;
  source: string | null;
  nationality: string | null;
  previousTotalCents: number | null;
  /** Explicit-confirmation commit (intent only; the server recomputes money). */
  commit?: PricingCommitContext;
};

/** True when the accompanying occupant slots differ from what was loaded
 *  (guest, stay nationality or the derived child age). */
function occupantsDifferFromInitial(
  entries: OccupantPayloadEntry[],
  initial: EditOccupantsInitial["accompanying"],
): boolean {
  for (const entry of entries) {
    const seeded = initial[entry.slotKey];
    const seededGuestId = seeded?.guest?.id ?? null;
    if ((entry.guestId ?? null) !== seededGuestId) return true;
    if ((entry.nationality ?? "") !== (seeded?.nationality ?? "")) return true;
    if ((entry.dateOfBirth ?? "") !== (seeded?.dateOfBirth ?? "")) return true;
  }
  // A seeded slot that no longer appears is also a change.
  return Object.keys(initial).some((slotKey) => !entries.some((e) => e.slotKey === slotKey));
}

const INPUT = "h-11 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm";

export function EditReservationOccupants({
  hotelId,
  guestReq,
  adapters,
  loadRooms,
  submitAction,
  initial,
  onSaved,
  pricing,
}: {
  hotelId: string;
  guestReq: GuestRequirements;
  adapters: GuestPickerAdapters;
  /** Authoritative, hotel-scoped room availability (server action in production). */
  loadRooms: LoadRooms;
  /** The atomic occupant-update action (server action in production). */
  submitAction: UpdateOccupantsAction;
  initial: EditOccupantsInitial;
  onSaved?: () => void;
  /** When present, a live server pricing preview is shown under the occupants. */
  pricing?: EditPricingContext;
}) {
  // The INJECTED action is a server action in production and a mock in the DOM
  // harness; it is called directly on submit (a server action is a plain async
  // function client-side), so the panel imports no server action itself.
  const [state, setState] = useState<UpdateOccupantsState>({ ok: false });
  const [pending, setPending] = useState(false);

  const lang = useAppLanguage();
  const s = referenceStrings(lang);
  const eo = s.editOccupants;
  const rs = s.rooms;

  const [guest, setGuest] = useState<SelectedGuest | null>(initial.primaryGuest);
  // Adult 1's STAY nationality, lifted out of the picker so the preview prices
  // with the value currently on screen (and so a change counts as dirty).
  const [primaryNationality, setPrimaryNationality] = useState<string | null>(
    initial.primaryNationality ?? null,
  );
  const [form, setForm] = useState({
    roomId: initial.roomId ?? "",
    checkIn: initial.checkIn,
    checkOut: initial.checkOut,
    adults: String(initial.adults),
    children: String(initial.children),
  });
  const adultsCount = Math.max(1, Number.parseInt(form.adults, 10) || 1);
  const childrenCount = Math.max(0, Number.parseInt(form.children, 10) || 0);

  // Reactive per-slot occupant entries (accompanying), for the live price preview.
  const [occupantEntries, setOccupantEntries] = useState<OccupantPayloadEntry[]>([]);
  const pricingIntent: PreviewPricingInput | null = useMemo(
    () =>
      pricing
        ? {
            checkIn: form.checkIn,
            checkOut: form.checkOut,
            roomId: form.roomId || null,
            // The loaded room type describes the ORIGINAL room. Once another room
            // is selected it is stale, so we send null and let the server resolve
            // the newly chosen room's real type.
            roomTypeId: (form.roomId || "") === (initial.roomId ?? "") ? pricing.roomTypeId : null,
            adults: adultsCount,
            children: childrenCount,
            occupants: [
              { slotKey: "adult-0", kind: "adult", ageAtCheckin: null, dateOfBirth: null, nationality: primaryNationality },
              ...occupantEntries.map((e) => ({
                slotKey: e.slotKey,
                kind: e.kind,
                ageAtCheckin: e.ageAtCheckin ?? null,
                dateOfBirth: e.dateOfBirth ?? null,
              })),
            ],
            agencyId: pricing.agencyId,
            ratePlanId: pricing.ratePlanId,
            contractId: pricing.contractId,
            boardTypeId: pricing.boardTypeId,
            rateTypeId: pricing.rateTypeId,
            marketId: pricing.marketId,
            segmentId: pricing.segmentId,
            source: pricing.source,
            nationality: pricing.nationality,
          }
        : null,
    [pricing, form.checkIn, form.checkOut, form.roomId, adultsCount, childrenCount, occupantEntries, primaryNationality, initial.roomId],
  );

  // Pricing-relevant reservation edits that are NOT yet saved. While any of them
  // differ from the loaded reservation, the pricing commit is disabled: the
  // server prices what the DATABASE holds, so committing now would store a price
  // for a stay shape that does not exist yet.
  const pricingDirty =
    form.checkIn !== initial.checkIn ||
    form.checkOut !== initial.checkOut ||
    (form.roomId || "") !== (initial.roomId ?? "") ||
    adultsCount !== initial.adults ||
    childrenCount !== initial.children ||
    (guest?.id ?? null) !== (initial.primaryGuest?.id ?? null) ||
    (primaryNationality ?? "") !== (initial.primaryNationality ?? "") ||
    occupantsDifferFromInitial(occupantEntries, initial.accompanying);

  // Server availability, refreshed on every stay-parameter change. Starts empty
  // (the current room still shows from `initial` until the first load resolves).
  const [options, setOptions] = useState<AvailableRoomOption[]>([]);
  const reqSeq = useRef(0);
  useEffect(() => {
    if (dateValidity(form.checkIn, form.checkOut) !== "ok") {
      setOptions([]);
      return;
    }
    const seq = (reqSeq.current += 1);
    let alive = true;
    void Promise.resolve(
      loadRooms({
        from: form.checkIn,
        to: form.checkOut,
        adults: adultsCount,
        children: childrenCount,
        excludeReservationId: initial.reservationId,
      }),
    ).then((result) => {
      // Drop a stale (superseded) response: only the newest request may write.
      if (!alive || seq !== reqSeq.current) return;
      if (result.ok) setOptions(result.options);
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.checkIn, form.checkOut, adultsCount, childrenCount]);

  const selectable = useMemo(() => selectableRoomOptions(options), [options]);
  const currentOption = form.roomId ? options.find((r) => r.id === form.roomId) ?? null : null;
  // The current room is invalid when the server resolved it to a non-available
  // state for the new inputs. (Before the first load, currentOption is null and
  // we optimistically keep the assignment shown.)
  const currentInvalid = Boolean(currentOption && currentOption.state !== "available");
  const currentNumber = currentOption?.number ?? initial.roomNumber ?? form.roomId;

  function roomStateLabel(stateValue: RoomAvailabilityState): string {
    switch (stateValue) {
      case "occupied": return rs.occupied;
      case "out_of_order": return rs.outOfOrder;
      case "maintenance_block": return rs.maintenanceBlock;
      case "not_inspected": return rs.notInspected;
      case "inactive": return rs.inactive;
      case "wrong_type": return rs.wrongType;
      case "adult_capacity": return rs.adultCapacity;
      case "child_capacity": return rs.childCapacity;
      case "total_capacity": return rs.totalCapacity;
      case "below_min": return rs.belowMin;
      case "dates_required": return rs.datesRequired;
      case "invalid_date_range": return rs.invalidDates;
      default: return rs.unavailable;
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || currentInvalid) return; // a valid room selection is required
    const formData = new FormData(event.currentTarget);
    setPending(true);
    try {
      const result = await submitAction(state, formData);
      setState(result);
      if (result.ok) onSaved?.();
    } catch {
      setState({ ok: false, error: s.errors.unknown });
    } finally {
      setPending(false);
    }
  }

  function setField<K extends keyof typeof form>(key: K, value: string) {
    setForm((cur) => {
      const next = { ...cur, [key]: value };
      if (key === "checkIn" && next.checkOut <= value) next.checkOut = form.checkOut; // keep valid ordering
      return next;
    });
  }

  return (
    <form onSubmit={handleSubmit} className="grid gap-3" data-testid="edit-occupants">
      <input type="hidden" name="id" value={initial.reservationId} />
      {/* Optimistic concurrency: the version we loaded. A concurrent change makes
          the server reject with reservation_update_conflict (nothing is written). */}
      <input type="hidden" name="expected_updated_at" value={initial.updatedAt ?? ""} />
      <div>
        <span className="mb-1 block text-sm font-medium">{s.occupants.primaryHeading}</span>
        <PrimaryGuestPicker
          hotelId={hotelId}
          initialGuests={[]}
          value={guest}
          onChange={setGuest}
          adapters={adapters}
          guestReq={guestReq}
          initialNationality={initial.primaryNationality}
          initialPhone={initial.primaryPhone}
          initialEmail={initial.primaryEmail}
          initialContactEnabled={Boolean(initial.primaryPhone || initial.primaryEmail)}
          onNationalityChange={setPrimaryNationality}
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="text-sm"><span className="mb-1 block font-medium">{eo.checkIn}</span>
          <input type="date" name="check_in" required value={form.checkIn} onChange={(e) => setField("checkIn", e.target.value)} className={INPUT} data-testid="edit-checkin" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">{eo.checkOut}</span>
          <input type="date" name="check_out" required min={form.checkIn} value={form.checkOut} onChange={(e) => setField("checkOut", e.target.value)} className={INPUT} data-testid="edit-checkout" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">{eo.adults}</span>
          <input type="number" name="adults" required min={1} value={form.adults} onChange={(e) => setField("adults", e.target.value)} className={INPUT} data-testid="edit-adults" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">{eo.children}</span>
          <input type="number" name="children" required min={0} value={form.children} onChange={(e) => setField("children", e.target.value)} className={INPUT} data-testid="edit-children" /></label>
      </div>
      <label className="text-sm"><span className="mb-1 block font-medium">{eo.room}</span>
        <select name="room_id" value={form.roomId} onChange={(e) => setField("roomId", e.target.value)} className={INPUT} data-testid="edit-room">
          <option value="">{eo.noRoom}</option>
          {selectable.map((r) => <option key={r.id} value={r.id}>{r.number}</option>)}
          {form.roomId && !selectable.some((r) => r.id === form.roomId) ? (
            <option value={form.roomId}>
              {currentNumber} · {currentInvalid && currentOption ? roomStateLabel(currentOption.state) : eo.current}
            </option>
          ) : null}
        </select>
      </label>
      {currentInvalid ? (
        <p role="alert" className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-2 text-sm text-[var(--pms-red)]" data-testid="edit-room-invalid">
          {rs.selectedUnavailable}
        </p>
      ) : null}

      <ReservationOccupants
        hotelId={hotelId}
        checkIn={form.checkIn}
        adults={adultsCount}
        childrenCount={childrenCount}
        adapters={adapters}
        initialAssignments={initial.accompanying}
        onOccupancyChange={(a, c) => setForm((cur) => ({ ...cur, adults: String(a), children: String(c) }))}
        onOccupantsChange={setOccupantEntries}
      />

      {pricing && pricingIntent ? (
        <PricingPreview
          intent={pricingIntent}
          previewAction={pricing.previewAction}
          previousTotalCents={pricing.previousTotalCents}
          commit={pricing.commit ? { ...pricing.commit, dirty: pricingDirty } : undefined}
        />
      ) : null}

      {state.error && !state.ok ? (
        <p role="alert" className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-2 text-sm text-[var(--pms-red)]" data-testid="edit-error">{translateActionMessage(state.error, lang)}</p>
      ) : null}
      <button type="submit" disabled={pending || currentInvalid} className="justify-self-end rounded-lg bg-[var(--pms-accent-fill)] px-5 py-2 font-semibold text-white disabled:opacity-50" data-testid="edit-save">
        {pending ? s.actions.saving : eo.submit}
      </button>
    </form>
  );
}
