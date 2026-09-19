import type { AppLanguage } from "@/lib/i18n";

const de = {
  eyebrow: "Zimmerdetails", room: "Zimmer", floor: "Etage", vacant: "Frei",
  back: "Zur Zimmerübersicht", currentStay: "Aktueller Zimmeraufenthalt",
  status: "Status", occupied: "Belegt", reservation: "Reservierung", stayDates: "Aufenthaltsdaten",
  to: "bis", guestCards: "Gästekarten", completed: "abgeschlossen", primaryOk: "Hauptgast OK",
  occupants: "Zimmergäste", noOccupants: "Diesem Zimmeraufenthalt sind noch keine Gäste zugewiesen.",
  noStay: "Heute kein aktiver Zimmeraufenthalt. Zuerst Reservierung erstellen oder zuweisen.",
  occupant: "Zimmergast", role: "Rolle", age: "Alter", guestCard: "Gästekarte",
  police: "Meldewesen", folio: "Folio", mainFolio: "Hauptfolio", window: "Fenster",
  missing: "Fehlend", openProfile: "Gästeprofil öffnen", openGuestCard: "Gästekarte öffnen",
  createGuestCard: "Gästekarte erstellen", setPrimary: "Als Hauptgast festlegen",
  markArrived: "Als angereist markieren", markDeparted: "Als abgereist markieren",
  completeCard: "Gästekarte vervollständigen", verifyCard: "Gästekarte prüfen",
  assignFolio: "Folio zuweisen", remove: "Entfernen", addGuest: "Gast zum Zimmer hinzufügen",
  searchExisting: "Vorhandenen Gast suchen", selectGuest: "Gast auswählen",
  addExisting: "Gast hinzufügen", createNew: "Neuen Gast anlegen",
  firstName: "Vorname", lastName: "Nachname", phone: "Telefon",
  email: "E-Mail", nationality: "Nationalität", createAndAdd: "Anlegen und hinzufügen",
  ageAtCheckin: "Alter bei Anreise", createGuestCardCheckbox: "Gästekarte erstellen",
  roles: {
    PRIMARY: "Hauptgast", ACCOMPANYING: "Begleitperson", CHILD: "Kind", INFANT: "Baby",
    TEEN: "Jugendliche/r", SHARER: "Mitbewohner/in", PAYER: "Zahler/in",
  } as Record<string, string>,
  occupantStatuses: {
    IN_HOUSE: "Im Haus", ARRIVED: "Angereist", DEPARTED: "Abgereist", EXPECTED: "Erwartet",
    RESERVED: "Reserviert",
  } as Record<string, string>,
  cardStatuses: {
    DRAFT: "Entwurf", INCOMPLETE: "Unvollständig", COMPLETE: "Vollständig",
    COMPLETED: "Vollständig", VERIFIED: "Geprüft", NOT_READY: "Nicht bereit",
    READY: "Bereit", SUBMITTED: "Übermittelt",
  } as Record<string, string>,
};
type RoomDetailStrings = typeof de;
const en: RoomDetailStrings = {
  ...de,
  eyebrow: "Room detail", room: "Room", floor: "Floor", vacant: "Vacant",
  back: "Back to room rack", currentStay: "Current room stay",
  status: "Status", occupied: "Occupied", reservation: "Reservation", stayDates: "Stay dates",
  to: "to", guestCards: "Guest cards", completed: "completed", primaryOk: "primary OK",
  occupants: "Occupants", noOccupants: "No occupants assigned to this room stay.",
  noStay: "No active room stay for today. Create or assign a reservation first.",
  occupant: "Occupant", role: "Role", age: "Age", guestCard: "Guest card",
  police: "Police registration", folio: "Folio", mainFolio: "Main folio", window: "Window",
  missing: "Missing", openProfile: "Open profile", openGuestCard: "Open guest card",
  createGuestCard: "Create guest card", setPrimary: "Set primary",
  markArrived: "Mark arrived", markDeparted: "Mark departed",
  completeCard: "Complete card", verifyCard: "Verify card",
  assignFolio: "Assign folio", remove: "Remove", addGuest: "Add guest to room",
  searchExisting: "Search existing guest", selectGuest: "Select guest",
  addExisting: "Add existing guest", createNew: "Create new guest",
  firstName: "First name", lastName: "Last name", phone: "Phone",
  email: "Email", nationality: "Nationality", createAndAdd: "Create and add",
  ageAtCheckin: "Age at check-in", createGuestCardCheckbox: "Create guest card",
  roles: {
    PRIMARY: "Primary", ACCOMPANYING: "Accompanying", CHILD: "Child", INFANT: "Infant",
    TEEN: "Teen", SHARER: "Sharer", PAYER: "Payer",
  },
  occupantStatuses: {
    IN_HOUSE: "In house", ARRIVED: "Arrived", DEPARTED: "Departed", EXPECTED: "Expected",
    RESERVED: "Reserved",
  },
  cardStatuses: {
    DRAFT: "Draft", INCOMPLETE: "Incomplete", COMPLETE: "Complete",
    COMPLETED: "Completed", VERIFIED: "Verified", NOT_READY: "Not ready",
    READY: "Ready", SUBMITTED: "Submitted",
  },
};
const tr: RoomDetailStrings = {
  ...de,
  eyebrow: "Oda detayları", room: "Oda", floor: "Kat", vacant: "Boş",
  back: "Oda planına dön", currentStay: "Mevcut oda konaklaması",
  status: "Durum", occupied: "Dolu", reservation: "Rezervasyon", stayDates: "Konaklama tarihleri",
  to: "ile", guestCards: "Misafir kartları", completed: "tamamlandı", primaryOk: "ana misafir tamam",
  occupants: "Oda misafirleri", noOccupants: "Bu konaklamaya henüz misafir atanmamış.",
  noStay: "Bugün aktif oda konaklaması yok. Önce bir rezervasyon oluşturun veya atayın.",
  occupant: "Misafir", role: "Rol", age: "Yaş", guestCard: "Misafir kartı",
  police: "Kimlik bildirimi", folio: "Folyo", mainFolio: "Ana folyo", window: "Pencere",
  missing: "Eksik", openProfile: "Misafir profilini aç", openGuestCard: "Misafir kartını aç",
  createGuestCard: "Misafir kartı oluştur", setPrimary: "Ana misafir yap",
  markArrived: "Giriş yaptı işaretle", markDeparted: "Çıkış yaptı işaretle",
  completeCard: "Misafir kartını tamamla", verifyCard: "Misafir kartını doğrula",
  assignFolio: "Folyo ata", remove: "Kaldır", addGuest: "Odaya misafir ekle",
  searchExisting: "Kayıtlı misafir ara", selectGuest: "Misafir seç",
  addExisting: "Kayıtlı misafiri ekle", createNew: "Yeni misafir oluştur",
  firstName: "Ad", lastName: "Soyad", phone: "Telefon",
  email: "E-posta", nationality: "Uyruk", createAndAdd: "Oluştur ve ekle",
  ageAtCheckin: "Girişteki yaş", createGuestCardCheckbox: "Misafir kartı oluştur",
  roles: {
    PRIMARY: "Ana misafir", ACCOMPANYING: "Beraberindeki misafir", CHILD: "Çocuk", INFANT: "Bebek",
    TEEN: "Genç", SHARER: "Oda paylaşan", PAYER: "Ödeyen",
  },
  occupantStatuses: {
    IN_HOUSE: "Konaklayan", ARRIVED: "Giriş yaptı", DEPARTED: "Çıkış yaptı", EXPECTED: "Beklenen",
    RESERVED: "Rezerve",
  },
  cardStatuses: {
    DRAFT: "Taslak", INCOMPLETE: "Eksik", COMPLETE: "Tamamlandı",
    COMPLETED: "Tamamlandı", VERIFIED: "Doğrulandı", NOT_READY: "Hazır değil",
    READY: "Hazır", SUBMITTED: "Gönderildi",
  },
};

export const roomDetailStrings: Record<AppLanguage, RoomDetailStrings> = { de, en, tr };
export type { RoomDetailStrings };
