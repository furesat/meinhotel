"use client";

// Occupancy-first accompanying-occupant section. Every slot is a real GuestPicker
// (search/select/create/edit/full-card) plus an ISO nationality picker and, for
// children, a date of birth with the age-at-check-in derived against the stay.
//
// The committed value is a STRICT JSON `occupants` payload (hidden input) that
// lists EVERY active accompanying slot exactly once (an unnamed slot carries a
// null guest) and links existing guests by id while carrying their stay context;
// the server parses it, validates the exact slot set, and hands it to the
// reservation aggregate transaction.
//
// Reducing the occupancy is a REAL confirmation state machine (no window.confirm):
// when a reduction would discard meaningful occupant data the committed count is
// kept, the affected slots stay visible, and a custom dialog names the occupants.
// Cancel keeps everything; Confirm commits the smaller occupancy and drops the
// affected assignments while the remaining guests keep their stable slots.

import { useEffect, useMemo, useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings, type ReferenceStrings } from "@/lib/reference-management/i18n";
import { getCountryOptions } from "@/lib/countries";
import { GuestPicker, type GuestPickerAdapters } from "@/components/front-office/guest-picker";
import { accompanyingSlots, resolveChildAge } from "@/lib/front-office/occupancy-slots";
import { buildOccupantsPayload, type OccupantPayloadEntry } from "@/lib/front-office/occupant-payload";
import type { SelectedGuest, GuestSearchRow } from "@/lib/front-office/guest-selection";

export type Assignment = { guest: SelectedGuest | null; nationality: string; dateOfBirth: string };
const EMPTY: Assignment = { guest: null, nationality: "", dateOfBirth: "" };

/** A slot holds meaningful data if it would be a loss to silently discard it. */
function hasData(a: Assignment | undefined): boolean {
  return Boolean(a && (a.guest || a.nationality.trim() || a.dateOfBirth.trim()));
}

function slotLabel(kind: "adult" | "child", index: number, strings: ReferenceStrings["occupants"]): string {
  return (kind === "child" ? strings.child : strings.adult).replace("{n}", String(index + 1));
}

