import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";

const read = (file: string) => readFileSync(file, "utf8");

test("brand v1.1 contains all 18 vector variants and no raster or external fonts", () => {
  const files = readdirSync("public/brand").filter((file) => file.endsWith(".svg"));
  assert.equal(files.length, 18);
  for (const file of files) {
    const svg = read(`public/brand/${file}`);
    assert.match(svg, /<svg[^>]*viewBox=/);
    assert.match(svg, /<path /);
    assert.doesNotMatch(svg, /<(image|text|script)\b|data:image/);
  }
  assert.equal(read("app/icon.svg"), read("public/brand/14-app-icon-navy.svg"));
});

test("platform chrome shares approved logo; tenant branding remains configurable", () => {
  const component = read("components/ui/brand-logo.tsx");
  for (const file of ["01-wordmark-primary-navy", "02-wordmark-reverse-white", "14-app-icon-navy"]) {
    assert.ok(component.includes(`/brand/${file}.svg`));
  }
  for (const file of ["components/system/auth-card.tsx", "app/datenschutz/page.tsx", "app/impressum/page.tsx", "app/demo/page.tsx", "components/app-shell.tsx", "components/pos/bar/pos-shell.tsx"]) {
    const source = read(file);
    assert.match(source, /<BrandLogo\b/);
    assert.doesNotMatch(source, /src="\/(logo|icon)\.png"/);
  }
  assert.ok(read("app/site/[tenant]/[locale]/layout.tsx").includes("logoUrl={config.brand.logoUrl}"));
});
