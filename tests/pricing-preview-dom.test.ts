import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h, useState, type ReactElement } from "react";
import { render, flush, byTestId } from "./helpers/dom";
import { PricingPreview, type PreviewFn } from "../components/front-office/pricing-preview";
import type { PreviewPricingInput, PreviewPricingResult } from "../server/actions/reservation-pricing-preview";
import type { PricingPreview as PricingPreviewData } from "../lib/reservation-pricing/preview";

// The live pricing preview mounted in a DOM harness with an INJECTED action:
// refreshes when the intent changes, drops stale responses, shows per-child
// lines, surfaces the slot-named missing-age error, and never disturbs the
// surrounding form when a preview fails.

function previewData(over: Partial<PricingPreviewData> = {}): PricingPreviewData {
  return {
    available: true,
    currency: "EUR",
    hotelCurrency: "EUR",
    exchangeRate: 1,
    exchangeRateType: "booking_date",
    exchangeRateDate: "2026-01-01",
    nights: [],
    adultAmountCents: 20000,
    childAmountCents: 0,
    boardAmountCents: 0,
    discountCents: 0,
    taxCents: 0,
    commissionCents: 0,
    subtotalCents: 20000,
    totalForeignCents: 20000,
    totalLocalCents: 20000,
    childLines: [],
    candidate: { reason: "agency_linked_contract", agencyId: "ag-1", contractId: "ct-1", ratePlanId: "rp-1" },
    warnings: [],
    ...over,
  };
}

const baseIntent: PreviewPricingInput = {
  checkIn: "2026-06-01",
  checkOut: "2026-06-03",
  roomTypeId: "rt-1",
  adults: 2,
  children: 0,
  occupants: [],
};

function mount(previewAction: PreviewFn, api: { setIntent?: (i: PreviewPricingInput) => void } = {}) {
  function Wrapper(): ReactElement {
    const [intent, setIntent] = useState<PreviewPricingInput>(baseIntent);
    api.setIntent = setIntent;
    return h(
      "div",
      null,
      h("input", { key: "sib", "data-testid": "sibling", defaultValue: "keep" }),
      h(PricingPreview, { key: "pv", intent, previewAction }),
    );
  }
  return render(h(Wrapper));
}

test("a ready preview shows the total and per-child lines", async () => {
  const action: PreviewFn = async () => ({
    ok: true,
    preview: previewData({
      childAmountCents: 1500,
      childLines: [
        { ordinal: 1, age: 4, ageBand: "infant", pricingKind: "free", ruleId: "r1", chargeCents: 0 },
        { ordinal: 2, age: 9, ageBand: "child", pricingKind: "percent_of_base", ruleId: "r2", chargeCents: 1500 },
      ],
    }),
  });
  const ctx = mount(action);
  await flush();
  assert.ok(byTestId(ctx.container, "pricing-ok"), "preview rendered");
  assert.ok(byTestId(ctx.container, "pricing-child-1"), "child 1 line shown");
  assert.ok(byTestId(ctx.container, "pricing-child-2"), "child 2 line shown");
  assert.match((byTestId(ctx.container, "pricing-total") as HTMLElement).textContent ?? "", /200[.,]00/, "total shown");
  ctx.unmount();
});

test("the preview refreshes when the intent changes", async () => {
  let call = 0;
  const totals = [20000, 33000];
  const action: PreviewFn = async () => ({ ok: true, preview: previewData({ totalLocalCents: totals[Math.min(call++, 1)] }) });
  const api: { setIntent?: (i: PreviewPricingInput) => void } = {};
  const ctx = mount(action, api);
  await flush();
  assert.match((byTestId(ctx.container, "pricing-total") as HTMLElement).textContent ?? "", /200[.,]00/);
  api.setIntent!({ ...baseIntent, adults: 3 });
  await flush();
  assert.match((byTestId(ctx.container, "pricing-total") as HTMLElement).textContent ?? "", /330[.,]00/, "recomputed after intent change");
  ctx.unmount();
});

test("a stale preview response never overwrites a newer one", async () => {
  const pending: { resolve: (r: PreviewPricingResult) => void }[] = [];
  const action: PreviewFn = () => new Promise((resolve) => pending.push({ resolve }));
  const api: { setIntent?: (i: PreviewPricingInput) => void } = {};
  const ctx = mount(action, api);
  const { act } = await import("@testing-library/react");
  // First (mount) request; then a second after an intent change.
  api.setIntent!({ ...baseIntent, adults: 3 });
  await flush();
  const first = pending[0];
  const second = pending[1];
  // Newest resolves first with 999, then the stale one resolves late with 111.
  await act(async () => { second.resolve({ ok: true, preview: previewData({ totalLocalCents: 99900 }) }); });
  await act(async () => { first.resolve({ ok: true, preview: previewData({ totalLocalCents: 11100 }) }); });
  assert.match((byTestId(ctx.container, "pricing-total") as HTMLElement).textContent ?? "", /999[.,]00/, "newest total kept");
  ctx.unmount();
});

test("a slot-named missing-age error is surfaced and the form is untouched", async () => {
  const action: PreviewFn = async () => ({ ok: false, code: "child_age_missing", message: "Child age required: Child 2.", missingChildSlots: ["child-1"] });
  const ctx = mount(action);
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "sibling")!, { target: { value: "typed" } });
  await flush();
  const err = byTestId(ctx.container, "pricing-error");
  assert.ok(err, "the missing-age error is shown");
  assert.match(err!.textContent ?? "", /Child 2/);
  assert.equal((byTestId(ctx.container, "sibling") as HTMLInputElement).value, "typed", "a failed preview never reset the form");
  ctx.unmount();
});

test("an unavailable price shows the reason instead of a total", async () => {
  const action: PreviewFn = async () => ({
    ok: true,
    preview: previewData({ available: false, warnings: [{ code: "NO_CONTRACT_RATE", message: "No approved contract rate for 2026-06-02." }] }),
  });
  const ctx = mount(action);
  await flush();
  assert.ok(byTestId(ctx.container, "pricing-unavailable"), "unavailable state shown");
  assert.equal(byTestId(ctx.container, "pricing-total"), null, "no total for an unavailable price");
  ctx.unmount();
});
