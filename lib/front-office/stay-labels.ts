import type { AppLanguage } from "@/lib/i18n";

// Words for the values stored on room stays, occupants and guest cards. The
// database keeps codes (IN_HOUSE, PRIMARY, …); a guest-facing desk never shows them.
const de = {
  stay: { reserved: "Reserviert", in_house: "Im Haus", departed: "Abgereist", cancelled: "Storniert", no_show: "Nicht erschienen" } as Record<string, string>,
  occupant: { EXPECTED: "Erwartet", IN_HOUSE: "Im Haus", DEPARTED: "Abgereist", REMOVED: "Entfernt", NO_SHOW: "Nicht erschienen" } as Record<string, string>,
  role: { PRIMARY: "Hauptgast", ACCOMPANYING: "Begleitung", CHILD: "Kind", INFANT: "Kleinkind", TEEN: "Jugendlich", SHARER: "Mitbewohner", PAYER: "Zahler" } as Record<string, string>,
  card: { DRAFT: "Offen", COMPLETED: "Ausgefüllt", VERIFIED: "Geprüft", CANCELLED: "Storniert" } as Record<string, string>,
  room: "Zimmer", guestCard: "Gästekarte", guestCards: "Gästekarten", age: "Alter", folio: "Folio", mainFolio: "Hauptfolio",
};
type StayLabels = typeof de;
const en: StayLabels = {
  stay: { reserved: "Reserved", in_house: "In house", departed: "Departed", cancelled: "Cancelled", no_show: "No-show" },
  occupant: { EXPECTED: "Expected", IN_HOUSE: "In house", DEPARTED: "Departed", REMOVED: "Removed", NO_SHOW: "No-show" },
  role: { PRIMARY: "Main guest", ACCOMPANYING: "Accompanying", CHILD: "Child", INFANT: "Infant", TEEN: "Teenager", SHARER: "Sharer", PAYER: "Payer" },
  card: { DRAFT: "Open", COMPLETED: "Completed", VERIFIED: "Verified", CANCELLED: "Cancelled" },
  room: "Room", guestCard: "Guest card", guestCards: "Guest cards", age: "Age", folio: "Folio", mainFolio: "Main folio",
};
const tr: StayLabels = {
  stay: { reserved: "Rezerve", in_house: "Otelde", departed: "Ayrıldı", cancelled: "İptal", no_show: "Gelmedi" },
  occupant: { EXPECTED: "Bekleniyor", IN_HOUSE: "Otelde", DEPARTED: "Ayrıldı", REMOVED: "Çıkarıldı", NO_SHOW: "Gelmedi" },
  role: { PRIMARY: "Ana misafir", ACCOMPANYING: "Refakatçi", CHILD: "Çocuk", INFANT: "Bebek", TEEN: "Genç", SHARER: "Paylaşan", PAYER: "Ödeyen" },
  card: { DRAFT: "Açık", COMPLETED: "Dolduruldu", VERIFIED: "Kontrol edildi", CANCELLED: "İptal" },
  room: "Oda", guestCard: "Misafir kartı", guestCards: "Misafir kartları", age: "Yaş", folio: "Folyo", mainFolio: "Ana folyo",
};

export const stayLabels: Record<AppLanguage, StayLabels> = { de, en, tr };
