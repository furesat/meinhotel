/* eslint-disable @typescript-eslint/no-explicit-any */
import { render, flush, click } from "./helpers/dom";
import { createElement as h } from "react";
import test, { afterEach } from "node:test";
import { cleanup, fireEvent } from "@testing-library/react";
import assert from "node:assert/strict";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { BookingBar } from "../components/website/booking-bar";
import { getWebsiteDictionary } from "../lib/website/i18n";

afterEach(cleanup);

// The booking bar is the website's conversion element: whatever it collects has
// to arrive in the engine as a URL, so a search can be shared and the guest is
// never asked for the same dates twice.

const dict = getWebsiteDictionary("de");

function setup(overrides: { limits?: any; initial?: any; bookHref?: string } = {}) {
  const pushes: string[] = [];
  const router = {
    back() {},
    forward() {},
    refresh() {},
    replace() {},
    prefetch: async () => {},
    push(href: string) {
      pushes.push(href);
    },
  };
  const ctx = render(
    h(
      AppRouterContext.Provider,
      { value: router as any },
      h(BookingBar as any, {
        bookHref: overrides.bookHref ?? "/hotel/alpin-panorama/de/book",
        dict,
        locale: "de",
        hotelId: "hotel-1",
        today: "2026-09-19",
        initial: overrides.initial ?? { checkIn: "2026-10-12", checkOut: "2026-10-15", adults: 2, childAges: [], rooms: 1 },
        limits: overrides.limits ?? { maxAdults: 4, maxChildren: 3, couplesOnly: false, maxRooms: 3 },
      }),
    ),
  );
  return { pushes, ctx };
}

function dates(ctx: ReturnType<typeof render>): HTMLInputElement[] {
  return Array.from(ctx.container.querySelectorAll('input[type="date"]')) as HTMLInputElement[];
}
function selects(ctx: ReturnType<typeof render>): HTMLSelectElement[] {
  return Array.from(ctx.container.querySelectorAll("select")) as HTMLSelectElement[];
}

test("the search carries dates, party and rooms into the booking engine", async () => {
  const { pushes, ctx } = setup();
  const [adults, children, rooms] = selects(ctx);
  fireEvent.change(adults, { target: { value: "3" } });
  fireEvent.change(children, { target: { value: "2" } });
  fireEvent.change(rooms, { target: { value: "2" } });
  await flush();

  // Two child-age pickers appear and default to a real age, never to blank.
  const ageSelects = selects(ctx).slice(3);
  assert.equal(ageSelects.length, 2);
  fireEvent.change(ageSelects[0], { target: { value: "4" } });
  await flush();

  click(ctx.getByRole("button", { name: dict.bookingBar.search }));
  await flush();

  assert.equal(pushes.length, 1);
  const url = new URL(pushes[0], "https://alpin-panorama.fures.tech");
  assert.equal(url.pathname, "/hotel/alpin-panorama/de/book");
  assert.equal(url.searchParams.get("check_in"), "2026-10-12");
  assert.equal(url.searchParams.get("check_out"), "2026-10-15");
  assert.equal(url.searchParams.get("adults"), "3");
  assert.equal(url.searchParams.get("children"), "4,8");
  assert.equal(url.searchParams.get("rooms"), "2");
  ctx.unmount();
});

test("moving the arrival past the departure fixes the departure instead of searching a negative stay", async () => {
  const { pushes, ctx } = setup();
  fireEvent.change(dates(ctx)[0], { target: { value: "2026-10-20" } });
  await flush();

  assert.equal(dates(ctx)[1].value, "2026-10-21");
  click(ctx.getByRole("button", { name: dict.bookingBar.search }));
  await flush();

  const url = new URL(pushes[0], "https://alpin-panorama.fures.tech");
  assert.equal(url.searchParams.get("check_in"), "2026-10-20");
  assert.equal(url.searchParams.get("check_out"), "2026-10-21");
  ctx.unmount();
});

test("an adults-only hotel never offers children", async () => {
  const { ctx } = setup({ limits: { maxAdults: 2, maxChildren: 0, couplesOnly: true, maxRooms: 2 } });
  // adults + rooms only: no children picker at all.
  assert.equal(selects(ctx).length, 2);
  assert.equal(/Kinder/.test(ctx.container.textContent ?? ""), false);
  ctx.unmount();
});

test("the guest can never pick more adults than the hotel allows", async () => {
  const { ctx } = setup({ limits: { maxAdults: 2, maxChildren: 1, couplesOnly: false, maxRooms: 1 } });
  const [adults, , rooms] = selects(ctx);
  assert.deepEqual(Array.from(adults.options).map((option) => option.value), ["1", "2"]);
  assert.deepEqual(Array.from(rooms.options).map((option) => option.value), ["1"]);
  ctx.unmount();
});

test("a single room and no children stay out of the URL", async () => {
  const { pushes, ctx } = setup();
  click(ctx.getByRole("button", { name: dict.bookingBar.search }));
  await flush();
  assert.equal(pushes[0], "/hotel/alpin-panorama/de/book?check_in=2026-10-12&check_out=2026-10-15&adults=2");
  ctx.unmount();
});

test("room-specific booking links retain existing selection and replace stale party parameters", async () => {
  const { pushes, ctx } = setup({ bookHref: "/hotel/alpin-panorama/de/book?room_type=deluxe&rate_plan=flex&children=8&rooms=2" });
  click(ctx.getByRole("button", { name: dict.bookingBar.search }));
  await flush();
  assert.equal(pushes.length, 1);
  const url = new URL(pushes[0], "https://alpin-panorama.fures.tech");
  assert.equal(url.searchParams.get("room_type"), "deluxe");
  assert.equal(url.searchParams.get("rate_plan"), "flex");
  assert.equal(url.searchParams.get("check_in"), "2026-10-12");
  assert.equal(url.searchParams.get("check_out"), "2026-10-15");
  assert.equal(url.searchParams.has("children"), false);
  assert.equal(url.searchParams.has("rooms"), false);
  ctx.unmount();
});
