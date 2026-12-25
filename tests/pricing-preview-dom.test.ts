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
    candidate: { reason: "agency_linked_contract", agencyId: "ag-1", contractId: "ct-1", ratePlanId: "rp-1", code: "SOMMER" },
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

// ── Explicit-confirmation commit (the browser sends INTENT ONLY) ───────────────

test("the commit form submits intent only — no nights, snapshot or amounts", async () => {
  const seen: Record<string, string>[] = [];
  const commitAction = async (_s: unknown, fd: FormData) => {
    const entry: Record<string, string> = {};
    for (const [k, v] of fd.entries()) entry[k] = String(v);
    seen.push(entry);
    return { ok: true, totalCents: 20000, version: 1 };
  };
  const action: PreviewFn = async () => ({ ok: true, preview: previewData() });
  const ctx = render(
    h(PricingPreview, {
      intent: baseIntent,
      previewAction: action,
      previousTotalCents: 15000,
      commit: { action: commitAction, reservationId: "res-1", expectedVersion: 3, contractId: "ct-1" },
    }),
  );
  await flush();
  // Old → new is shown before any confirmation.
  assert.ok(byTestId(ctx.container, "pricing-reprice"), "old→new shown");
  const confirm = byTestId(ctx.container, "pricing-commit-confirm");
  assert.ok(confirm, "an explicit confirmation is required");

  const { fireEvent, act } = await import("@testing-library/react");
  await act(async () => { fireEvent.click(byTestId(ctx.container, "pricing-commit-confirm")!); });
  await flush();

  assert.equal(seen.length, 1, "the commit ran once");
  const fields = Object.keys(seen[0]).sort();
  assert.deepEqual(
    fields,
    ["contract_id", "expected_version", "previewed_total_cents", "pricing_status", "reservation_id"],
    "intent fields + the displayed-total assertion only",
  );
  assert.equal(seen[0].previewed_total_cents, "20000", "the DISPLAYED total is echoed for the server to verify");
  assert.equal(seen[0].reservation_id, "res-1");
  assert.equal(seen[0].expected_version, "3");
  for (const forbidden of ["nights", "snapshot", "total", "total_cents", "amount", "final_cents"]) {
    assert.ok(!(forbidden in seen[0]), `the browser must not submit ${forbidden}`);
  }
  assert.ok(byTestId(ctx.container, "pricing-commit-ok"), "the committed state is shown");
  ctx.unmount();
});

test("a zero total requires an approval reason before it can be committed", async () => {
  const action: PreviewFn = async () => ({ ok: true, preview: previewData({ totalLocalCents: 0, adultAmountCents: 0, subtotalCents: 0 }) });
  const ctx = render(
    h(PricingPreview, {
      intent: baseIntent,
      previewAction: action,
      commit: { action: async () => ({ ok: true }), reservationId: "res-1", expectedVersion: 0 },
    }),
  );
  await flush();
  const reason = byTestId(ctx.container, "pricing-zero-reason") as HTMLInputElement;
  assert.ok(reason, "a zero price asks for an approval reason");
  assert.equal(reason.required, true, "the approval reason is mandatory");
  ctx.unmount();
});

test("a failed commit surfaces the typed message and keeps the confirmation available", async () => {
  const action: PreviewFn = async () => ({ ok: true, preview: previewData() });
  const commitAction = async () => ({ ok: false, error: "Nights of this reservation are already posted to the folio." });
  const ctx = render(
    h(PricingPreview, {
      intent: baseIntent,
      previewAction: action,
      commit: { action: commitAction, reservationId: "res-1", expectedVersion: 1 },
    }),
  );
  await flush();
  const { fireEvent, act } = await import("@testing-library/react");
  await act(async () => { fireEvent.click(byTestId(ctx.container, "pricing-commit-confirm")!); });
  await flush();
  const err = byTestId(ctx.container, "pricing-commit-error");
  assert.ok(err, "the commit error is shown");
  assert.match(err!.textContent ?? "", /already posted/);
  assert.ok(byTestId(ctx.container, "pricing-commit-confirm"), "the operator can retry");
  ctx.unmount();
});

// ── The commit control is NOT a nested form, and it is gated on unsaved edits ──

