import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, useState, type ReactElement } from "react";
import { render, flush, click, byTestId } from "./helpers/dom";
import { ReservationOccupants } from "../components/front-office/reservation-occupants";
import type { GuestPickerAdapters } from "../components/front-office/guest-picker";
import type { ReceptionGuestRow } from "../server/actions/guest-lookup";

// Occupancy-first accompanying section (#Part 10/15). Injected adapters → no
// server. Covers slot count, child DOB, hidden payload, reduction confirmation
// and parent-state preservation.

function row(over: Partial<ReceptionGuestRow> = {}): ReceptionGuestRow {
  return {
    id: "22222222-2222-4222-8222-222222222222",
    hotel_id: "hotel-a",
    first_name: "Bob",
    last_name: "Adult",
    company_name: null,
    email: null,
    phone: null,
    city: null,
    nationality: "AT",
    vip: false,
    blacklist: false,
    ...over,
  };
}

const adapters: GuestPickerAdapters = {
  search: async () => ({ ok: true, guests: [row()] }),
  create: async () => ({ ok: true, guest: row() }),
  update: async () => ({ ok: true, guest: row() }),
  load: async () => ({ ok: true, guest: row() }),
};

/** Wrapper owning adults/children so the test can change occupancy. */
function mount(initialAdults: number, initialChildren: number) {
  const api: { setAdults?: (n: number) => void; setChildren?: (n: number) => void } = {};
  function Wrapper(): ReactElement {
    const [adults, setAdults] = useState(initialAdults);
    const [children, setChildren] = useState(initialChildren);
    api.setAdults = setAdults;
    api.setChildren = setChildren;
    return h(
      "div",
      null,
      h("input", { key: "sib", "data-testid": "sibling", defaultValue: "keep" }),
      h(ReservationOccupants, {
        key: "occ",
        hotelId: "hotel-a",
        checkIn: "2026-07-01",
        adults,
        childrenCount: children,
        adapters,
      }),
    );
  }
  return { ...render(h(Wrapper)), api };
}

function payload(container: HTMLElement) {
  const input = container.querySelector('input[name="occupants"]') as HTMLInputElement | null;
  return input ? JSON.parse(input.value) as unknown[] : null;
}

test("adults=3 + children=2 renders 4 accompanying slots (Adult2, Adult3, Child1, Child2)", () => {
  const ctx = mount(3, 2);
  for (const key of ["occ-adult-1", "occ-adult-2", "occ-child-0", "occ-child-1"]) {
    assert.ok(byTestId(ctx.container, key), `${key} slot rendered`);
  }
  assert.equal(byTestId(ctx.container, "occ-adult-3"), null, "no extra slot");
  ctx.unmount();
});

test("child slots have a date-of-birth field and an age-required warning", () => {
  const ctx = mount(1, 1);
  assert.ok(byTestId(ctx.container, "occ-child-0-dob"), "child DOB field present");
  assert.ok(byTestId(ctx.container, "occ-child-0-agewarn"), "age-required warning shown while DOB empty");
  ctx.unmount();
});

test("no accompanying occupants → empty payload", () => {
  const ctx = mount(1, 0);
  assert.deepEqual(payload(ctx.container), [], "primary-only reservation has an empty occupants payload");
  ctx.unmount();
});

test("selecting a guest in a slot adds it to the occupants payload with its id", async () => {
  const ctx = mount(2, 0); // one accompanying adult
  // create → auto-selects the guest in occ-adult-1
  const search = byTestId(ctx.container, "occ-adult-1-search")!;
  (search as HTMLInputElement).focus();
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(search, { target: { value: "Bob" } });
  click(byTestId(ctx.container, "occ-adult-1-create")!);
  click(byTestId(ctx.container, "occ-adult-1-save")!);
  await flush();
  const entries = payload(ctx.container)!;
  assert.equal(entries.length, 1, "one occupant in payload");
  assert.equal((entries[0] as { slotKey: string }).slotKey, "adult-1");
  assert.ok((entries[0] as { guestId: string }).guestId, "linked by guest id");
  ctx.unmount();
});

test("reducing occupancy shows a naming confirmation and does not silently drop the guest", async () => {
  const ctx = mount(2, 0);
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "occ-adult-1-search")!, { target: { value: "Bob" } });
  click(byTestId(ctx.container, "occ-adult-1-create")!);
  click(byTestId(ctx.container, "occ-adult-1-save")!);
  await flush();
  // Reduce adults to 1 → the accompanying slot is gone, but its guest is retained.
  await flush(0);
  ctx.api.setAdults!(1);
  await flush();
  assert.ok(byTestId(ctx.container, "occ-remove-confirm"), "custom removal confirmation shown");
  assert.equal(byTestId(ctx.container, "occ-adult-1"), null, "the reduced slot is not rendered");
  // Payload no longer includes the removed occupant (not submitted while hidden).
  assert.equal(payload(ctx.container)!.length, 0, "removed occupant not in payload");
  // Confirm permanent removal clears the retained data.
  click(byTestId(ctx.container, "occ-remove-confirm-accept")!);
  await flush();
  assert.equal(byTestId(ctx.container, "occ-remove-confirm"), null, "confirmation dismissed after removal");
  ctx.unmount();
});

test("restoring the count brings the retained guest back (no data loss)", async () => {
  const ctx = mount(2, 0);
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "occ-adult-1-search")!, { target: { value: "Bob" } });
  click(byTestId(ctx.container, "occ-adult-1-create")!);
  click(byTestId(ctx.container, "occ-adult-1-save")!);
  await flush();
  ctx.api.setAdults!(1); // reduce
  await flush();
  ctx.api.setAdults!(2); // restore before confirming removal
  await flush();
  assert.ok(byTestId(ctx.container, "occ-adult-1-selected"), "the guest is restored in its slot");
  assert.equal(payload(ctx.container)!.length, 1, "restored occupant back in payload");
  ctx.unmount();
});

test("parent state (sibling field) survives occupant interactions", async () => {
  const ctx = mount(2, 0);
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "sibling")!, { target: { value: "typed" } });
  fireEvent.change(byTestId(ctx.container, "occ-adult-1-search")!, { target: { value: "Bob" } });
  click(byTestId(ctx.container, "occ-adult-1-create")!);
  click(byTestId(ctx.container, "occ-adult-1-save")!);
  await flush();
  assert.equal((byTestId(ctx.container, "sibling") as HTMLInputElement).value, "typed", "sibling not reset");
  ctx.unmount();
});
