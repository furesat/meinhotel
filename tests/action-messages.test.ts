import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { translateActionMessage } from "../lib/messages/action-messages";

test("a message arrives in the reader's language, whatever language it was written in", () => {
  assert.equal(translateActionMessage("Permission denied.", "de"), "Dafür fehlt Ihnen die Berechtigung.");
  assert.equal(translateActionMessage("Bu işlem için yetkiniz yok.", "en"), "You do not have permission for this.");
  assert.equal(translateActionMessage("Enter a valid email.", "tr"), "Lütfen geçerli bir e-posta adresi girin.");
  assert.equal(translateActionMessage(undefined, "de"), undefined);
});

test("numbers inside a message survive the translation", () => {
  assert.match(translateActionMessage("This category is used by 3 room(s). Reassign or remove those rooms first.", "de"), /3 Zimmer/);
  assert.equal(translateActionMessage("4 check-in yapıldı · 1 atlandı.", "de"), "4 eingecheckt, 1 übersprungen.");
  assert.match(translateActionMessage("Oda kapasitesi 2 kişi; 5 kişi seçildi.", "en"), /sleeps 2; you entered 5/);
});

test("raw database text never reaches the desk", () => {
  for (const raw of [
    'new row violates row-level security policy for table "guests"',
    'null value in column "name" violates not-null constraint',
    "Could not find the 'x' column of 'y' in the schema cache",
  ]) {
    for (const language of ["de", "en", "tr"] as const) {
      assert.doesNotMatch(translateActionMessage(raw, language), /policy|column|schema|constraint/);
    }
  }
});

test("text that is already translated is left alone", () => {
  assert.equal(translateActionMessage("Zahlung gespeichert.", "de"), "Zahlung gespeichert.");
});

test("every fixed sentence in the server actions has a German version", () => {
  const dir = path.join(process.cwd(), "server", "actions");
  const missing: string[] = [];
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".ts"))) {
    const source = readFileSync(path.join(dir, file), "utf8");
    // Sentences handed to the page: actionError(path, "…"), fail(group, "…"), { ok: false, error: "…" }.
    for (const match of source.matchAll(/(?:(?:actionError|actionNotice|fail)\([^;"]*(?:"\/[^"]*",\s*)?|(?<!Type: )\berror: |\?\? |\n  [a-z]+_[a-z_]+: )"([A-ZÇĞİÖŞÜ][^"\n]{5,}\.)"/g)) {
      const text = match[1];
      if (/[äöüß]|\bdie\b|\bder\b|\bnicht\b/i.test(text) && !/[ğışİŞĞ]/.test(text)) continue; // German already
      if (translateActionMessage(text, "de") === text) missing.push(`${file}: ${text}`);
    }
  }
  assert.deepEqual(missing, []);
});
