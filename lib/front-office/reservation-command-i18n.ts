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
    "add-charge": { label: "Post charge" },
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
  de: {
    noActions: "Keine passende Aktion.",
    deletePrompt: "Zum endgültigen Löschen bitte diesen Text genau so eingeben:",
    csvFile: "reservierungen.csv",
    csvColumns: ["ID", "Gast", "Zimmer", "Anreise", "Abreise", "Nächte", "Status", "Kanal", "Saldo (Cent)"],
  },
  en: {
    noActions: "No available action.",
    deletePrompt: "To delete permanently, type this text exactly:",
    csvFile: "reservations.csv",
    csvColumns: ["ID", "Guest", "Room", "Arrival", "Departure", "Nights", "Status", "Channel", "Balance (cents)"],
  },
  tr: {
    noActions: "Uygun işlem yok.",
    deletePrompt: "Bu rezervasyonu kalıcı olarak silmek için onay metnini birebir yazın:",
    csvFile: "rezervasyonlar.csv",
    csvColumns: ["ID", "Misafir", "Oda", "Giriş", "Çıkış", "Gece", "Durum", "Kanal", "Bakiye (cent)"],
  },
} satisfies Record<AppLanguage, { noActions: string; deletePrompt: string; csvFile: string; csvColumns: string[] }>;

export function reservationCommandText(language: AppLanguage, id: string, fallback: CommandText): CommandText {
  return commands[language][id] ?? fallback;
}

export function reservationCommandGroupLabel(language: AppLanguage, group: ReservationCommandGroup) {
  return groups[language][group];
}

const reasons: Record<AppLanguage, Record<string, string>> = {
  de: {
    "Check-in yalnızca onaylı rezervasyonlar için yapılabilir.": "Check-in ist nur für bestätigte Reservierungen möglich.",
    "Check-in için önce oda atayın.": "Vor dem Check-in zuerst ein Zimmer zuweisen.",
    "Check-in en erken giriş gününde yapılabilir. Erken gelişte önce giriş tarihini değiştirin.": "Check-in ist frühestens am Anreisetag möglich. Bei früherer Ankunft zuerst das Anreisedatum ändern.",
    "No-show en erken giriş gününde işaretlenebilir.": "No-Show ist frühestens am Anreisetag möglich.",
    "Check-out yalnızca konaklayan rezervasyon için yapılabilir.": "Check-out ist nur für eingecheckte Reservierungen möglich.",
    "Folyo kilitli — önce kilidi açın.": "Das Folio ist gesperrt. Bitte zuerst entsperren.",
    "Bu rezervasyon kalıcı olarak silinemez. İptal işlemini kullanın.": "Diese Reservierung kann nicht endgültig gelöscht werden. Bitte stornieren.",
  },
  en: {
    "Check-in yalnızca onaylı rezervasyonlar için yapılabilir.": "Check-in is only available for confirmed reservations.",
    "Check-in için önce oda atayın.": "Assign a room before check-in.",
    "Check-in en erken giriş gününde yapılabilir. Erken gelişte önce giriş tarihini değiştirin.": "Check-in is possible from the arrival date. For an early arrival, change the arrival date first.",
    "No-show en erken giriş gününde işaretlenebilir.": "A no-show can be marked from the arrival date.",
    "Check-out yalnızca konaklayan rezervasyon için yapılabilir.": "Check-out is only available for in-house reservations.",
    "Folyo kilitli — önce kilidi açın.": "The folio is locked. Unlock it first.",
    "Bu rezervasyon kalıcı olarak silinemez. İptal işlemini kullanın.": "This reservation cannot be permanently deleted. Use cancellation instead.",
  },
  tr: {},
};

const confirmations: Record<AppLanguage, Record<string, { title: string; message: string }>> = {
  de: {
    "unlock-folio": {
      title: "Folio entsperren",
      message: "Das Finanzfolio wird entsperrt und kann danach wieder bearbeitet werden. Fortfahren?",
    },
  },
  en: {
    "unlock-folio": {
      title: "Unlock folio",
      message: "The financial folio will be unlocked and editable again. Continue?",
    },
  },
  tr: {
    "unlock-folio": {
      title: "Folyo kilidini aç",
      message: "Finansal folyonun kilidi açılacak ve tekrar düzenlenebilir olacak. Devam edilsin mi?",
    },
  },
};

export function reservationCommandReason(
  language: AppLanguage,
  reason: string | null,
) {
  if (!reason) return null;
  return reasons[language][reason] ?? reason;
}

export function reservationCommandConfirmation(
  language: AppLanguage,
  id: string,
  fallback?: { title: string; message: string },
) {
  return confirmations[language][id] ?? fallback;
}

export function reservationCommandMisc(language: AppLanguage) {
  return misc[language];
}
