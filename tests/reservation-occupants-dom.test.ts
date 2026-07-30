import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, useState, type ReactElement } from "react";
import { render, flush, click, byTestId } from "./helpers/dom";
import { ReservationOccupants, type Assignment } from "../components/front-office/reservation-occupants";
import type { GuestPickerAdapters } from "../components/front-office/guest-picker";
import type { ReceptionGuestRow } from "../server/actions/guest-lookup";
import { toSelectedGuest } from "../lib/front-office/guest-selection";

// Occupancy-first accompanying section. Injected adapters → no server. Covers slot
// count, child DOB, the strict all-slots payload, and the REAL pre-reduction
// confirmation state machine (slot stays visible, count reverts, no data loss).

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
    date_of_birth: null,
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

/** Wrapper owning adults/children so the test can change occupancy. Syncs the
 *  counts via onOccupancyChange, exactly like the reception dialog. */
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
        onOccupancyChange: (a: number, c: number) => { setAdults(a); setChildren(c); },
      }),
    );
  }
  return { ...render(h(Wrapper)), api };
}

function payload(container: HTMLElement) {
  const input = container.querySelector('input[name="occupants"]') as HTMLInputElement | null;
  return input ? (JSON.parse(input.value) as { slotKey: string; guestId: string | null }[]) : null;
}

async function selectBobIn(container: HTMLElement, slot: string) {
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(container, `occ-${slot}-search`)!, { target: { value: "Bob" } });
  click(byTestId(container, `occ-${slot}-create`)!);
  click(byTestId(container, `occ-${slot}-save`)!);
  await flush();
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

test("primary-only reservation submits an empty occupants payload", () => {
  const ctx = mount(1, 0);
  assert.deepEqual(payload(ctx.container), [], "no accompanying slots → empty payload");
  ctx.unmount();
});

test("the payload lists EVERY active slot exactly once (an empty slot carries a null guest)", () => {
  const ctx = mount(3, 1); // adult-1, adult-2, child-0
  const entries = payload(ctx.container)!;
  assert.deepEqual(entries.map((e) => e.slotKey).sort(), ["adult-1", "adult-2", "child-0"]);
  assert.ok(entries.every((e) => e.guestId === null), "unfilled slots carry a null guest id");
  ctx.unmount();
});

test("selecting a guest in a slot links it by id in the payload", async () => {
  const ctx = mount(2, 0); // one accompanying adult (adult-1)
  await selectBobIn(ctx.container, "adult-1");
  const entries = payload(ctx.container)!;
  assert.equal(entries.length, 1, "one occupant slot");
  assert.equal(entries[0].slotKey, "adult-1");
  assert.ok(entries[0].guestId, "linked by guest id");
  ctx.unmount();
});

test("reducing occupancy with data opens a real confirmation, keeps the slot visible, reverts the count", async () => {
  const ctx = mount(2, 0);
  await selectBobIn(ctx.container, "adult-1");
  ctx.api.setAdults!(1); // attempt to reduce
  await flush();
  // Pre-reduction confirmation — NOT a post-hoc "already removed" warning.
  assert.ok(byTestId(ctx.container, "occ-reduce-confirm"), "confirmation dialog shown");
  assert.ok(byTestId(ctx.container, "occ-adult-1"), "the slot STAYS visible until confirmed");
  assert.equal(payload(ctx.container)!.length, 1, "the guest is NOT dropped while pending");
  // Confirm → the smaller occupancy is committed and the slot removed.
  click(byTestId(ctx.container, "occ-reduce-accept")!);
  await flush();
  assert.equal(byTestId(ctx.container, "occ-reduce-confirm"), null, "dialog dismissed");
  assert.equal(byTestId(ctx.container, "occ-adult-1"), null, "slot removed after confirm");
  assert.equal(payload(ctx.container)!.length, 0, "removed occupant gone from payload");
  ctx.unmount();
});

test("cancelling the reduction keeps the guest and the occupancy", async () => {
  const ctx = mount(2, 0);
  await selectBobIn(ctx.container, "adult-1");
  ctx.api.setAdults!(1);
  await flush();
  click(byTestId(ctx.container, "occ-reduce-cancel")!);
  await flush();
  assert.equal(byTestId(ctx.container, "occ-reduce-confirm"), null, "dialog dismissed");
  assert.ok(byTestId(ctx.container, "occ-adult-1-selected"), "the guest is still selected in its slot");
  assert.equal(payload(ctx.container)!.length, 1, "occupant retained");
  ctx.unmount();
});

