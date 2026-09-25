import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

// The command menu decides check-in / no-show / reinstate / undo check-out
// from the stay dates and the hotel's day. A call site that omits them made
// reinstate and undo check-out silently disappear (checkOut undefined), and a
// UTC "today" hid check-in for today's arrivals after local midnight.
const MENUS = ["ReservationActionsButton", "ReservationMenuItems", "ReservationBarMenu"];

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return files(path);
    return path.endsWith(".tsx") ? [path] : [];
  });
}

test("every reservation menu call site passes checkIn, checkOut and today", () => {
  let seen = 0;
  for (const file of [...files("components"), ...files("app")]) {
    const source = readFileSync(file, "utf8");
    for (const menu of MENUS) {
      const pattern = new RegExp(`<${menu}\\b([\\s\\S]*?)>`, "g");
      for (const match of source.matchAll(pattern)) {
        const props = match[1];
        seen += 1;
        for (const prop of ["checkIn=", "checkOut=", "today="]) {
          assert.ok(props.includes(prop), `${file}: <${menu}> is missing ${prop.slice(0, -1)}`);
        }
      }
    }
  }
  assert.ok(seen >= 5, `expected to find the menu call sites, found ${seen}`);
});

test("the command context never uses the UTC day", () => {
  const source = readFileSync("components/front-office/reservation-actions.tsx", "utf8");
  assert.doesNotMatch(source, /today:\s*new Date\(\)\.toISOString\(\)/);
});
