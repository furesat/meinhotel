"use client";

// Occupancy-first accompanying-occupant section (#Part 10). Every slot is a real
// GuestPicker (search/select/create/edit/full-card) — no plain name inputs, no
// native select for guest search — plus an ISO nationality picker and, for
// children, a date of birth with the age-at-check-in derived against the stay.
//
// The committed value is a strict JSON `occupants` payload (hidden input) that
// links existing guests by id and carries stay context; the server parses and
// validates it (any length, no 4-cap). Slot identity is stable, so a guest never
// migrates between slots. Reducing the occupancy never silently discards a
// selected guest: the data is retained and a custom confirmation names the
// affected occupants.

import { useMemo, useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { getCountryOptions } from "@/lib/countries";
import { GuestPicker, type GuestPickerAdapters } from "@/components/front-office/guest-picker";
import { accompanyingSlots, resolveChildAge } from "@/lib/front-office/occupancy-slots";
import { buildOccupantsPayload, type OccupantPayloadEntry } from "@/lib/front-office/occupant-payload";
import type { SelectedGuest, GuestSearchRow } from "@/lib/front-office/guest-selection";

type Assignment = { guest: SelectedGuest | null; nationality: string; dateOfBirth: string; ageAtCheckin: string };
const EMPTY: Assignment = { guest: null, nationality: "", dateOfBirth: "", ageAtCheckin: "" };

export function ReservationOccupants({
  hotelId,
  checkIn,
  adults,
  childrenCount,
  adapters,
  initialGuests = [],
  fullCardHref = (id) => `/guests?selected=${id}`,
}: {
  hotelId: string;
  checkIn: string;
  adults: number;
  childrenCount: number;
  adapters: GuestPickerAdapters;
  initialGuests?: GuestSearchRow[];
  fullCardHref?: (id: string) => string;
}) {
  const lang = useAppLanguage();
  const strings = referenceStrings(lang).occupants;
  const countryOptions = useMemo(() => getCountryOptions(lang), [lang]);
  const [data, setData] = useState<Record<string, Assignment>>({});

  const slots = useMemo(() => accompanyingSlots(adults, childrenCount), [adults, childrenCount]);
  const activeKeys = new Set(slots.map((slot) => slot.key));

  // Filled-but-now-hidden slots (occupancy reduced) — retained, named for a
  // custom confirmation instead of a silent discard.
  const hiddenFilled = Object.entries(data).filter(
    ([key, value]) => !activeKeys.has(key) && (value.guest || value.dateOfBirth.trim() || value.ageAtCheckin.trim()),
  );

  function patch(key: string, next: Partial<Assignment>) {
    setData((current) => ({ ...current, [key]: { ...(current[key] ?? EMPTY), ...next } }));
  }

  function selectGuest(key: string, guest: SelectedGuest | null) {
    // Prefill nationality from the guest profile (stay-context copy only; editing
    // it here never rewrites the profile — that is the pencil/edit action).
    patch(key, { guest, ...(guest?.nationality ? { nationality: guest.nationality } : {}) });
  }

  const payload = useMemo(() => {
    const entries: OccupantPayloadEntry[] = slots
      .map((slot): OccupantPayloadEntry | null => {
        const a = data[slot.key] ?? EMPTY;
        if (!a.guest) return null; // only filled slots are submitted
        return {
          slotKey: slot.key,
          kind: slot.kind,
          guestId: a.guest.id,
          firstName: a.guest.firstName,
          lastName: a.guest.lastName,
          nationality: a.nationality || null,
          dateOfBirth: a.dateOfBirth || null,
          ageAtCheckin: a.ageAtCheckin ? Number(a.ageAtCheckin) : null,
        };
      })
      .filter((entry): entry is OccupantPayloadEntry => entry !== null);
    return buildOccupantsPayload(entries);
  }, [slots, data]);

  if (slots.length === 0 && hiddenFilled.length === 0) {
    return <input type="hidden" name="occupants" value="[]" />;
  }

  return (
    <div className="grid gap-2" data-testid="occupants">
      <input type="hidden" name="occupants" value={payload} />
      <p className="text-xs font-semibold text-[var(--pms-text-dim)]">{strings.heading}</p>
      {slots.map((slot) => {
        const a = data[slot.key] ?? EMPTY;
        const isChild = slot.kind === "child";
        const derivedAge = isChild ? resolveChildAge({ key: slot.key, dateOfBirth: a.dateOfBirth || null, ageAtCheckin: a.ageAtCheckin ? Number(a.ageAtCheckin) : null }, checkIn) : null;
        const label = (isChild ? strings.child : strings.adult).replace("{n}", String(slot.index + 1));
        const ageMissing = isChild && derivedAge == null;
        return (
          <div key={slot.key} className="grid gap-2 rounded-xl border border-[var(--pms-border)] p-2" data-testid={`occ-${slot.key}`}>
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">{label}</span>
              {ageMissing ? <span className="text-[10px] text-[var(--pms-amber)]" data-testid={`occ-${slot.key}-agewarn`}>{strings.childAgeHint}</span> : null}
            </div>
            <GuestPicker
              hotelId={hotelId}
              value={a.guest}
              onChange={(guest) => selectGuest(slot.key, guest)}
              adapters={adapters}
              initialGuests={initialGuests}
              fullCardHref={fullCardHref}
              prefillNationality={a.nationality || null}
              testId={`occ-${slot.key}`}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs text-[var(--pms-text-dim)]">
                <span className="mb-1 block">{strings.nationality}</span>
                <select
                  value={a.nationality}
                  onChange={(event) => patch(slot.key, { nationality: event.target.value })}
                  className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)]"
                  data-testid={`occ-${slot.key}-nat`}
                >
                  <option value="">—</option>
                  {countryOptions.map(([code, name]) => (
                    <option key={code} value={code}>{name}</option>
                  ))}
                </select>
              </label>
              {isChild ? (
                <label className="text-xs text-[var(--pms-text-dim)]">
                  <span className="mb-1 block">{strings.dateOfBirth}{derivedAge != null ? ` · ${derivedAge}` : ""}</span>
                  <input
                    type="date"
                    value={a.dateOfBirth}
                    onChange={(event) => patch(slot.key, { dateOfBirth: event.target.value })}
                    className="h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)]"
                    data-testid={`occ-${slot.key}-dob`}
                  />
                </label>
              ) : null}
            </div>
          </div>
        );
      })}

      {hiddenFilled.length ? (
        <div className="grid gap-1.5 rounded-xl border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] p-2" role="alertdialog" aria-label={strings.removedWarning} data-testid="occ-remove-confirm">
          <p className="text-xs font-semibold text-[var(--pms-amber)]">
            {strings.removedWarning}{" "}
            {hiddenFilled.map(([, value]) => value.guest?.displayName ?? "—").join(", ")}
          </p>
          <button
            type="button"
            onClick={() => setData((current) => {
              const next = { ...current };
              for (const [key] of hiddenFilled) delete next[key];
              return next;
            })}
            className="justify-self-start rounded-lg border border-[var(--pms-amber)] px-2 py-1 text-xs font-semibold text-[var(--pms-amber)]"
            data-testid="occ-remove-confirm-accept"
          >
            {strings.confirmRemove}
          </button>
        </div>
      ) : null}
    </div>
  );
}
