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
import { rateManagementStrings } from "../lib/rates/management-i18n";
import { roomDetailStrings } from "../lib/front-office/room-detail-i18n";
import { registrationStrings } from "../lib/front-office/registration-i18n";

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
    "app/(app)/dashboard/rates/rate-plans/page.tsx",
    "app/(app)/dashboard/rates/calendar/page.tsx",
    "app/(app)/dashboard/rates/child-pricing/page.tsx",
    "app/(app)/dashboard/rates/age-policy/page.tsx",
    "app/(app)/reservations/[id]/registration/page.tsx",
    "app/(app)/rooms/[id]/page.tsx",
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

test("additional PMS screens have distinct DE/TR/EN labels", () => {
  assert.equal(rateManagementStrings.de.plans.title, "Preispläne");
  assert.equal(rateManagementStrings.tr.plans.title, "Fiyat Planları");
  assert.equal(rateManagementStrings.en.plans.title, "Rate plans");
  assert.equal(rateManagementStrings.de.calendar.title, "Preiskalender");
  assert.equal(rateManagementStrings.tr.calendar.title, "Fiyat Takvimi");
  assert.equal(rateManagementStrings.de.children.title, "Kinderpreise");
  assert.equal(rateManagementStrings.tr.children.title, "Çocuk Fiyatları");
  assert.equal(roomDetailStrings.de.eyebrow, "Zimmerdetails");
  assert.equal(roomDetailStrings.tr.eyebrow, "Oda detayları");
  assert.equal(registrationStrings.de.title, "Meldekarten");
  assert.equal(registrationStrings.tr.title, "Konaklama kayıt kartları");
});
