/* eslint-disable @typescript-eslint/no-explicit-any */
import { render, flush, click } from "./helpers/dom";
import { createElement as h } from "react";
import test, { afterEach } from "node:test";
import { cleanup, fireEvent } from "@testing-library/react";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import { SiteHeader } from "../components/website/site-header";
import { buildNav } from "../lib/website/nav";
import { getWebsiteDictionary } from "../lib/website/i18n";

afterEach(cleanup);

// The full-screen menu covers the ENTIRE site when it is open. If it fails to
// hide, the hotel has no website — every page is a dark panel. That happened
// once: the panel was hidden with the `hidden` attribute while Tailwind's
// `flex` class set display:flex, and an author rule always beats the user-agent
// rule behind `hidden`. These tests exist so it cannot happen again.

const dict = getWebsiteDictionary("de");

function setup() {
  const router = {
    back() {},
    forward() {},
    refresh() {},
    replace() {},
    prefetch: async () => {},
    push() {},
  };
  const nav = buildNav({
    routing: { basePath: "/hotel/alpin-panorama" },
    locale: "de",
    locales: ["de", "en"],
    dict,
    pathname: "/",
    sections: ["wellness", "culinary", "experiences", "summer", "winter", "offers", "journey", "faq"],
  });
  const ctx = render(
    h(
      AppRouterContext.Provider,
      { value: router as any },
      h(SiteHeader as any, {
        nav,
        brandName: "Alpin Panorama Grand Resort",
        logoUrl: null,
        phone: "+43 662 000 000",
        dict,
        transparent: true,
      }),
    ),
  );
  const panel = () => ctx.container.querySelector("#website-menu") as HTMLElement;
  return { ctx, panel };
}

/** What the browser would actually do with the panel's classes and attributes. */
function panelState(panel: HTMLElement) {
  const classes = panel.className.split(/\s+/);
  return {
    ariaHidden: panel.getAttribute("aria-hidden"),
    invisible: classes.includes("invisible"),
    inert: classes.includes("pointer-events-none"),
    // The attribute that started the incident: `hidden` cannot hide an element
    // that a class also gives a display value.
    usesHiddenAttribute: panel.hasAttribute("hidden"),
  };
}

test("the full-screen menu is closed on load and does not cover the site", () => {
  const { panel } = setup();
  const state = panelState(panel());
  assert.equal(state.ariaHidden, "true");
  assert.equal(state.invisible, true, "a closed menu must be visibility:hidden, not merely transparent");
  assert.equal(state.inert, true, "a closed menu must not swallow taps");
  assert.equal(state.usesHiddenAttribute, false, "the `hidden` attribute is defeated by the panel's display class");
});

test("the burger opens the menu and the close button closes it again", async () => {
  const { ctx, panel } = setup();

  click(ctx.getByRole("button", { name: dict.nav.menu }));
  await flush();
  assert.equal(panelState(panel()).ariaHidden, "false");
  assert.equal(panelState(panel()).invisible, false);

  click(ctx.getByRole("button", { name: dict.nav.close }));
  await flush();
  assert.equal(panelState(panel()).ariaHidden, "true");
  assert.equal(panelState(panel()).invisible, true);
  ctx.unmount();
});

test("Escape closes the menu — a guest must never be trapped behind it", async () => {
  const { ctx, panel } = setup();
  click(ctx.getByRole("button", { name: dict.nav.menu }));
  await flush();
  assert.equal(panelState(panel()).ariaHidden, "false");

  fireEvent.keyDown(window, { key: "Escape" });
  await flush();
  assert.equal(panelState(panel()).ariaHidden, "true");
  ctx.unmount();
});

test("following a link closes the menu instead of leaving it over the new page", async () => {
  const { ctx, panel } = setup();
  click(ctx.getByRole("button", { name: dict.nav.menu }));
  await flush();

  const wellness = Array.from(panel().querySelectorAll("a")).find((link) => link.textContent === dict.nav.wellness);
  assert.ok(wellness, "the menu should offer the Wellness page");
  click(wellness);
  await flush();
  assert.equal(panelState(panel()).ariaHidden, "true");
  ctx.unmount();
});

test("the page behind the menu is locked while it is open and released afterwards", async () => {
  const { ctx } = setup();
  assert.equal(document.body.style.overflow, "");

  click(ctx.getByRole("button", { name: dict.nav.menu }));
  await flush();
  assert.equal(document.body.style.overflow, "hidden");

  click(ctx.getByRole("button", { name: dict.nav.close }));
  await flush();
  assert.equal(document.body.style.overflow, "");
  ctx.unmount();
});

test("no element is hidden with the `hidden` attribute while a class gives it a display", () => {
  // Source-level guard: this combination silently does nothing, and it is not
  // visible in a diff unless you already know the rule.
  const DISPLAY_CLASSES = /\b(flex|grid|block|inline-flex|inline-grid|inline-block|table|contents)\b/;
  // A standalone `hidden` attribute — never `aria-hidden` or `data-hidden`.
  const HIDDEN_ATTRIBUTE = /(?:^|[\s{])hidden(?:[\s=>/]|$)/;

  for (const file of [
    "components/website/site-header.tsx",
    "components/website/sticky-cta.tsx",
    "components/website/booking-wizard.tsx",
    "components/website/booking-bar.tsx",
    "components/website/newsletter.tsx",
    "components/website/sections.tsx",
    "components/website/ui.tsx",
  ]) {
    const source = readFileSync(file, "utf8");
    for (const [tag] of source.matchAll(/<[A-Za-z][^>]*>/g)) {
      if (!HIDDEN_ATTRIBUTE.test(tag)) continue;
      const className = tag.match(/className=[`"']([^`"']*)/)?.[1] ?? "";
      assert.equal(
        DISPLAY_CLASSES.test(className),
        false,
        `${file}: an element carries the \`hidden\` attribute AND a display class (${className.slice(0, 70)}) — the class wins and the element stays on screen`,
      );
    }
  }
});
