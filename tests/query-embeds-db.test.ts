// Proof that no query joins two tables that are linked more than once without
// saying which link it means. PostgREST answers such a query with an error, and
// a page that ignores it looks empty: open invoices, the cash desk and payment
// receipts were broken that way after a second (hotel_id, …) key was added.
// SKIPS without a throwaway database in PMS_TEST_DATABASE_URL.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";

const URL = process.env.PMS_TEST_DATABASE_URL;
const MIGRATIONS = path.join(process.cwd(), "supabase", "migrations");
const BOOTSTRAP = path.join(process.cwd(), "supabase", "tests", "harness", "bootstrap.sql");

type Embed = { parent: string; child: string; hinted: boolean };

/** Every `child(…)` inside a select list, with the table it hangs on. */
function embeds(parent: string, select: string): Embed[] {
  const found: Embed[] = [];
  const stack = [parent];
  const token = /(?:[\w"]+:)?(\w+)((?:!\w+)*)\s*\(|\)/g;
  for (const match of select.matchAll(token)) {
    if (match[0] === ")") { stack.pop(); continue; }
    const hints = match[2].split("!").filter((hint) => hint && hint !== "inner" && hint !== "left");
    found.push({ parent: stack[stack.length - 1], child: match[1], hinted: hints.length > 0 });
    stack.push(match[1]);
  }
  return found;
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const file = path.join(dir, name);
    return statSync(file).isDirectory() ? sourceFiles(file) : /\.tsx?$/.test(name) ? [file] : [];
  });
}

/** Table and select text of every `.from("t")….select("…")` in a file. */
function queries(file: string): { table: string; select: string; line: number }[] {
  const source = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const constants = new Map<string, string>();
  const text = (node: ts.Node | undefined): string | null =>
    !node ? null
      : ts.isStringLiteralLike(node) ? node.text
      : ts.isIdentifier(node) ? constants.get(node.text) ?? null
      : ts.isAsExpression(node) || ts.isParenthesizedExpression(node) ? text(node.expression)
      : ts.isTemplateExpression(node) ? node.head.text + node.templateSpans.map((span) => (text(span.expression) ?? "") + span.literal.text).join("")
      : null;
  const found: { table: string; select: string; line: number }[] = [];
  const visit = (node: ts.Node, collect: boolean) => {
    if (!collect && ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      const value = text(node.initializer);
      if (value) constants.set(node.name.text, value);
    }
    if (collect && ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "select") {
      let cursor: ts.Node | undefined = node.expression.expression;
      let table: string | null = null;
      while (cursor && !table) {
        if (ts.isCallExpression(cursor) && ts.isPropertyAccessExpression(cursor.expression) && cursor.expression.name.text === "from") table = text(cursor.arguments[0]);
        cursor = ts.isCallExpression(cursor) || ts.isPropertyAccessExpression(cursor) || ts.isAsExpression(cursor) || ts.isParenthesizedExpression(cursor) ? cursor.expression : undefined;
      }
      const select = text(node.arguments[0]);
      if (table && select) found.push({ table, select, line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1 });
    }
    ts.forEachChild(node, (child) => visit(child, collect));
  };
  visit(source, false);
  visit(source, true);
  return found;
}

test("the select list is split into its joins", () => {
  assert.deepEqual(embeds("payments", "id, reservations!payments_reservation_id_fkey(rooms(number), g:guests!inner(id)), invoices(id)"), [
    { parent: "payments", child: "reservations", hinted: true },
    { parent: "reservations", child: "rooms", hinted: false },
    { parent: "reservations", child: "guests", hinted: false },
    { parent: "payments", child: "invoices", hinted: false },
  ]);
});

(URL ? test : test.skip)("every join in the code names its link when two tables are linked twice", () => {
  const psql = (...args: string[]) => execFileSync("psql", ["-v", "ON_ERROR_STOP=1", "-qAt", URL as string, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  psql("-c", "drop schema if exists public cascade; create schema public; drop schema if exists auth cascade;");
  psql("-f", BOOTSTRAP);
  for (const file of readdirSync(MIGRATIONS).filter((name) => name.endsWith(".sql")).sort()) psql("-f", path.join(MIGRATIONS, file));
  const links = new Map<string, number>();
  for (const row of psql("-F", "|", "-c", "select conrelid::regclass, confrelid::regclass from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace").trim().split("\n")) {
    const [from, to] = row.split("|");
    for (const key of from === to ? [`${from}>${to}`] : [`${from}>${to}`, `${to}>${from}`]) links.set(key, (links.get(key) ?? 0) + 1);
  }
  const ambiguous: string[] = [];
  let checked = 0;
  for (const file of ["app", "components", "lib", "server"].flatMap((dir) => sourceFiles(path.join(process.cwd(), dir)))) {
    for (const query of queries(file)) {
      for (const embed of embeds(query.table, query.select)) {
        checked += 1;
        if (!embed.hinted && (links.get(`${embed.parent}>${embed.child}`) ?? 0) > 1) ambiguous.push(`${path.relative(process.cwd(), file)}:${query.line} ${embed.parent} → ${embed.child}`);
      }
    }
  }
  assert.ok(checked > 50, `only ${checked} joins found`);
  assert.deepEqual(ambiguous, []);
});
