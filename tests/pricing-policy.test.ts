import test from "node:test";
import assert from "node:assert/strict";
import {
  readPricingPolicy,
  resolvePrimaryStayNationality,
  EMPTY_PRICING_POLICY,
} from "../lib/front-office/pricing-policy";
import { resolveCommercialCandidate } from "../lib/commercial-pricing/resolver";
import type {
  CommercialContract,
  CommercialResolverData,
  CommercialResolverInput,
} from "../lib/commercial-pricing/types";

// The STAY nationality (reservation_occupants adult-0) is what prices a stay; the
// guest profile is only a legacy fallback. Plus the manual-price policy reader,
// which fails closed so a manual price is never a silent fallback.

test("the primary occupant's stay nationality wins over the guest profile", () => {
  const nationality = resolvePrimaryStayNationality(
    [{ slotKey: "adult-0", nationality: "DE" }, { slotKey: "adult-1", nationality: "FR" }],
    "TR",
  );
  assert.equal(nationality, "DE", "adult-0 stay context decides, not the passport on file");
});

test("the guest profile is used only when no occupant carries a stay nationality", () => {
  assert.equal(resolvePrimaryStayNationality([{ slotKey: "adult-0", nationality: null }], "TR"), "TR");
  assert.equal(resolvePrimaryStayNationality([], "TR"), "TR", "legacy reservation with no occupant context");
  assert.equal(resolvePrimaryStayNationality([{ slotKey: "adult-0", nationality: "  " }], "TR"), "TR", "blank is not a value");
  assert.equal(resolvePrimaryStayNationality([], null), null, "nothing anywhere → null");
});

test("an accompanying occupant's nationality never decides the stay", () => {
  assert.equal(
    resolvePrimaryStayNationality([{ slotKey: "adult-1", nationality: "FR" }, { slotKey: "child-0", nationality: "IT" }], "TR"),
    "TR",
    "only adult-0 (or role primary) counts",
  );
});

test("role='primary' is honoured when the slot key is not adult-0", () => {
  assert.equal(resolvePrimaryStayNationality([{ slotKey: "x", role: "primary", nationality: "AT" }], "TR"), "AT");
});

// ── The stay nationality actually changes which contract is selected ───────────

function contract(over: Partial<CommercialContract>): CommercialContract {
  return {
    id: "c", hotelId: "h", agencyId: "ag-1", contractCode: "C", ratePlanId: "rp-1",
    currency: "EUR", stayStart: "2026-01-01", stayEnd: "2026-12-31",
    status: "active", priority: 100, ...over,
  };
}

function data(contracts: CommercialContract[]): CommercialResolverData {
  return {
    contracts, periods: [], childRules: [], ageBands: [],
    ratePlans: [{ id: "rp-1", hotelId: "h", code: "RP1", currency: "EUR", priceSource: "contract_daily", active: true, b2cVisible: false, b2bVisible: true }],
    ratePlanAgencies: [],
  };
}

function input(nationality: string | null): CommercialResolverInput {
  return {
    hotelId: "h", requestDate: "2026-05-01", checkIn: "2026-06-01", checkOut: "2026-06-03",
    roomTypeId: "rt-1", adults: 2, childAges: [], agencyId: "ag-1",
    nationality, hotelCurrency: "EUR",
  };
}

test("stay nationality selects the nationality-scoped contract (profile would pick another)", () => {
  const de = contract({ id: "ct-de", contractCode: "DE", nationality: "DE" });
  const tr = contract({ id: "ct-tr", contractCode: "TR", nationality: "TR" });
  const config = data([de, tr]);

  // Guest profile says TR, but the stay nationality resolved from adult-0 is DE.
  const stayNationality = resolvePrimaryStayNationality([{ slotKey: "adult-0", nationality: "DE" }], "TR");
  const chosen = resolveCommercialCandidate(input(stayNationality), config);
  assert.equal(chosen.kind, "contract");
  if (chosen.kind === "contract") assert.equal(chosen.contract.id, "ct-de", "the DE stay must price on the DE contract");

  // Had the profile decided, the TR contract would have been used instead —
  // proving the two inputs genuinely diverge.
  const byProfile = resolveCommercialCandidate(input("TR"), config);
  assert.equal(byProfile.kind, "contract");
  if (byProfile.kind === "contract") assert.equal(byProfile.contract.id, "ct-tr");
});

// ── Manual-price policy (three previously-dead settings, now read) ─────────────

const settings = (defaults: Record<string, unknown>) => ({ hotelDefinition: { reservationDefaults: defaults } });

test("a manual price is NOT allowed unless the hotel explicitly enables it", () => {
  assert.deepEqual(readPricingPolicy(undefined), EMPTY_PRICING_POLICY, "unconfigured fails closed");
  assert.equal(readPricingPolicy(settings({})).manualPriceAllowed, false);
  assert.equal(readPricingPolicy(settings({ resManualPriceActive: true })).manualPriceAllowed, true);
});

test("resDisableManualPrice overrides the active flag", () => {
  const policy = readPricingPolicy(settings({ resManualPriceActive: true, resDisableManualPrice: true }));
  assert.equal(policy.manualPriceAllowed, false, "an explicit disable always wins");
});

test("the manual-price reason requirement is read independently", () => {
  const policy = readPricingPolicy(settings({ resManualPriceActive: true, resManualPriceReasonRequired: true }));
  assert.equal(policy.manualPriceAllowed, true);
  assert.equal(policy.manualPriceReasonRequired, true);
});
