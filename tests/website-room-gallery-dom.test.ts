import { render, click } from "./helpers/dom";
import { createElement as h } from "react";
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { cleanup } from "@testing-library/react";
import { RoomGallery } from "../components/website/room-gallery";

afterEach(cleanup);

test("desktop gallery exposes every unique photo and changes the main photograph", () => {
  const images = Array.from({ length: 8 }, (_, i) => ({ url: "/photo-" + i + ".webp", alt: { de: "Foto " + i } }));
  const ctx = render(h(RoomGallery, { images: [...images, images[0]], name: "Suite", locale: "de", defaultLocale: "de" }));
  const desktop = ctx.container.querySelector('[class~="sm:block"]');
  assert.ok(desktop);
  const thumbs = desktop.querySelectorAll("button");
  assert.equal(thumbs.length, 8);
  click(thumbs[7]);
  assert.equal(desktop.querySelector("img")?.getAttribute("src"), "/photo-7.webp");
  assert.equal(thumbs[7].getAttribute("aria-pressed"), "true");
  assert.equal(thumbs[0].getAttribute("aria-pressed"), "false");
});
