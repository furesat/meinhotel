import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import test from "node:test";

const ROOT = process.cwd();
const SCAN_ROOTS = [join(ROOT, "supabase", "tests"), join(ROOT, "tests")];
const UUID_SHAPED_TOKEN = /\b[0-9A-Za-z]{8}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{4}-[0-9A-Za-z]{12}\b/g;
const CANONICAL_UUID = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) out.push(...walk(path));
    else if (path.endsWith(".sql") || path.endsWith(".ts")) out.push(path);
  }
  return out;
}

test("DB/test fixture UUID-shaped literals are valid hexadecimal UUIDs", () => {
  const invalid: string[] = [];

  for (const root of SCAN_ROOTS) {
    for (const file of walk(root)) {
      const content = readFileSync(file, "utf8");
      for (const match of content.matchAll(UUID_SHAPED_TOKEN)) {
        const value = match[0];
        if (!CANONICAL_UUID.test(value)) {
          const line = content.slice(0, match.index ?? 0).split("\n").length;
          invalid.push(`${relative(ROOT, file)}:${line} -> ${value}`);
        }
      }
    }
  }

  assert.deepEqual(
    invalid,
    [],
    `Invalid UUID-shaped fixture literals found:\n${invalid.join("\n")}`,
  );
});
