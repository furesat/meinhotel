import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { render, flush, byTestId } from "./helpers/dom";
import {
  EditReservationOccupants,
  type EditOccupantsInitial,
  type LoadRooms,
  type UpdateOccupantsAction,
} from "../components/front-office/edit-reservation-occupants";
import type { GuestPickerAdapters } from "../components/front-office/guest-picker";
import type { AvailableRoomOption } from "../lib/front-office/room-availability";
import type { AvailabilityResult } from "../server/room-availability/service";
import { EMPTY_GUEST_REQUIREMENTS } from "../lib/front-office/guest-requirements";
import { toSelectedGuest, type GuestSearchRow } from "../lib/front-office/guest-selection";

// The occupant EDIT panel mounted in a DOM harness with INJECTED server access
// (adapters + loadRooms + submitAction). Proves: the panel mounts from a seed,
// existing slots + the optimistic-concurrency version load, room availability is
// refreshed from the server on a date change, stale responses are dropped, an
// invalid current room is flagged and blocks saving, and a concurrent-update
// conflict surfaces the typed message.

function guestRow(over: Partial<GuestSearchRow> = {}): GuestSearchRow {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    hotel_id: "hotel-a",
    first_name: "Ana",
    last_name: "Prime",
    company_name: null,
    email: null,
    phone: null,
    city: null,
    nationality: "AT",
    date_of_birth: null,
    ...over,
  };
}

const adapters: GuestPickerAdapters = {
  search: async () => ({ ok: true, guests: [] }),
  create: async () => ({ ok: true, guest: guestRow() as never }),
  update: async () => ({ ok: true, guest: guestRow() as never }),
  load: async () => ({ ok: true, guest: guestRow() as never }),
};

function roomOpt(id: string, number: string, state: AvailableRoomOption["state"] = "available"): AvailableRoomOption {
  return { id, number, roomTypeId: null, state };
}

function baseInitial(over: Partial<EditOccupantsInitial> = {}): EditOccupantsInitial {
  return {
    reservationId: "res-1",
    roomId: "room-101",
    roomNumber: "101",
    checkIn: "2026-07-01",
    checkOut: "2026-07-05",
    adults: 2,
    children: 0,
    updatedAt: "2026-07-01T10:00:00.000Z",
    primaryGuest: toSelectedGuest(guestRow(), "hotel-a"),
    primaryNationality: "AT",
    primaryPhone: null,
    primaryEmail: null,
    accompanying: {
      "adult-1": {
        guest: toSelectedGuest(guestRow({ id: "22222222-2222-4222-8222-222222222222", first_name: "Ben", last_name: "Two" }), "hotel-a"),
        nationality: "DE",
        dateOfBirth: "",
      },
    },
    ...over,
  };
}

const noopSubmit: UpdateOccupantsAction = (state) => state;

function mount(opts: {
  initial?: EditOccupantsInitial;
  loadRooms?: LoadRooms;
  submitAction?: UpdateOccupantsAction;
}) {
  const loadRooms: LoadRooms = opts.loadRooms ?? (async () => ({ ok: true, options: [] }));
  return render(
    h(EditReservationOccupants, {
      hotelId: "hotel-a",
      guestReq: EMPTY_GUEST_REQUIREMENTS,
      adapters,
      loadRooms,
      submitAction: opts.submitAction ?? noopSubmit,
      initial: opts.initial ?? baseInitial(),
    }),
  );
}

function roomSelect(container: HTMLElement): HTMLSelectElement {
  return byTestId(container, "edit-room") as HTMLSelectElement;
}
function roomNumbers(container: HTMLElement): string[] {
  return Array.from(roomSelect(container).options).map((o) => o.textContent ?? "");
}

test("mounts from a seed: primary + accompanying slots and the optimistic-concurrency version load", async () => {
  const ctx = mount({ loadRooms: async () => ({ ok: true, options: [roomOpt("room-101", "101")] }) });
  await flush();
  assert.ok(byTestId(ctx.container, "edit-occupants"), "the panel form renders");
  assert.ok(byTestId(ctx.container, "primary-selected"), "the primary guest is seeded");
  assert.ok(byTestId(ctx.container, "occ-adult-1-selected"), "the accompanying Adult 2 is seeded into its stable slot");
  const version = ctx.container.querySelector('input[name="expected_updated_at"]') as HTMLInputElement;
  assert.equal(version.value, "2026-07-01T10:00:00.000Z", "the loaded reservation version seeds expected_updated_at");
  ctx.unmount();
});