test("reducing an EMPTY slot adopts the smaller occupancy immediately (no dialog)", async () => {
  const ctx = mount(2, 0); // adult-1 empty
  ctx.api.setAdults!(1);
  await flush();
  assert.equal(byTestId(ctx.container, "occ-reduce-confirm"), null, "no confirmation needed");
  assert.equal(byTestId(ctx.container, "occ-adult-1"), null, "empty slot removed silently");
  ctx.unmount();
});

// ── Editing an existing reservation: initial assignments load into stable slots ─

function assign(over: Partial<ReceptionGuestRow>, stay: Partial<Assignment> = {}): Assignment {
  return { guest: toSelectedGuest(row(over), "hotel-a"), nationality: "", dateOfBirth: "", ...stay };
}

function mountSeeded(adults: number, children: number, initialAssignments: Record<string, Assignment>) {
  return render(h(ReservationOccupants, {
    hotelId: "hotel-a",
    checkIn: "2026-07-01",
    adults,
    childrenCount: children,
    adapters,
    initialAssignments,
  }));
}

test("existing accompanying guests load into their stable slots (Adult 2, Child 1)", () => {
  const ctx = mountSeeded(3, 1, {
    "adult-1": assign({ id: "11111111-1111-4111-8111-111111111111", first_name: "Bea", last_name: "Two" }, { nationality: "DE" }),
    "child-0": assign({ id: "cccccccc-1111-4111-8111-cccccccccccc", first_name: "Kid", last_name: "One" }, { nationality: "TR", dateOfBirth: "2018-04-12" }),
  });
  assert.ok(byTestId(ctx.container, "occ-adult-1-selected"), "Adult 2 loads its guest");
  assert.ok(byTestId(ctx.container, "occ-child-0-selected"), "Child 1 loads its guest");
  assert.equal((byTestId(ctx.container, "occ-child-0-dob") as HTMLInputElement).value, "2018-04-12", "child DOB reloaded");
  const entries = payload(ctx.container)!;
  const byKey = new Map(entries.map((e) => [e.slotKey, e]));
  assert.ok(byKey.get("adult-1")?.guestId, "adult-1 in payload with id");
  assert.ok(byKey.get("child-0")?.guestId, "child-0 in payload with id");
  ctx.unmount();
});

test("an unnamed existing slot loads as an empty slot (no guest)", () => {
  const ctx = mountSeeded(3, 0, {
    "adult-1": assign({ id: "11111111-1111-4111-8111-111111111111", first_name: "Bea" }),
    // adult-2 intentionally absent → unnamed slot
  });
  assert.ok(byTestId(ctx.container, "occ-adult-1-selected"), "named Adult 2 loaded");
  assert.equal(byTestId(ctx.container, "occ-adult-2-selected"), null, "unnamed Adult 3 has no selected guest");
  assert.ok(byTestId(ctx.container, "occ-adult-2-search"), "unnamed Adult 3 shows an empty picker");
  ctx.unmount();
});

test("changing one loaded slot never moves another guest", async () => {
  const ctx = mountSeeded(3, 0, {
    "adult-1": assign({ id: "11111111-1111-4111-8111-111111111111", first_name: "Bea" }),
    "adult-2": assign({ id: "22222222-2222-4222-8222-222222222222", first_name: "Ced" }),
  });
  // Clear Adult 2 (adult-1 slot) and reselect — Adult 3 (adult-2 slot) must stay put.
  const before = (byTestId(ctx.container, "occ-adult-2-selected") as HTMLElement).textContent;
  const change = byTestId(ctx.container, "occ-adult-1-selected")!.querySelector("button:last-child") as HTMLButtonElement;
  click(change); // "Change" clears adult-1's guest
  await flush();
  assert.ok(byTestId(ctx.container, "occ-adult-1-search"), "Adult 2 slot cleared to a search box");
  assert.ok(byTestId(ctx.container, "occ-adult-2-selected"), "Adult 3 guest still selected (did not move)");
  assert.equal((byTestId(ctx.container, "occ-adult-2-selected") as HTMLElement).textContent, before, "Adult 3 unchanged");
  ctx.unmount();
});

test("parent state (sibling field) survives occupant interactions", async () => {
  const ctx = mount(2, 0);
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "sibling")!, { target: { value: "typed" } });
  await selectBobIn(ctx.container, "adult-1");
  assert.equal((byTestId(ctx.container, "sibling") as HTMLInputElement).value, "typed", "sibling not reset");
  ctx.unmount();
});
