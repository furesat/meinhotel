// CSV export safety: spreadsheet formula neutralization + RFC-style quoting.
// Every operator-export cell passes through serializeCsvCell — these tests pin
// the exact behaviour so an unneutralized guest-controlled formula can never
// reach a downloaded file again.
import test from "node:test";
import assert from "node:assert/strict";
import { buildCsvContent, serializeCsvCell, serializeCsvRow } from "../lib/front-office/csv";

test("normal text is quoted verbatim", () => {
  assert.equal(serializeCsvCell("Ada Lovelace"), '"Ada Lovelace"');
});

test("null and undefined become empty quoted cells", () => {
  assert.equal(serializeCsvCell(null), '""');
  assert.equal(serializeCsvCell(undefined), '""');
});

test("numbers and booleans are stringified", () => {
  assert.equal(serializeCsvCell(4200), '"4200"');
  assert.equal(serializeCsvCell(false), '"false"');
});

test("semicolons and commas survive as data inside the quoted cell", () => {
  assert.equal(serializeCsvCell("Oda; 101"), '"Oda; 101"');
  assert.equal(serializeCsvCell("a,b"), '"a,b"');
});

test("double quotes are doubled", () => {
  assert.equal(serializeCsvCell('Say "hi"'), '"Say ""hi"""');
});

test("CR/LF stay inside the cell", () => {
  assert.equal(serializeCsvCell("line1\nline2"), '"line1\nline2"');
  assert.equal(serializeCsvCell("a\r\nb"), '"a\r\nb"');
});

test("leading = formula is neutralized with a quote prefix", () => {
  assert.equal(serializeCsvCell("=SUM(A1:A2)"), "\"'=SUM(A1:A2)\"");
});

test("leading + - @ are neutralized", () => {
  assert.equal(serializeCsvCell("+123"), "\"'+123\"");
  assert.equal(serializeCsvCell("-1+2"), "\"'-1+2\"");
  assert.equal(serializeCsvCell("@command"), "\"'@command\"");
});

test("formula character after leading spaces is still neutralized", () => {
  assert.equal(serializeCsvCell("   =2+5"), "\"'   =2+5\"");
});

test("formula character after tab / CR / LF is still neutralized", () => {
  assert.equal(serializeCsvCell("\t=cmd()"), "\"'\t=cmd()\"");
  assert.equal(serializeCsvCell("\r\n=1"), "\"'\r\n=1\"");
});

test("Turkish and German text passes through unchanged", () => {
  assert.equal(serializeCsvCell("Çağla Öztürk"), '"Çağla Öztürk"');
  assert.equal(serializeCsvCell("Müller-Lüdenscheidt"), '"Müller-Lüdenscheidt"');
});

test("a leading hyphen in a name is neutralized too (no formula whitelisting)", () => {
  assert.equal(serializeCsvCell("-Ada"), "\"'-Ada\"");
});

test("serializeCsvRow joins sanitized cells with the delimiter", () => {
  assert.equal(serializeCsvRow(["a", "=b", null]), '"a";"\'=b";""');
});

test("buildCsvContent output never contains an unneutralized formula-leading user value", () => {
  const content = buildCsvContent(
    ["ID", "Misafir", "Kanal"],
    [
      ["r1", "=HYPERLINK(evil)", "Booking; Direkt"],
      ["r2", '+SUM(1)\n"x"', "@cmd"],
    ],
  );
  for (const line of content.split("\n").slice(1)) {
    for (const cell of line.split('";"')) {
      const inner = cell.replace(/^"/, "").replace(/"$/, "");
      assert.ok(!/^[\s]*[=+\-@]/.test(inner), `unneutralized cell: ${inner}`);
    }
  }
  assert.match(content, /'=HYPERLINK\(evil\)/);
  assert.match(content, /'@cmd/);
});