test("room availability is refreshed from the server when the dates change", async () => {
  const responses: AvailabilityResult[] = [
    { ok: true, options: [roomOpt("room-101", "101")] }, // initial load (mount)
    { ok: true, options: [roomOpt("room-201", "201"), roomOpt("room-202", "202")] }, // after date change
  ];
  let call = 0;
  const loadRooms: LoadRooms = async () => responses[Math.min(call++, responses.length - 1)];
  const ctx = mount({ loadRooms });
  await flush();
  assert.ok(roomNumbers(ctx.container).includes("101"), "initial availability offers room 101");

  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "edit-checkout")!, { target: { value: "2026-07-08" } });
  await flush();
  const numbers = roomNumbers(ctx.container);
  assert.ok(numbers.includes("201") && numbers.includes("202"), "the fresh availability replaced the room list after the date change");
  ctx.unmount();
});

test("a stale (superseded) availability response is dropped — only the newest wins", async () => {
  const pending: { resolve: (r: AvailabilityResult) => void }[] = [];
  const loadRooms: LoadRooms = () => new Promise((resolve) => pending.push({ resolve }));
  const ctx = mount({ loadRooms });
  const { fireEvent, act } = await import("@testing-library/react");

  // Resolve the initial (mount) load so the current room is available.
  await act(async () => {
    pending[0].resolve({ ok: true, options: [roomOpt("room-101", "101")] });
  });

  // Two date changes → two in-flight requests. The FIRST (stale) will resolve LAST.
  fireEvent.change(byTestId(ctx.container, "edit-checkout")!, { target: { value: "2026-07-06" } });
  await flush();
  fireEvent.change(byTestId(ctx.container, "edit-checkout")!, { target: { value: "2026-07-07" } });
  await flush();
  const staleReq = pending[1];
  const freshReq = pending[2];

  // Newest resolves first with the authoritative "NEW" list…
  await act(async () => {
    freshReq.resolve({ ok: true, options: [roomOpt("room-new", "NEW")] });
  });
  // …then the superseded request resolves late with a stale "OLD" list.
  await act(async () => {
    staleReq.resolve({ ok: true, options: [roomOpt("room-old", "OLD")] });
  });

  const numbers = roomNumbers(ctx.container);
  assert.ok(numbers.includes("NEW"), "the newest availability is shown");
  assert.ok(!numbers.includes("OLD"), "the stale response never overwrote the newer one");
  ctx.unmount();
});

test("an invalid current room shows its reason and blocks saving until a valid selection", async () => {
  const ctx = mount({
    // The reservation's own room came back occupied for the new inputs.
    loadRooms: async () => ({ ok: true, options: [roomOpt("room-101", "101", "occupied"), roomOpt("room-201", "201")] }),
  });
  await flush();
  assert.ok(byTestId(ctx.container, "edit-room-invalid"), "the invalid current room is flagged");
  assert.equal((byTestId(ctx.container, "edit-save") as HTMLButtonElement).disabled, true, "saving is blocked while the current room is invalid");
  ctx.unmount();
});

test("a concurrent-update conflict surfaces the typed message", async () => {
  const submitAction: UpdateOccupantsAction = async () => ({
    ok: false,
    code: "reservation_update_conflict",
    error: "Rezervasyon bu sırada değişti. Lütfen yeniden yükleyip tekrar deneyin.",
  });
  const ctx = mount({
    submitAction,
    loadRooms: async () => ({ ok: true, options: [roomOpt("room-101", "101")] }),
  });
  await flush();
  const { fireEvent, act } = await import("@testing-library/react");
  await act(async () => {
    fireEvent.submit(byTestId(ctx.container, "edit-occupants")!);
  });
  await flush();
  const err = byTestId(ctx.container, "edit-error");
  assert.ok(err, "the conflict error is shown");
  assert.match(err!.textContent ?? "", /değişti/, "the typed reservation_update_conflict message is surfaced");
  ctx.unmount();
});
