import test from "node:test";
import assert from "node:assert/strict";
import {
  buildQuickCreatePreviewIntent,
  quickCreatePricingOccupants,
  type QuickCreatePricingState,
} from "../lib/reservation-pricing/quick-create-intent";
import { resolvePrimaryStayNationality } from "../lib/front-office/pricing-policy";
import { resolveCommercialCandidate } from "../lib/commercial-pricing/resolver";
import { calculateCommercialQuote } from "../lib/commercial-pricing/night-calc";
import type {
  CommercialContract,
  CommercialResolverData,
  CommercialResolverInput,
  ContractRatePeriod,
} from "../lib/commercial-pricing/types";

// Quick-create preview↔commit parity: both sides build their occupant slots with
// the SAME pure function, so adult-0 carries the same stay nationality and a
// nationality-scoped contract resolves identically — same contract, same total.

const state: QuickCreatePricingState = {
  checkIn: "2026-06-01",
  checkOut: "2026-06-03",
  roomId: "room-1",
  adults: 2,
  children: 0,
  occupantEntries: [{ slotKey: "adult-1", kind: "adult" }],
  primaryNationality: "DE",
};

test("adult-0 carries the primary stay nationality in the shared occupant list", () => {
  const occupants = quickCreatePricingOccupants(state);
  assert.equal(occupants[0].slotKey, "adult-0");
  assert.equal(occupants[0].nationality, "DE");
  assert.equal(occupants.length, 2, "primary + one accompanying adult");
});

test("the preview intent includes the primary nationality on adult-0", () => {
  const intent = buildQuickCreatePreviewIntent(state);
  const primary = intent.occupants.find((o) => o.slotKey === "adult-0");
  assert.equal(primary?.nationality, "DE", "the preview must price with the submitted nationality");
});

test("a blank primary nationality normalizes to null on both sides", () => {
  const blank = quickCreatePricingOccupants({ ...state, primaryNationality: "   " });
  assert.equal(blank[0].nationality, null);
});

// ── Preview and commit select the SAME nationality-scoped contract + total ─────

function contract(over: Partial<CommercialContract>): CommercialContract {
  return {
    id: "c", hotelId: "h", agencyId: "ag-1", contractCode: "C", ratePlanId: "rp-1",
    currency: "EUR", stayStart: "2026-01-01", stayEnd: "2026-12-31",
    status: "active", priority: 100, ...over,
  };
}
function period(contractId: string, doubleCents: number): ContractRatePeriod {
  return {
    id: `p-${contractId}`, contractId, ratePlanId: "rp-1", roomTypeId: "rt-1",
    stayStart: "2026-01-01", stayEnd: "2026-12-31", currency: "EUR", priority: 100,
    singleCents: null, doubleCents, tripleCents: null, quadCents: null,
    extraBedCents: null, extraAdultCents: null, approvalStatus: "active",
  };
}

const DE_CONTRACT = contract({ id: "ct-de", contractCode: "DE", nationality: "DE" });
const TR_CONTRACT = contract({ id: "ct-tr", contractCode: "TR", nationality: "TR" });

const config: CommercialResolverData = {
  contracts: [DE_CONTRACT, TR_CONTRACT],
  periods: [period("ct-de", 20000), period("ct-tr", 55000)],
  childRules: [],
  ageBands: [],
  ratePlans: [{ id: "rp-1", hotelId: "h", code: "RP1", currency: "EUR", priceSource: "contract_daily", active: true, b2cVisible: false, b2bVisible: true }],
  ratePlanAgencies: [],
};

/** Both sides derive the resolver input from the shared occupant list. */
function inputFromSharedOccupants(s: QuickCreatePricingState): CommercialResolverInput {
  const occupants = quickCreatePricingOccupants(s);
  return {
    hotelId: "h", requestDate: "2026-05-01", checkIn: s.checkIn, checkOut: s.checkOut,
    roomTypeId: "rt-1", adults: s.adults, childAges: [], agencyId: "ag-1",
    nationality: resolvePrimaryStayNationality(occupants, null),
    hotelCurrency: "EUR",
  };
}

test("preview and commit resolve the SAME nationality-scoped contract and total", () => {
  // The preview builds its intent through buildQuickCreatePreviewIntent; the
  // commit builds its occupants through quickCreatePricingOccupants. Both feed
  // the identical resolver input, so both must land on the DE contract.
  const previewOccupants = buildQuickCreatePreviewIntent(state).occupants;
  const commitOccupants = quickCreatePricingOccupants(state);
  assert.deepEqual(previewOccupants, commitOccupants, "both sides build identical occupant slots");

  const input = inputFromSharedOccupants(state);
  const candidate = resolveCommercialCandidate(input, config);
  assert.equal(candidate.kind, "contract");
  if (candidate.kind === "contract") assert.equal(candidate.contract.id, "ct-de");

  const quote = calculateCommercialQuote(input, config);
  assert.equal(quote.available, true);
  assert.equal(quote.trace.contractId, "ct-de");
  assert.equal(quote.totalLocalCents, 40000, "2 nights × the DE double rate");
});

test("dropping the primary nationality would select a different contract (the bug this prevents)", () => {
  // Reproduces the old behaviour: adult-0 with no nationality → the DE contract
  // no longer applies, so preview and commit could diverge. Proven distinct here.
  const withoutNationality = inputFromSharedOccupants({ ...state, primaryNationality: null });
  const candidate = resolveCommercialCandidate(withoutNationality, config);
  assert.notEqual(
    candidate.kind === "contract" ? candidate.contract.id : null,
    "ct-de",
    "without the stay nationality the DE contract is NOT selected — hence parity matters",
  );
});
