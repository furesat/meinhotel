import type { AppLanguage } from "@/lib/i18n";

const de = {
  eyebrow: "Gästekarten", title: "Meldekarten", reservation: "Reservierung", room: "Zimmer",
  createAll: "Meldekarten für alle Gäste erstellen", back: "Zur Reservierung",
  completedCards: "Ausgefüllte Gästekarten", primaryCard: "Hauptgastkarte",
  completed: "Abgeschlossen", missing: "Fehlt", openCards: "Offene Gästekarten",
  stayGuests: "Zimmergäste", missingCount: "Fehlend",
  noCards: "Noch keine Gästekarten. Erstellen Sie die Karten aus der Zimmerbelegung.",
  policeStatus: "Meldestatus", privacyConsent: "Datenschutzeinwilligung",
  marketingConsent: "Marketingeinwilligung", signature: "Unterschrift",
  missingFields: "Fehlende Pflichtfelder", fromProfile: "Leere Felder sind aus dem Gästeprofil ausgefüllt. Bitte prüfen und speichern.", saveCard: "Karte speichern",
  completeCard: "Gästekarte abschließen", verifyCard: "Gästekarte prüfen",
  fields: {
    legal_first_name: "Vorname (amtlich)", legal_last_name: "Nachname (amtlich)",
    birth_date: "Geburtsdatum", nationality: "Staatsangehörigkeit",
    document_type: "Dokumenttyp", document_number: "Dokumentnummer",
    birth_date_or_age_at_checkin: "Geburtsdatum oder Alter", document_issue_date: "Ausstellungsdatum", document_issued_by: "Ausstellende Behörde / Staat",
    address_line: "Adresse", city: "Ort", zip: "PLZ", country: "Land",
    arrival_date: "Anreise", departure_date: "Abreise",
  } as Record<string, string>,
  cardStatuses: {
    DRAFT: "Entwurf", INCOMPLETE: "Unvollständig", COMPLETED: "Abgeschlossen",
    COMPLETE: "Abgeschlossen", VERIFIED: "Geprüft",
  } as Record<string, string>,
  roles: { PRIMARY: "Hauptgast", ACCOMPANYING: "Begleitperson", CHILD: "Kind", INFANT: "Baby", TEEN: "Jugendliche/r", SHARER: "Mitbewohner/in", PAYER: "Zahler/in" } as Record<string, string>,
  policeStatuses: {
    NOT_READY: "Noch nicht bereit", READY: "Bereit", SENT: "Übermittelt",
    ACCEPTED: "Akzeptiert", REJECTED: "Abgelehnt",
  } as Record<string, string>,
};
type RegistrationStrings = typeof de;
const en: RegistrationStrings = {
  eyebrow: "Guest cards", title: "Registration cards", reservation: "Reservation", room: "Room",
  createAll: "Create cards for all guests", back: "Back to reservation",
  completedCards: "Guest cards completed", primaryCard: "Primary guest card",
  completed: "Completed", missing: "Missing", openCards: "Open cards",
  stayGuests: "Stay guests", missingCount: "Missing",
  noCards: "No guest cards yet. Create them from the room occupants list.",
  policeStatus: "Police status", privacyConsent: "Privacy consent",
  marketingConsent: "Marketing consent", signature: "Signature",
  missingFields: "Missing required fields", fromProfile: "Empty fields are filled in from the guest profile. Please check and save.", saveCard: "Save card",
  completeCard: "Complete guest card", verifyCard: "Verify guest card",
  fields: {
    legal_first_name: "Legal first name", legal_last_name: "Legal last name",
    birth_date: "Birth date", nationality: "Nationality",
    document_type: "Document type", document_number: "Document number",
    birth_date_or_age_at_checkin: "Date of birth or age", document_issue_date: "Issue date", document_issued_by: "Issuing authority / state",
    address_line: "Address", city: "City", zip: "ZIP", country: "Country",
    arrival_date: "Arrival", departure_date: "Departure",
  },
  cardStatuses: {
    DRAFT: "Draft", INCOMPLETE: "Incomplete", COMPLETED: "Completed",
    COMPLETE: "Complete", VERIFIED: "Verified",
  },
  roles: { PRIMARY: "Primary", ACCOMPANYING: "Accompanying", CHILD: "Child", INFANT: "Infant", TEEN: "Teen", SHARER: "Sharer", PAYER: "Payer" },
  policeStatuses: {
    NOT_READY: "Not ready", READY: "Ready", SENT: "Sent",
    ACCEPTED: "Accepted", REJECTED: "Rejected",
  },
};
const tr: RegistrationStrings = {
  eyebrow: "Misafir kartları", title: "Konaklama kayıt kartları", reservation: "Rezervasyon", room: "Oda",
  createAll: "Tüm misafirlere kayıt kartı oluştur", back: "Rezervasyona dön",
  completedCards: "Tamamlanan misafir kartları", primaryCard: "Ana misafir kartı",
  completed: "Tamamlandı", missing: "Eksik", openCards: "Açık kartlar",
  stayGuests: "Konaklayan misafirler", missingCount: "Eksik",
  noCards: "Henüz misafir kartı yok. Oda misafirleri listesinden kart oluşturun.",
  policeStatus: "Kimlik bildirim durumu", privacyConsent: "Gizlilik onayı",
  marketingConsent: "Pazarlama onayı", signature: "İmza",
  missingFields: "Eksik zorunlu alanlar", fromProfile: "Boş alanlar misafir profilinden dolduruldu. Lütfen kontrol edip kaydedin.", saveCard: "Kartı kaydet",
  completeCard: "Misafir kartını tamamla", verifyCard: "Misafir kartını doğrula",
  fields: {
    legal_first_name: "Resmî ad", legal_last_name: "Resmî soyad",
    birth_date: "Doğum tarihi", nationality: "Uyruk",
    document_type: "Belge türü", document_number: "Belge numarası",
    birth_date_or_age_at_checkin: "Doğum tarihi veya yaş", document_issue_date: "Veriliş tarihi", document_issued_by: "Veren makam / ülke",
    address_line: "Adres", city: "Şehir", zip: "Posta kodu", country: "Ülke",
    arrival_date: "Giriş", departure_date: "Çıkış",
  },
  cardStatuses: {
    DRAFT: "Taslak", INCOMPLETE: "Eksik", COMPLETED: "Tamamlandı",
    COMPLETE: "Tamamlandı", VERIFIED: "Doğrulandı",
  },
  roles: { PRIMARY: "Ana misafir", ACCOMPANYING: "Beraberindeki misafir", CHILD: "Çocuk", INFANT: "Bebek", TEEN: "Genç", SHARER: "Oda paylaşan", PAYER: "Ödeyen" },
  policeStatuses: {
    NOT_READY: "Hazır değil", READY: "Hazır", SENT: "Gönderildi",
    ACCEPTED: "Kabul edildi", REJECTED: "Reddedildi",
  },
};
export const registrationStrings: Record<AppLanguage, RegistrationStrings> = { de, en, tr };
export type { RegistrationStrings };
