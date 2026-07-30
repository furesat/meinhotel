"use client";

// Edit an EXISTING reservation's occupants with the SAME components as create:
// PrimaryGuestPicker (Adult 1) + ReservationOccupants (Adult 2…, Child 1…), both
// SEEDED from the persisted occupant context so every guest loads into its stable
// slot and never migrates on re-render. Dates / room / occupancy are editable;
// the room list refreshes from the canonical availability service excluding THIS
// reservation (no self-conflict). Submits atomically via updateReservationOccupants
// (insert/update/remove slots, locked-history protection, all-or-nothing).

import { useActionState, useEffect, useMemo, useState } from "react";
import { PrimaryGuestPicker } from "@/components/front-office/primary-guest-picker";
import { ReservationOccupants, type Assignment } from "@/components/front-office/reservation-occupants";
import type { GuestPickerAdapters } from "@/components/front-office/guest-picker";
import type { GuestRequirements } from "@/lib/front-office/guest-requirements";
import type { SelectedGuest } from "@/lib/front-office/guest-selection";
import { updateReservationOccupants } from "@/server/actions/reservation-occupants";
import {
  buildAvailableRoomOptions,
  selectableRoomOptions,
  type AvailableRoomOption,
  type StayBlock,
} from "@/lib/front-office/room-availability";

type RoomRow = Parameters<typeof buildAvailableRoomOptions>[0][number];

export type EditOccupantsInitial = {
  reservationId: string;
  roomId: string | null;
  checkIn: string;
  checkOut: string;
  adults: number;
  children: number;
  primaryGuest: SelectedGuest | null;
  primaryNationality: string | null;
  primaryPhone: string | null;
  primaryEmail: string | null;
  accompanying: Record<string, Assignment>;
};

const INPUT = "h-11 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm";

export function EditReservationOccupants({
  hotelId,
  guestReq,
  adapters,
  rooms,
  roomBlocks,
  initial,
  onSaved,
}: {
  hotelId: string;
  guestReq: GuestRequirements;
  adapters: GuestPickerAdapters;
  rooms: RoomRow[];
  roomBlocks: StayBlock[];
  initial: EditOccupantsInitial;
  onSaved?: () => void;
}) {
  const [state, action, pending] = useActionState(updateReservationOccupants, { ok: false } as { ok: boolean; error?: string; code?: string });
  const [guest, setGuest] = useState<SelectedGuest | null>(initial.primaryGuest);
  const [form, setForm] = useState({
    roomId: initial.roomId ?? "",
    checkIn: initial.checkIn,
    checkOut: initial.checkOut,
    adults: String(initial.adults),
    children: String(initial.children),
  });
  const adultsCount = Math.max(1, Number.parseInt(form.adults, 10) || 1);
  const childrenCount = Math.max(0, Number.parseInt(form.children, 10) || 0);

  // Canonical availability EXCLUDING this reservation (no self-conflict); the
  // current room stays visible even if now full so the value never disappears.
  const roomOptions: AvailableRoomOption[] = useMemo(
    () => buildAvailableRoomOptions(rooms, roomBlocks, {
      from: form.checkIn, to: form.checkOut,
      adults: adultsCount, children: childrenCount,
      excludeReservationId: initial.reservationId,
    }),
    [rooms, roomBlocks, form.checkIn, form.checkOut, adultsCount, childrenCount, initial.reservationId],
  );
  const selectable = useMemo(() => selectableRoomOptions(roomOptions), [roomOptions]);
  const currentVisible = form.roomId && !selectable.some((r) => r.id === form.roomId);

  useEffect(() => {
    if (state.ok) onSaved?.();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.ok]);

  function setField<K extends keyof typeof form>(key: K, value: string) {
    setForm((cur) => {
      const next = { ...cur, [key]: value };
      if (key === "checkIn" && next.checkOut <= value) next.checkOut = form.checkOut; // keep valid ordering
      return next;
    });
  }

  return (
    <form action={action} className="grid gap-3" data-testid="edit-occupants">
      <input type="hidden" name="id" value={initial.reservationId} />
      <div>
        <span className="mb-1 block text-sm font-medium">Misafir · Yetişkin 1</span>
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
        />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <label className="text-sm"><span className="mb-1 block font-medium">Giriş</span>
          <input type="date" name="check_in" required value={form.checkIn} onChange={(e) => setField("checkIn", e.target.value)} className={INPUT} data-testid="edit-checkin" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">Çıkış</span>
          <input type="date" name="check_out" required min={form.checkIn} value={form.checkOut} onChange={(e) => setField("checkOut", e.target.value)} className={INPUT} data-testid="edit-checkout" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">Yetişkin</span>
          <input type="number" name="adults" required min={1} value={form.adults} onChange={(e) => setField("adults", e.target.value)} className={INPUT} data-testid="edit-adults" /></label>
        <label className="text-sm"><span className="mb-1 block font-medium">Çocuk</span>
          <input type="number" name="children" required min={0} value={form.children} onChange={(e) => setField("children", e.target.value)} className={INPUT} data-testid="edit-children" /></label>
      </div>
      <label className="text-sm"><span className="mb-1 block font-medium">Oda</span>
        <select name="room_id" value={form.roomId} onChange={(e) => setField("roomId", e.target.value)} className={INPUT} data-testid="edit-room">
          <option value="">Odasız</option>
          {selectable.map((r) => <option key={r.id} value={r.id}>{r.number}</option>)}
          {currentVisible ? <option value={form.roomId}>{rooms.find((rm) => rm.id === form.roomId)?.number ?? form.roomId} · mevcut</option> : null}
        </select>
      </label>

      <ReservationOccupants
        hotelId={hotelId}
        checkIn={form.checkIn}
        adults={adultsCount}
        childrenCount={childrenCount}
        adapters={adapters}
        initialAssignments={initial.accompanying}
        onOccupancyChange={(a, c) => setForm((cur) => ({ ...cur, adults: String(a), children: String(c) }))}
      />

      {state.error && !state.ok ? (
        <p role="alert" className="rounded-xl border border-[var(--pms-red)] bg-[var(--pms-red-soft)] p-2 text-sm text-[var(--pms-red)]" data-testid="edit-error">{state.error}</p>
      ) : null}
      <button type="submit" disabled={pending} className="justify-self-end rounded-lg bg-[var(--pms-accent)] px-5 py-2 font-semibold text-white disabled:opacity-50" data-testid="edit-save">
        {pending ? "Kaydediliyor…" : "Misafirleri Güncelle"}
      </button>
    </form>
  );
}
