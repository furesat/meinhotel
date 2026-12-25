/* eslint-disable @typescript-eslint/no-explicit-any */
import { render, flush, click } from "./helpers/dom";
import { createElement as h } from "react";
import test, { afterEach } from "node:test";
import { cleanup, fireEvent } from "@testing-library/react";
import assert from "node:assert/strict";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { BookingWizard } from "../components/website/booking-wizard";
import { getWebsiteDictionary } from "../lib/website/i18n";

afterEach(cleanup);

// The booking engine is driven entirely by three injected server actions, so the
// whole guest flow can be exercised here without a database. What these tests
// pin down is the part that must never regress: the browser decides WHAT the
// guest wants, the server decides WHAT IT COSTS and whether it is bookable.

const dict = getWebsiteDictionary("de");
const STAY = { checkIn: "2026-10-12", checkOut: "2026-10-15", adults: 2, childAges: [], rooms: 1 };

const OPTION = {
  roomTypeId: "rt-1",
  ratePlanId: "rp-1",
  roomName: "Alpin Doppelzimmer",
  roomSlug: "alpin-doppelzimmer",
  description: "Zirbenholz und Bergwaldblick.",
  imageUrl: null,
  amenities: ["WLAN"],
  maxTotal: 3,
  maxAdults: 2,
  availableRooms: 9,
  nights: 3,
  rooms: 1,
  unitTotalCents: 49_500,
  totalCents: 49_500,
  taxCents: 0,
  perNightCents: 16_500,
  currency: "EUR",
  rateName: "Alpin Flexibel",
  boardLabel: "Frühstück",
  refundable: true,
  cancellationPolicy: "Kostenfrei bis 14 Tage vor Anreise.",
};

const EXTRA = {
  id: "extra-parking",
  code: "PARKING",
  name: "Tiefgaragenplatz",
  description: "",
  pricingMode: "per_night",
  priceCents: 1_800,
  maxQuantity: 2,
  imageUrl: null,
};

function quoteFor(totalCents: number, extras: any[] = []) {
  return {
    currency: "EUR",
    nights: 3,
    rooms: 1,
    adults: 2,
    childAges: [],
    room: {
      roomTypeId: OPTION.roomTypeId,
      ratePlanId: OPTION.ratePlanId,
      roomLabel: OPTION.roomName,
      rateLabel: OPTION.rateName,
      boardLabel: OPTION.boardLabel,
      rooms: 1,
      nights: 3,
      adults: 2,
      childAges: [],
      unitTotalCents: OPTION.unitTotalCents,
      totalCents: OPTION.unitTotalCents,
      taxCents: 0,
      refundable: true,
    },
    extras,
    roomsTotalCents: OPTION.unitTotalCents,
    extrasTotalCents: extras.reduce((sum, line) => sum + line.totalCents, 0),
    taxCents: 0,
    totalCents,
    payment: { mode: "pay_at_hotel", dueNowCents: 0, dueAtHotelCents: totalCents, status: "due_at_hotel" },
  };
}

type Harness = {
  searchCalls: any[];
  quoteCalls: any[];
  confirmCalls: any[];
  pushes: string[];
};

function setup(
  overrides: {
    search?: (input: any) => Promise<any>;
    quote?: (input: any) => Promise<any>;
    confirm?: (input: any) => Promise<any>;
    initialStay?: typeof STAY | null;
    extras?: any[];
  } = {},
) {
  const harness: Harness = { searchCalls: [], quoteCalls: [], confirmCalls: [], pushes: [] };
  const extras = overrides.extras ?? [EXTRA];

  const searchAction = async (input: any) => {
    harness.searchCalls.push(input);
    return (
      (await overrides.search?.(input)) ?? {
        ok: true,
        options: [OPTION],
        extras,
        nights: 3,
        rooms: 1,
        currency: "EUR",
        paymentModes: ["pay_at_hotel"],
      }
    );
  };
  const quoteAction = async (input: any) => {
    harness.quoteCalls.push(input);
    return (await overrides.quote?.(input)) ?? { ok: true, quote: quoteFor(OPTION.totalCents) };
  };
  const confirmAction = async (input: any) => {
    harness.confirmCalls.push(input);
    return (await overrides.confirm?.(input)) ?? { ok: true, reference: "0CC37EEC", token: "tok-123", duplicate: false };
  };

  const router = {
    back() {},
    forward() {},
    refresh() {},
    replace() {},
    prefetch: async () => {},
    push(href: string) {
      harness.pushes.push(href);
    },
  };

  const element = h(
    AppRouterContext.Provider,
    { value: router as any },
    h(BookingWizard as any, {
      searchAction,
      quoteAction,
      confirmAction,
      tenantKey: "alpin-panorama",
      locale: "de",
      hotelId: "hotel-1",
      dict,
      today: "2026-09-19",
      currency: "EUR",
      initialStay: overrides.initialStay === undefined ? STAY : overrides.initialStay,
      fallbackStay: STAY,
      limits: { maxAdults: 4, maxChildren: 2, couplesOnly: false, maxRooms: 3 },
      confirmationBase: "/hotel/alpin-panorama/de/booking",
      preselect: { roomTypeId: null, ratePlanId: null },
      askAddress: false,
      cancellationPolicy: "Kostenfrei bis 14 Tage vor Anreise.",
      roomPreviews: [],
    }),
  );

  return { harness, ctx: render(element) };
}

