import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { activeOccupants, guestCardSummary } from "../lib/room-occupants/current-occupants";
import { missingGuestCardFields } from "../lib/guest-cards/status";

test("room occupants migration creates room stays stay guests and guest cards with RLS", () => {
  const sql = readFileSync("supabase/migrations/202606200031_room_occupants_guest_cards.sql", "utf8");
  for (const table of ["room_stays", "stay_guests", "guest_cards"]) {
    assert.match(sql, new RegExp(`create table if not exists public\\.${table}`));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security`));
  }
  assert.match(sql, /stay_guests_one_active_primary_uidx/);
  assert.match(sql, /occupant_status in \('EXPECTED','IN_HOUSE','DEPARTED','REMOVED','NO_SHOW'\)/);
  assert.match(sql, /completion_status in \('DRAFT','COMPLETED','VERIFIED','CANCELLED'\)/);
});

test("guest card requirements differ for adult primary and child occupants", () => {
  assert.deepEqual(missingGuestCardFields({ role: "PRIMARY", legal_first_name: "Ali", legal_last_name: "Yılmaz", birth_date: "1980-01-01", nationality: "TR", document_type: "passport", document_number: "A1", arrival_date: "2026-08-10", departure_date: "2026-08-13" }), []);
  assert.deepEqual(missingGuestCardFields({ role: "CHILD", legal_first_name: "Deniz", legal_last_name: "Yılmaz", age_at_checkin: 8, arrival_date: "2026-08-10", departure_date: "2026-08-13" }), []);
  assert.ok(missingGuestCardFields({ role: "CHILD", legal_first_name: "Deniz", legal_last_name: "Yılmaz", arrival_date: "2026-08-10", departure_date: "2026-08-13" }).includes("birth_date_or_age_at_checkin"));
});

test("occupant summaries ignore removed occupants and count completed cards", () => {
  const occupants = [
    { id: "1", guest_id: "g1", role: "PRIMARY" as const, occupant_status: "IN_HOUSE" as const, age_at_checkin: null, arrival_date: "2026-08-10", departure_date: "2026-08-13", folio_window: "main", is_payer: true, guests: null, guest_cards: [{ id: "c1", completion_status: "COMPLETED" as const, police_status: "READY", missing_required_fields: [] }] },
    { id: "2", guest_id: "g2", role: "ACCOMPANYING" as const, occupant_status: "EXPECTED" as const, age_at_checkin: null, arrival_date: "2026-08-10", departure_date: "2026-08-13", folio_window: "main", is_payer: false, guests: null, guest_cards: [{ id: "c2", completion_status: "DRAFT" as const, police_status: "NOT_READY", missing_required_fields: ["document_number"] }] },
    { id: "3", guest_id: "g3", role: "CHILD" as const, occupant_status: "REMOVED" as const, age_at_checkin: 8, arrival_date: "2026-08-10", departure_date: "2026-08-13", folio_window: "main", is_payer: false, guests: null, guest_cards: null },
  ];
  assert.equal(activeOccupants(occupants).length, 2);
  assert.deepEqual(guestCardSummary(occupants), { total: 2, completed: 1, primaryCompleted: true });
});