test("the pricing commit renders no nested form (invalid HTML inside the edit form)", async () => {
  const action: PreviewFn = async () => ({ ok: true, preview: previewData() });
  const ctx = render(
    h("form", { "data-testid": "outer" },
      h(PricingPreview, {
        intent: baseIntent,
        previewAction: action,
        commit: { action: async () => ({ ok: true }), reservationId: "res-1", expectedVersion: 1 },
      }),
    ),
  );
  await flush();
  const commitBlock = byTestId(ctx.container, "pricing-commit")!;
  assert.ok(commitBlock, "the commit control renders");
  assert.equal(commitBlock.tagName, "DIV", "it must not be a <form>");
  // The whole preview subtree must contain no form at all.
  assert.equal(byTestId(ctx.container, "pricing-preview")!.querySelectorAll("form").length, 0, "no nested <form> anywhere in the preview");
  // The confirm control must not submit the surrounding form either.
  assert.equal((byTestId(ctx.container, "pricing-commit-confirm") as HTMLButtonElement).type, "button");
  ctx.unmount();
});

test("unsaved pricing-relevant edits disable the commit (no stale pricing)", async () => {
  let calls = 0;
  const commitAction = async () => { calls += 1; return { ok: true }; };
  const action: PreviewFn = async () => ({ ok: true, preview: previewData() });
  const ctx = render(
    h(PricingPreview, {
      intent: baseIntent,
      previewAction: action,
      commit: { action: commitAction, reservationId: "res-1", expectedVersion: 1, dirty: true },
    }),
  );
  await flush();
  assert.ok(byTestId(ctx.container, "pricing-commit-dirty"), "the operator is told to save first");
  const confirm = byTestId(ctx.container, "pricing-commit-confirm") as HTMLButtonElement;
  assert.equal(confirm.disabled, true, "commit is disabled while edits are unsaved");
  const { fireEvent, act } = await import("@testing-library/react");
  await act(async () => { fireEvent.click(confirm); });
  await flush();
  assert.equal(calls, 0, "a dirty panel can never commit stale pricing");
  ctx.unmount();
});

test("the committed total is exactly the displayed total", async () => {
  let echoed: string | null = null;
  const commitAction = async (_s: unknown, fd: FormData) => {
    echoed = String(fd.get("previewed_total_cents"));
    return { ok: true };
  };
  // The preview shows 337.00 (33700 cents); that exact number must be asserted.
  const action: PreviewFn = async () => ({ ok: true, preview: previewData({ totalLocalCents: 33700 }) });
  const ctx = render(
    h(PricingPreview, {
      intent: baseIntent,
      previewAction: action,
      commit: { action: commitAction, reservationId: "res-1", expectedVersion: 2 },
    }),
  );
  await flush();
  const shown = (byTestId(ctx.container, "pricing-total") as HTMLElement).textContent ?? "";
  assert.match(shown, /337[.,]00/, "the panel displays 337.00");
  const { fireEvent, act } = await import("@testing-library/react");
  await act(async () => { fireEvent.click(byTestId(ctx.container, "pricing-commit-confirm")!); });
  await flush();
  assert.equal(echoed, "33700", "the committed assertion equals the displayed total");
  ctx.unmount();
});

test("a zero total cannot be committed until the approval reason is filled", async () => {
  const action: PreviewFn = async () => ({ ok: true, preview: previewData({ totalLocalCents: 0, adultAmountCents: 0, subtotalCents: 0 }) });
  const ctx = render(
    h(PricingPreview, {
      intent: baseIntent,
      previewAction: action,
      commit: { action: async () => ({ ok: true }), reservationId: "res-1", expectedVersion: 0 },
    }),
  );
  await flush();
  const confirm = byTestId(ctx.container, "pricing-commit-confirm") as HTMLButtonElement;
  assert.equal(confirm.disabled, true, "blocked until a reason is given");
  const { fireEvent } = await import("@testing-library/react");
  fireEvent.change(byTestId(ctx.container, "pricing-zero-reason")!, { target: { value: "Manager approved" } });
  await flush();
  assert.equal((byTestId(ctx.container, "pricing-commit-confirm") as HTMLButtonElement).disabled, false, "enabled once approved");
  ctx.unmount();
});
