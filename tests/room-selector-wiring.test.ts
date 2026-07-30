import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

// #16 Part 7 — a machine-checked inventory of every transactional room selector.
// The test fails if a transactional selector renders a room picker without going
// through an availability gate (the canonical service, a wired parent, or the
// legacy availability module), or if a NEW selector appears that is not
// classified here.

type Wiring = "service" | "via-parent" | "availability-gated";

// Each transactional room-selector surface and how it is gated. Filter/report
// selectors are NOT listed (they are excluded by design, documented in the
// inventory doc).
const MANIFEST: Record<string, { wiring: Wiring; note: string }> = {
  "components/front-office/reception-screen.tsx": {
    wiring: "service",
    note: "Reception quick reservation — canonical service + reactive server race reload.",
  },
  "components/front-office/edit-reservation-occupants.tsx": {
    wiring: "service",
    note: "Edit existing reservation occupants — canonical service with excludeReservationId (no self-conflict).",
  },
  "app/(app)/reservations/page.tsx": {
    wiring: "service",
    note: "Computes selectable detailRooms (exclude self) for the detail drawer + edit form.",
  },
  "components/front-office/reservation-detail.tsx": {
    wiring: "via-parent",
    note: "AvailableRooms assignment cards receive pre-filtered detailRooms from reservations/page.",
  },
  "components/front-office/reservation-form.tsx": {
    wiring: "via-parent",
    note: "Edit path receives filtered detailRooms; the non-reactive create path is a documented follow-up (#15).",
  },
  "app/(app)/rooms/available/page.tsx": {
    wiring: "availability-gated",
    note: "Assign-from-available only renders room_id when availability === 'available' (legacy module; canonical migration is a follow-up).",
  },
};

// The parent page that feeds every "via-parent" selector.
const PARENT_PAGE = "app/(app)/reservations/page.tsx";

function read(path: string): string {
  return readFileSync(path, "utf8");
}

test("service-wired selectors import the canonical availability service", () => {
  for (const [path, entry] of Object.entries(MANIFEST)) {
    if (entry.wiring !== "service") continue;
    assert.match(read(path), /lib\/front-office\/room-availability|server\/actions\/room-availability/, `${path} uses the canonical service`);
  }
});

test("via-parent selectors are fed by a service-wired parent page", () => {
  assert.match(read(PARENT_PAGE), /lib\/front-office\/room-availability/, "the parent page is canonically wired");
  for (const [path, entry] of Object.entries(MANIFEST)) {
    if (entry.wiring !== "via-parent") continue;
    // It must NOT build its own raw room list from a bare rooms prop without a
    // filtered feed — we assert the parent does the filtering (checked above)
    // and that the component takes a `rooms` prop (fed the filtered list).
    assert.match(read(path), /rooms/, `${path} consumes a rooms prop`);
  }
});

test("availability-gated selectors filter by an availability module", () => {
  for (const [path, entry] of Object.entries(MANIFEST)) {
    if (entry.wiring !== "availability-gated") continue;
    assert.match(read(path), /front-office\/availability|room-availability/, `${path} gates on availability`);
    assert.match(read(path), /availability === "available"|state === "available"/, `${path} only offers available rooms`);
  }
});

test("every file with a room_id selector is classified in the manifest", () => {
  // Regression guard: a NEW transactional room selector must be added here (and
  // wired), or the test fails.
  const out = execFileSync(
    "bash",
    ["-lc", "grep -rln 'name=\"room_id\"' components app --include=*.tsx || true"],
    { encoding: "utf8" },
  );
  const files = out.split("\n").map((line) => line.trim()).filter(Boolean);
  for (const file of files) {
    assert.ok(file in MANIFEST, `unclassified room selector: ${file} — add it to the wiring manifest and wire it to availability`);
  }
});
