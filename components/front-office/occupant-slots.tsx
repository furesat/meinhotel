"use client";

// Occupancy-first accompanying-guest slots for the reception quick reservation
// (#15 / Part 10, on the surface whose server contract supports it). The number
// of slots is DERIVED from adults + children — change the counts and the slots
// appear/disappear. Slot data is keyed by a STABLE slot key and retained in
// state, so reducing a count never silently loses a typed guest: the data stays
// (restorable by raising the count) and a warning names the affected occupant.
//
// Each active slot emits the server-compatible `additional_<i>_*` fields the
// reception action already reads (first/last name), plus `_dob` (persisted onto
// the created guest via PmsAdditionalGuest.date_of_birth) and `_nationality`.
// The reception quick form supports up to 4 accompanying guests; beyond that a
// note points to the full card.

import { useMemo, useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { accompanyingSlots, type OccupantSlot } from "@/lib/front-office/occupancy-slots";

const MAX_ACCOMPANYING = 4; // reception RPC (collectAdditionalGuests) supports 4

type SlotData = { firstName: string; lastName: string; dob: string; nationality: string };
const EMPTY: SlotData = { firstName: "", lastName: "", dob: "", nationality: "" };

const FIELD =
  "h-10 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)] outline-none focus:border-[var(--pms-accent)]";

export function OccupantSlots({
  adults,
  childrenCount,
}: {
  adults: number;
  childrenCount: number;
}) {
  const strings = referenceStrings(useAppLanguage()).occupants;
  // Retained per-slot data, keyed by stable slot key — survives count changes.
  const [data, setData] = useState<Record<string, SlotData>>({});

  const slots = useMemo(() => accompanyingSlots(adults, childrenCount), [adults, childrenCount]);
  const activeSlots = accompanyingSlots(adults, childrenCount, MAX_ACCOMPANYING);
  const activeKeys = new Set(activeSlots.map((slot) => slot.key));

  // Filled slots that are currently hidden (count reduced) — data is retained,
  // never discarded; name them so nothing is lost silently.
  const hiddenFilled = Object.entries(data).filter(
    ([key, value]) => !activeKeys.has(key) && (value.firstName.trim() || value.lastName.trim() || value.dob),
  );

  function label(slot: OccupantSlot): string {
    const n = slot.kind === "adult" ? slot.index + 1 : slot.index + 1;
    return (slot.kind === "adult" ? strings.adult : strings.child).replace("{n}", String(n));
  }

  function set(key: string, patch: Partial<SlotData>) {
    setData((current) => ({ ...current, [key]: { ...(current[key] ?? EMPTY), ...patch } }));
  }

  if (activeSlots.length === 0 && hiddenFilled.length === 0) return null;

  return (
    <div className="grid gap-2">
      <p className="text-xs font-semibold text-[var(--pms-text-dim)]">{strings.heading}</p>
      {activeSlots.map((slot, position) => {
        const index = position + 1; // additional_1.._4
        const value = data[slot.key] ?? EMPTY;
        const isChild = slot.kind === "child";
        return (
          <div key={slot.key} className="grid gap-2 rounded-xl border border-[var(--pms-border)] p-2">
            <div className="flex items-center gap-2">
              <span className="text-xs font-semibold">{label(slot)}</span>
              {isChild ? <span className="text-[10px] text-[var(--pms-amber)]">{strings.childAgeHint}</span> : null}
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <input
                name={`additional_${index}_first_name`}
                value={value.firstName}
                onChange={(event) => set(slot.key, { firstName: event.target.value })}
                placeholder={strings.firstName}
                className={FIELD}
              />
              <input
                name={`additional_${index}_last_name`}
                value={value.lastName}
                onChange={(event) => set(slot.key, { lastName: event.target.value })}
                placeholder={strings.lastName}
                className={FIELD}
              />
              {isChild ? (
                <label className="text-xs text-[var(--pms-text-dim)]">
                  <span className="mb-1 block">{strings.dateOfBirth}</span>
                  <input
                    type="date"
                    name={`additional_${index}_dob`}
                    value={value.dob}
                    onChange={(event) => set(slot.key, { dob: event.target.value })}
                    className={FIELD}
                  />
                </label>
              ) : null}
              <input
                name={`additional_${index}_nationality`}
                value={value.nationality}
                onChange={(event) => set(slot.key, { nationality: event.target.value })}
                placeholder={strings.nationality}
                className={FIELD}
              />
            </div>
          </div>
        );
      })}
      {slots.length > MAX_ACCOMPANYING ? (
        <p className="text-xs text-[var(--pms-text-dim)]">{strings.capacityNote}</p>
      ) : null}
      {hiddenFilled.length ? (
        <p className="rounded-lg border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] px-2 py-1.5 text-xs text-[var(--pms-amber)]">
          {strings.removedWarning}{" "}
          {hiddenFilled
            .map(([, value]) => `${value.firstName} ${value.lastName}`.trim() || "—")
            .join(", ")}
        </p>
      ) : null}
    </div>
  );
}
