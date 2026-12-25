import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Section } from "../components/website/ui";

(globalThis as { React?: typeof React }).React = React;

const ROOT = join(process.cwd(), "app/site/[tenant]/[locale]");

test("a section names the page with an h1 only where it is the page title", () => {
  assert.match(renderToStaticMarkup(React.createElement(Section, { title: "Zimmer", pageTitle: true })), /<h1[^>]*>Zimmer<\/h1>/);
  assert.match(renderToStaticMarkup(React.createElement(Section, { title: "Zimmer" })), /<h2[^>]*>Zimmer<\/h2>/);
});

test("website pages built from sections have exactly one page title", () => {
  const pages = readdirSync(ROOT, { recursive: true }).map(String).filter((file) => file.endsWith("page.tsx"));
  assert.ok(pages.length > 10);
  for (const file of pages) {
    const source = readFileSync(join(ROOT, file), "utf8");
    if (!/<Section[\s>]/.test(source)) continue;
    const titles = (source.match(/<Section\s+pageTitle\b/g) ?? []).length + (source.match(/<h1[\s>]/g) ?? []).length;
    assert.equal(titles, 1, file);
  }
});

test("search engines read robots.txt and the sitemap without signing in", () => {
  const middleware = readFileSync(join(process.cwd(), "middleware.ts"), "utf8");
  const open = middleware.indexOf('pathname === "/robots.txt" || pathname === "/sitemap.xml"');
  assert.ok(open > 0 && open < middleware.indexOf("await updateSession(request)"));
});