function buttons(ctx: ReturnType<typeof render>, name: string): HTMLElement[] {
  return ctx.getAllByRole("button", { name }) as HTMLElement[];
}

async function selectRoom(ctx: ReturnType<typeof render>) {
  click(buttons(ctx, dict.booking.select)[0]);
  await flush();
}

function fillGuest(ctx: ReturnType<typeof render>, overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    "given-name": "Ada",
    "family-name": "Lovelace",
    email: "ada@example.com",
    tel: "+43 660 1234567",
    ...overrides,
  };
  for (const [autocomplete, value] of Object.entries(values)) {
    const input = ctx.container.querySelector(`input[autocomplete="${autocomplete}"]`) as HTMLInputElement | null;
    if (input) fireEvent.change(input, { target: { value } });
  }
}

test("arriving with dates searches the PMS immediately — the guest is never asked twice", async () => {
  const { harness, ctx } = setup();
  await flush();

  assert.equal(harness.searchCalls.length, 1);
  assert.deepEqual(harness.searchCalls[0], {
    tenant: "alpin-panorama",
    locale: "de",
    check_in: "2026-10-12",
    check_out: "2026-10-15",
    adults: 2,
    child_ages: [],
    rooms: 1,
  });
  assert.match(ctx.container.textContent ?? "", /Alpin Doppelzimmer/);
  assert.match(ctx.container.textContent ?? "", /Alpin Flexibel/);
  assert.match(ctx.container.textContent ?? "", /495[,.]00/); // server price, formatted
  assert.match(ctx.container.textContent ?? "", /Kostenfrei bis 14 Tage/); // policy before paying
  ctx.unmount();
});

test("without dates the engine shows its search step instead of guessing", async () => {
  const { harness, ctx } = setup({ initialStay: null });
  await flush();
  assert.equal(harness.searchCalls.length, 0);
  assert.match(ctx.container.textContent ?? "", new RegExp(dict.booking.searchTitle));
  ctx.unmount();
});

test("the summary shows the SERVER total, never a number the browser computed", async () => {
  // The server answers with a different total than the listed option price; the
  // summary must follow the server (taxes, rules, promotions live there).
  const { harness, ctx } = setup({ quote: async () => ({ ok: true, quote: quoteFor(61_234) }) });
  await flush();
  await selectRoom(ctx);

  assert.equal(harness.quoteCalls.length, 1);
  assert.equal(harness.quoteCalls[0].room_type_id, "rt-1");
  assert.equal(harness.quoteCalls[0].rate_plan_id, "rp-1");
  assert.deepEqual(harness.quoteCalls[0].extras, []);
  assert.match(ctx.container.textContent ?? "", /612[,.]34/);
  assert.equal(/495[,.]00\s*€?\s*$/.test(ctx.container.textContent ?? ""), false);
  ctx.unmount();
});

test("adding an extra re-prices on the server with the guest's selection", async () => {
  const { harness, ctx } = setup({
    quote: async (input: any) =>
      input.extras.length
        ? { ok: true, quote: quoteFor(54_900, [{ extraId: EXTRA.id, code: "PARKING", label: "Tiefgaragenplatz", pricingMode: "per_night", quantity: 1, unitPriceCents: 1_800, totalCents: 5_400 }]) }
        : { ok: true, quote: quoteFor(49_500) },
  });
  await flush();
  await selectRoom(ctx); // → extras step (the hotel has one extra)

  assert.match(ctx.container.textContent ?? "", /Tiefgaragenplatz/);
  click(ctx.getByRole("button", { name: "+" }));
  await flush();

  const last = harness.quoteCalls[harness.quoteCalls.length - 1];
  assert.deepEqual(last.extras, [{ extra_id: EXTRA.id, quantity: 1 }]);
  assert.match(ctx.container.textContent ?? "", /549[,.]00/);
  ctx.unmount();
});

