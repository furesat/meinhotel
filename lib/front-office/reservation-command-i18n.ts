import type { AppLanguage } from "@/lib/i18n";
import type { ReservationCommandGroup } from "@/lib/front-office/reservation-commands";

type CommandText = { label: string; shortLabel?: string };

const commands: Record<AppLanguage, Record<string, CommandText>> = {
  de: {
    open: { label: "Details öffnen", shortLabel: "Öffnen" },
    edit: { label: "Bearbeiten" },
    "check-in": { label: "Check-in" },
    "check-out": { label: "Check-out" },
    confirm: { label: "Bestätigen" },
    "move-dates": { label: "Daten verschieben" },
    cancel: { label: "Stornieren" },
    "no-show": { label: "Als No-show markieren" },
    "assign-room": { label: "Zimmer automatisch zuweisen" },
    "clear-room": { label: "Zimmerzuweisung entfernen" },
    "change-room": { label: "Zimmer wechseln" },
    "open-guest": { label: "Gastprofil" },
    "copy-guest-name": { label: "Gastnamen kopieren" },
    "copy-phone": { label: "Telefonnummer kopieren" },
    "copy-email": { label: "E-Mail kopieren" },
    "copy-ref": { label: "Reservierungsnummer kopieren" },
    "open-folio": { label: "Folio öffnen", shortLabel: "Folio" },
    "add-charge": { label: "Buchung hinzufügen" },
    "add-payment": { label: "Zahlung erfassen" },
    "open-invoices": { label: "Rechnungen öffnen" },
    "create-invoice": { label: "Rechnung erstellen" },
    "lock-folio": { label: "Folio sperren" },
    "unlock-folio": { label: "Folio entsperren" },
    "registration-form": { label: "Meldeschein" },
    "download-folio": { label: "Folio herunterladen" },
    "open-in-reception": { label: "Im Zimmerplan öffnen" },
    "open-in-reservations": { label: "In Reservierungszentrale öffnen" },
    "mark-rooms-clean": { label: "Zimmer als sauber markieren" },
    "export-csv": { label: "CSV exportieren" },
    "delete-erroneous": { label: "Fehlerhafte Reservierung endgültig löschen", shortLabel: "Endgültig löschen" },
  },
  en: {
    open: { label: "Open details", shortLabel: "Open" },
    edit: { label: "Edit" },
    "check-in": { label: "Check-in" },
    "check-out": { label: "Check-out" },
    confirm: { label: "Confirm" },
    "move-dates": { label: "Move dates" },
    cancel: { label: "Cancel" },
    "no-show": { label: "Mark as no-show" },
    "assign-room": { label: "Assign room automatically" },
    "clear-room": { label: "Remove room assignment" },
    "change-room": { label: "Change room" },
    "open-guest": { label: "Guest profile" },
    "copy-guest-name": { label: "Copy guest name" },
    "copy-phone": { label: "Copy phone" },
    "copy-email": { label: "Copy email" },
    "copy-ref": { label: "Copy reservation number" },
    "open-folio": { label: "Open folio", shortLabel: "Folio" },
    "add-charge": { label: "Add charge" },
    "add-payment": { label: "Take payment" },
    "open-invoices": { label: "Open invoices" },
    "create-invoice": { label: "Create invoice" },
    "lock-folio": { label: "Lock folio" },
    "unlock-folio": { label: "Unlock folio" },
    "registration-form": { label: "Registration form" },
    "download-folio": { label: "Download folio" },
    "open-in-reception": { label: "Open in room plan" },
    "open-in-reservations": { label: "Open in Reservation Center" },
    "mark-rooms-clean": { label: "Mark rooms clean" },
    "export-csv": { label: "Export CSV" },
    "delete-erroneous": { label: "Permanently delete erroneous reservation", shortLabel: "Delete permanently" },
  },
  tr: {
    open: { label: "Ayrıntıları aç", shortLabel: "Aç" },
    edit: { label: "Düzenle" },
    "check-in": { label: "Check-in" },
    "check-out": { label: "Check-out" },
    confirm: { label: "Onayla" },
    "move-dates": { label: "Tarihleri taşı" },
    cancel: { label: "İptal et" },
    "no-show": { label: "No-show işaretle" },
    "assign-room": { label: "Oda ata (otomatik)" },
    "clear-room": { label: "Oda atamasını kaldır" },
    "change-room": { label: "Oda değiştir" },
    "open-guest": { label: "Misafir kartı" },
    "copy-guest-name": { label: "Misafir adını kopyala" },
    "copy-phone": { label: "Telefonu kopyala" },
    "copy-email": { label: "E-postayı kopyala" },
    "copy-ref": { label: "Rezervasyon no. kopyala" },
    "open-folio": { label: "Folyoyu aç", shortLabel: "Folyo" },
    "add-charge": { label: "Harcama gir" },
    "add-payment": { label: "Ödeme al" },
    "open-invoices": { label: "Faturaları aç" },
    "create-invoice": { label: "Fatura oluştur" },
    "lock-folio": { label: "Folyoyu kilitle" },
    "unlock-folio": { label: "Folyo kilidini aç" },
    "registration-form": { label: "Kayıt formu" },
    "download-folio": { label: "Folyoyu indir" },
    "open-in-reception": { label: "Oda planında aç" },
    "open-in-reservations": { label: "Rezervasyon Merkezinde aç" },
    "mark-rooms-clean": { label: "Odaları temiz işaretle" },
    "export-csv": { label: "CSV dışa aktar" },
    "delete-erroneous": { label: "Hatalı oluşturulan rezervasyonu kalıcı sil", shortLabel: "Kalıcı sil" },
  },
};

const groups: Record<AppLanguage, Record<ReservationCommandGroup, string>> = {
  de: {
    primary: "Reservierung",
    stay: "Aufenthalt",
    room: "Zimmer",
    financial: "Finanzen",
    guest: "Gast",
    documents: "Dokumente",
    administration: "Verwaltung",
  },
  en: {
    primary: "Reservation",
    stay: "Stay",
    room: "Room",
    financial: "Financial",
    guest: "Guest",
    documents: "Documents",
    administration: "Administration",
  },
  tr: {
    primary: "Rezervasyon",
    stay: "Konaklama",
    room: "Oda",
    financial: "Finans",
    guest: "Misafir",
    documents: "Belgeler",
    administration: "Yönetim",
  },
};

const misc = {
  de: { noActions: "Keine passende Aktion." },
  en: { noActions: "No available action." },
  tr: { noActions: "Uygun işlem yok." },
} satisfies Record<AppLanguage, { noActions: string }>;

export function reservationCommandText(language: AppLanguage, id: string, fallback: CommandText): CommandText {
  return commands[language][id] ?? fallback;
}

export function reservationCommandGroupLabel(language: AppLanguage, group: ReservationCommandGroup) {
  return groups[language][group];
}

export function reservationCommandMisc(language: AppLanguage) {
  return misc[language];
}
