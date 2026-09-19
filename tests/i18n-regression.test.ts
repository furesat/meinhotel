import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { receptionStrings } from "../lib/front-office/reception-i18n";
import {
  reservationCommandGroupLabel,
  reservationCommandText,
} from "../lib/front-office/reservation-command-i18n";
import { reservationsCenterStrings } from "../lib/front-office/reservations-center-i18n";
import { getWindowStrings } from "../lib/windows/i18n";

test("core front-office dictionaries expose German and Turkish labels independently", () => {
  assert.equal(receptionStrings.de.filters.today, "Heute");
  assert.equal(receptionStrings.tr.filters.today, "Bugün");
  assert.equal(receptionStrings.de.newReservation, "Neue Reservierung");
  assert.equal(receptionStrings.tr.newReservation, "Yeni rezervasyon");

  assert.equal(reservationsCenterStrings.de.title, "Reservierungszentrale");
  assert.equal(reservationsCenterStrings.tr.title, "Rezervasyon Merkezi");
  assert.equal(reservationsCenterStrings.de.housekeeping.clean, "Sauber");
  assert.equal(reservationsCenterStrings.tr.housekeeping.clean, "Temiz");

  assert.equal(getWindowStrings("de").modules.reception, "Rezeption");
  assert.equal(getWindowStrings("tr").modules.reception, "Resepsiyon");
  assert.equal(getWindowStrings("tr").modules.housekeeping, "Kat Hizmetleri");
});

test("shared reservation command presentation is localized without changing command ids", () => {
  assert.equal(
    reservationCommandText("de", "assign-room", { label: "fallback" }).label,
    "Zimmer automatisch zuweisen",
  );
  assert.equal(
    reservationCommandText("tr", "assign-room", { label: "fallback" }).label,
    "Oda ata (otomatik)",
  );
  assert.equal(reservationCommandGroupLabel("de", "guest"), "Gast");
  assert.equal(reservationCommandGroupLabel("tr", "guest"), "Misafir");
});

test("new front-office surfaces do not reintroduce the hardcoded Turkish labels that caused mixed locales", () => {
  const files = [
    "components/app-shell.tsx",
    "components/dashboard/dashboard-screen.tsx",
    "components/front-office/reception-screen.tsx",
    "components/front-office/reservations-center.tsx",
  ];

  const forbiddenJsx = [
    />\s*Resepsiyon\s*</,
    />\s*Yeni Rezervasyon\s*</,
    />\s*Lejant\s*</,
    />\s*Doluluk\s*</,
    />\s*Bekleyen Giriş\s*</,
    />\s*Bekleyen Çıkış\s*</,
    />\s*Uyarılar & Görevler\s*</,
    /placeholder="Misafir adı…"/,
    /placeholder="Rezervasyon ara:/,
  ];

  for (const path of files) {
    const source = readFileSync(path, "utf8");
    for (const pattern of forbiddenJsx) {
      assert.doesNotMatch(source, pattern, `${path} contains hardcoded UI text matching ${pattern}`);
    }
  }
});