test("incomplete or invalid guest details never reach the server", async () => {
  const { harness, ctx } = setup({ extras: [] });
  await flush();
  await selectRoom(ctx); // no extras → straight to the guest step

  // Nothing filled in yet.
  click(buttons(ctx, dict.common.continue)[0]);
  await flush();
  assert.equal(harness.confirmCalls.length, 0);
  assert.match(ctx.container.textContent ?? "", new RegExp(dict.common.required));

  // A malformed e-mail is still refused client-side (the server re-checks too).
  fillGuest(ctx, { email: "ada@" });
  click(buttons(ctx, dict.common.continue)[0]);
  await flush();
  assert.equal(harness.confirmCalls.length, 0);
  ctx.unmount();
});

test("a confirmed booking carries the full selection and lands on the confirmation page", async () => {
  const { harness, ctx } = setup({ extras: [] });
  await flush();
  await selectRoom(ctx);
  fillGuest(ctx);
  click(buttons(ctx, dict.common.continue)[0]);
  await flush();

  click(buttons(ctx, dict.booking.confirm)[0]);
  await flush();

  assert.equal(harness.confirmCalls.length, 1);
  const payload = harness.confirmCalls[0];
  assert.equal(payload.tenant, "alpin-panorama");
  assert.equal(payload.room_type_id, "rt-1");
  assert.equal(payload.rate_plan_id, "rp-1");
  assert.equal(payload.check_in, "2026-10-12");
  assert.equal(payload.first_name, "Ada");
  assert.equal(payload.email, "ada@example.com");
  assert.equal(payload.payment_mode, "pay_at_hotel");
  assert.ok(String(payload.idempotency_key).length >= 8, "a booking must carry an idempotency key");
  // No price field is ever sent from the browser.
  for (const key of Object.keys(payload)) assert.equal(/cents|price|total/i.test(key), false, `${key} must not be sent`);
  assert.deepEqual(harness.pushes, ["/hotel/alpin-panorama/de/booking/tok-123"]);
  ctx.unmount();
});

test("the confirmation page hears about the e-mail only when it really went out", async () => {
  for (const mailSent of [true, false]) {
    const { harness, ctx } = setup({ extras: [], confirm: async () => ({ ok: true, reference: "0CC37EEC", token: "tok-123", duplicate: false, mailSent }) });
    await flush();
    await selectRoom(ctx);
    fillGuest(ctx);
    click(buttons(ctx, dict.common.continue)[0]);
    await flush();
    click(buttons(ctx, dict.booking.confirm)[0]);
    await flush();
    assert.deepEqual(harness.pushes, [`/hotel/alpin-panorama/de/booking/tok-123${mailSent ? "?mail=sent" : ""}`]);
    ctx.unmount();
  }
});

test("a double click can never create two bookings", async () => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  const { harness, ctx } = setup({
    extras: [],
    confirm: async () => {
      await pending;
      return { ok: true, reference: "0CC37EEC", token: "tok-123", duplicate: false };
    },
  });
  await flush();
  await selectRoom(ctx);
  fillGuest(ctx);
  click(buttons(ctx, dict.common.continue)[0]);
  await flush();

  const confirmButtons = buttons(ctx, dict.booking.confirm);
  click(confirmButtons[0]);
  await flush();
  click(confirmButtons[0]);
  click(buttons(ctx, dict.booking.confirming)[0] ?? confirmButtons[0]);
  await flush();

  assert.equal(harness.confirmCalls.length, 1);
  release();
  await flush();
  assert.equal(harness.pushes.length, 1);
  ctx.unmount();
});

test("a sold-out answer explains itself and re-checks availability", async () => {
  const { harness, ctx } = setup({
    extras: [],
    confirm: async () => ({ ok: false, error: "sold_out" }),
  });
  await flush();
  await selectRoom(ctx);
  fillGuest(ctx);
  click(buttons(ctx, dict.common.continue)[0]);
  await flush();
  click(buttons(ctx, dict.booking.confirm)[0]);
  await flush();

  assert.match(ctx.container.textContent ?? "", new RegExp(dict.errors.soldOut));
  assert.equal(harness.searchCalls.length, 2, "the engine re-checks live availability");
  assert.equal(harness.pushes.length, 0, "no confirmation page for a booking that did not happen");
  ctx.unmount();
});

test("a stay with no availability gets an explanation, not an empty page", async () => {
  const { ctx } = setup({
    search: async () => ({ ok: true, options: [], extras: [], nights: 3, rooms: 1, currency: "EUR", paymentModes: ["pay_at_hotel"] }),
  });
  await flush();
  assert.match(ctx.container.textContent ?? "", new RegExp(dict.booking.noOptions));
  assert.match(ctx.container.textContent ?? "", new RegExp(dict.booking.modifySearch));
  ctx.unmount();
});

test("a hotel rule the stay breaks is shown in the guest's language", async () => {
  const { ctx } = setup({
    search: async () => ({ ok: false, error: "invalid_input", issue: { code: "min_stay", value: 4 } }),
  });
  await flush();
  assert.match(ctx.container.textContent ?? "", /mindestens 4 Nächte/i);
  ctx.unmount();
});
