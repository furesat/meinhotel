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
import type { PreviewPricingInput } from "../server/actions/reservation-pricing-preview";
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

// ── Primary guest / stay nationality / room type feed pricing correctly ────────

/** Mount the edit panel with a live pricing context, recording every preview
 *  intent so the test can assert exactly what the panel asked the server for. */
function mountWithPricing(opts: {
  initial?: EditOccupantsInitial;
  seedRoomTypeId?: string | null;
  rooms?: AvailableRoomOption[];
  createdGuest?: GuestSearchRow;
}) {
  const intents: PreviewPricingInput[] = [];
  const previewAction = async (intent: PreviewPricingInput) => {
    intents.push(intent);
    return { ok: true as const, preview: previewStub() };
  };
  const created = opts.createdGuest ?? guestRow({ id: "99999999-9999-4999-8999-999999999999", first_name: "Neu" });
  const pickerAdapters: GuestPickerAdapters = {
    search: async () => ({ ok: true, guests: [created] as never }),
    create: async () => ({ ok: true, guest: created as never }),
    update: async () => ({ ok: true, guest: created as never }),
    load: async () => ({ ok: true, guest: created as never }),
  };
  const ctx = render(
    h(EditReservationOccupants, {
      hotelId: "hotel-a",
      guestReq: EMPTY_GUEST_REQUIREMENTS,
      adapters: pickerAdapters,
      // `ok: true as const` — AvailabilityResult is a discriminated union, so a
      // widened `boolean` does not match the success arm.
      loadRooms: async () => ({ ok: true as const, options: opts.rooms ?? [roomOpt("room-101", "101"), roomOpt("room-201", "201")] }),
      submitAction: noopSubmit,
      initial: opts.initial ?? baseInitial({ primaryNationality: "AT", accompanying: {} }),
      pricing: {
        previewAction,
        roomTypeId: opts.seedRoomTypeId ?? "rt-loaded",
        agencyId: "ag-1",
        ratePlanId: null,
        contractId: null,
        boardTypeId: null,
        rateTypeId: null,
        marketId: null,
        segmentId: null,
        source: null,
        nationality: null,
        previousTotalCents: 20000,
        commit: { action: async () => ({ ok: true }), reservationId: "res-1", expectedVersion: 1 },
      },
    }),
  );
  return { ...ctx, intents };
}

function previewStub() {
  return {
    available: true, currency: "EUR", hotelCurrency: "EUR", exchangeRate: 1,
    exchangeRateType: "booking_date", exchangeRateDate: "2026-01-01", nights: [],
    adultAmountCents: 20000, childAmountCents: 0, boardAmountCents: 0, discountCents: 0,
    taxCents: 0, commissionCents: 0, subtotalCents: 20000, totalForeignCents: 20000,
    totalLocalCents: 20000, childLines: [],
    candidate: { reason: "agency_linked_contract" as const, agencyId: "ag-1", contractId: "ct-1", ratePlanId: "rp-1", code: "SOMMER" },
    warnings: [],
  };
}

const commitEnabled = (container: HTMLElement) =>
  !(byTestId(container, "pricing-commit-confirm") as HTMLButtonElement | null)?.disabled;

test("changing the primary guest disables the pricing commit", async () => {
  const ctx = mountWithPricing({});
  await flush();
  assert.equal(commitEnabled(ctx.container), true, "a pristine panel may commit");

  const { fireEvent } = await import("@testing-library/react");
  // "Change" clears the seeded primary, then a different guest is created/selected.
  const change = byTestId(ctx.container, "primary-selected")!.querySelector("button:last-child") as HTMLButtonElement;
  fireEvent.click(change);
  await flush();
  fireEvent.change(byTestId(ctx.container, "primary-search")!, { target: { value: "Neu" } });
  await flush();
  fireEvent.click(byTestId(ctx.container, "primary-create")!);
  await flush();
  fireEvent.click(byTestId(ctx.container, "primary-save")!);
  await flush();

  assert.ok(byTestId(ctx.container, "pricing-commit-dirty"), "the operator is told to save first");
  assert.equal(commitEnabled(ctx.container), false, "a replaced primary guest blocks the pricing commit");
  ctx.unmount();
});

test("changing the primary stay nationality disables the commit and refreshes the preview", async () => {
  const ctx = mountWithPricing({});
  await flush();
  const before = ctx.intents.length;
  assert.equal(commitEnabled(ctx.container), true);

  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "primary-nationality")!, { target: { value: "DE" } });
  await flush();

  assert.ok(ctx.intents.length > before, "the preview refreshed for the new nationality");
  const latest = ctx.intents[ctx.intents.length - 1];
  const adult0 = latest.occupants.find((o) => o.slotKey === "adult-0");
  assert.equal(adult0?.nationality, "DE", "adult-0 carries the CURRENT stay nationality");
  assert.equal(commitEnabled(ctx.container), false, "an unsaved nationality change blocks the commit");
  ctx.unmount();
});

test("reverting the guest and nationality re-enables the pricing commit", async () => {
  const ctx = mountWithPricing({});
  await flush();
  const { fireEvent } = await import("@testing-library/react");

  // Change nationality away and back.
  fireEvent.change(byTestId(ctx.container, "primary-nationality")!, { target: { value: "DE" } });
  await flush();
  assert.equal(commitEnabled(ctx.container), false, "dirty after the change");
  fireEvent.change(byTestId(ctx.container, "primary-nationality")!, { target: { value: "AT" } });
  await flush();

  assert.equal(byTestId(ctx.container, "pricing-commit-dirty"), null, "the dirty hint is gone");
  assert.equal(commitEnabled(ctx.container), true, "reverting to the loaded values re-enables the commit");
  const adult0 = ctx.intents[ctx.intents.length - 1].occupants.find((o) => o.slotKey === "adult-0");
  assert.equal(adult0?.nationality, "AT", "the preview is back on the loaded nationality");
  ctx.unmount();
});

test("selecting another room previews that room, not the loaded room type", async () => {
  const ctx = mountWithPricing({ seedRoomTypeId: "rt-loaded" });
  await flush();
  const first = ctx.intents[ctx.intents.length - 1];
  assert.equal(first.roomTypeId, "rt-loaded", "the unchanged room may use the loaded type");
  assert.equal(first.roomId, "room-101");

  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "edit-room")!, { target: { value: "room-201" } });
  await flush();

  const latest = ctx.intents[ctx.intents.length - 1];
  assert.equal(latest.roomId, "room-201", "the newly selected room is sent");
  assert.equal(
    latest.roomTypeId,
    null,
    "the STALE loaded room type is not sent — the server resolves the new room's type",
  );
  ctx.unmount();
});