export function ReservationOccupants({
  hotelId,
  checkIn,
  adults,
  childrenCount,
  adapters,
  initialGuests = [],
  initialAssignments,
  fullCardHref = (id) => `/guests?selected=${id}`,
  onOccupancyChange,
  onOccupantsChange,
}: {
  hotelId: string;
  checkIn: string;
  adults: number;
  childrenCount: number;
  adapters: GuestPickerAdapters;
  initialGuests?: GuestSearchRow[];
  /** Seed the accompanying slots when EDITING an existing reservation. Keyed by
   *  stable slot_key so a guest always loads into the same slot (Adult 2, Child
   *  1, …) and never migrates on re-render. */
  initialAssignments?: Record<string, Assignment>;
  fullCardHref?: (id: string) => string;
  /** Sync the parent's occupancy inputs when a reduction is reverted/committed. */
  onOccupancyChange?: (adults: number, children: number) => void;
  /** Live per-slot occupant entries (kind + derived child age) for pricing. */
  onOccupantsChange?: (entries: OccupantPayloadEntry[]) => void;
}) {
  const lang = useAppLanguage();
  const strings = referenceStrings(lang).occupants;
  const countryOptions = useMemo(() => getCountryOptions(lang), [lang]);
  const [data, setData] = useState<Record<string, Assignment>>(() => initialAssignments ?? {});

  // The occupancy the section is ACTUALLY rendering. The parent's adults/children
  // are the REQUESTED occupancy; a reduction that would lose data is gated below,
  // so `committed` can trail the request until the user confirms.
  const [committed, setCommitted] = useState({ adults, children: childrenCount });
  const [pendingReduce, setPendingReduce] = useState<{ adults: number; children: number; names: string[] } | null>(null);

  const slots = useMemo(
    () => accompanyingSlots(committed.adults, committed.children),
    [committed.adults, committed.children],
  );

  // Reconcile a requested occupancy change against the committed one.
  useEffect(() => {
    if (adults === committed.adults && childrenCount === committed.children) return;
    const nextKeys = new Set(accompanyingSlots(adults, childrenCount).map((s) => s.key));
    const removed = slots.filter((s) => !nextKeys.has(s.key) && hasData(data[s.key]));
    if (removed.length === 0) {
      // No data would be lost — adopt the new occupancy immediately.
      setCommitted({ adults, children: childrenCount });
      setPendingReduce(null);
      return;
    }
    // A reduction WOULD discard occupant data: keep the committed occupancy (slots
    // stay visible), revert the parent's inputs, and ask for explicit confirmation.
    setPendingReduce({
      adults,
      children: childrenCount,
      names: removed.map((s) => data[s.key]?.guest?.displayName ?? slotLabel(s.kind, s.index, strings)),
    });
    onOccupancyChange?.(committed.adults, committed.children);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adults, childrenCount]);

  function patch(key: string, next: Partial<Assignment>) {
    setData((current) => ({ ...current, [key]: { ...(current[key] ?? EMPTY), ...next } }));
  }

  function selectGuest(key: string, kind: "adult" | "child", guest: SelectedGuest | null) {
    // Prefill stay context from the guest profile WITHOUT rewriting the profile:
    // nationality for everyone, and date of birth for a child (so the age at
    // check-in derives immediately). Editing these here is stay context only.
    setData((current) => {
      const prev = current[key] ?? EMPTY;
      return {
        ...current,
        [key]: {
          guest,
          nationality: prev.nationality || guest?.nationality || "",
          dateOfBirth: kind === "child" ? prev.dateOfBirth || guest?.dateOfBirth || "" : prev.dateOfBirth,
        },
      };
    });
  }

  function confirmReduce() {
    if (!pendingReduce) return;
    const keep = new Set(accompanyingSlots(pendingReduce.adults, pendingReduce.children).map((s) => s.key));
    setData((current) => {
      const next: Record<string, Assignment> = {};
      for (const [key, value] of Object.entries(current)) if (keep.has(key)) next[key] = value;
      return next;
    });
    setCommitted({ adults: pendingReduce.adults, children: pendingReduce.children });
    onOccupancyChange?.(pendingReduce.adults, pendingReduce.children);
    setPendingReduce(null);
  }

  function cancelReduce() {
    // The parent's inputs were already reverted to `committed` when the dialog
    // opened — nothing to restore, just dismiss.
    setPendingReduce(null);
  }

  // The payload lists EVERY committed accompanying slot exactly once (unnamed
  // slots carry a null guest), with stay context and the derived child age.
  const entries = useMemo<OccupantPayloadEntry[]>(
    () =>
      slots.map((slot): OccupantPayloadEntry => {
        const a = data[slot.key] ?? EMPTY;
        const derivedAge =
          slot.kind === "child"
            ? resolveChildAge({ key: slot.key, dateOfBirth: a.dateOfBirth || null, ageAtCheckin: null }, checkIn)
            : null;
        return {
          slotKey: slot.key,
          kind: slot.kind,
          guestId: a.guest?.id ?? null,
          firstName: a.guest?.firstName ?? null,
          lastName: a.guest?.lastName ?? null,
          nationality: a.nationality || null,
          dateOfBirth: a.dateOfBirth || null,
          ageAtCheckin: derivedAge,
        };
      }),
    [slots, data, checkIn],
  );
  const payload = useMemo(() => buildOccupantsPayload(entries), [entries]);

  // Reactively surface the committed occupant entries (per-slot kind + child age)
  // so a parent can drive a live pricing preview as ages/occupancy change.
  useEffect(() => {
    onOccupantsChange?.(entries);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries]);

  if (slots.length === 0 && !pendingReduce) {
    return <input type="hidden" name="occupants" value="[]" />;
  }

  return (
    <div className="grid gap-2" data-testid="occupants">
      <input type="hidden" name="occupants" value={payload} />
      <p className="text-xs font-semibold text-[var(--pms-text-dim)]">{strings.heading}</p>
      {slots.map((slot) => {
        const a = data[slot.key] ?? EMPTY;
        const isChild = slot.kind === "child";
        const derivedAge = isChild
          ? resolveChildAge({ key: slot.key, dateOfBirth: a.dateOfBirth || null, ageAtCheckin: null }, checkIn)
          : null;
        const label = slotLabel(slot.kind, slot.index, strings);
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
              onChange={(guest) => selectGuest(slot.key, slot.kind, guest)}
              adapters={adapters}
              initialGuests={initialGuests}
              fullCardHref={fullCardHref}
              prefillNationality={a.nationality || null}
              context={{ kind: slot.kind, showNationality: true, showDateOfBirth: isChild }}
              testId={`occ-${slot.key}`}
            />
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-xs text-[var(--pms-text-dim)]">
                <span className="mb-1 block">{strings.nationality}</span>
                <select
                  value={a.nationality}
                  onChange={(event) => patch(slot.key, { nationality: event.target.value })}
                  className="h-11 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)]"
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
                    className="h-11 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)]"
                    data-testid={`occ-${slot.key}-dob`}
                  />
                </label>
              ) : null}
            </div>
          </div>
        );
      })}

      {pendingReduce ? (
        <div
          className="grid gap-1.5 rounded-xl border border-[var(--pms-amber)] bg-[var(--pms-amber-soft)] p-2"
          role="alertdialog"
          aria-label={strings.reduceQuestion}
          data-testid="occ-reduce-confirm"
        >
          <p className="text-xs font-semibold text-[var(--pms-amber)]">{strings.reduceQuestion}</p>
          <p className="text-xs text-[var(--pms-amber)]">
            {strings.removedWarning} {pendingReduce.names.join(", ")}
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={cancelReduce}
              className="min-h-11 rounded-lg border border-[var(--pms-border)] bg-[var(--pms-panel)] px-3 py-2 text-xs font-semibold"
              data-testid="occ-reduce-cancel"
            >
              {strings.keepOccupancy}
            </button>
            <button
              type="button"
              onClick={confirmReduce}
              className="min-h-11 rounded-lg border border-[var(--pms-amber)] px-3 py-2 text-xs font-semibold text-[var(--pms-amber)]"
              data-testid="occ-reduce-accept"
            >
              {strings.confirmRemove}
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
