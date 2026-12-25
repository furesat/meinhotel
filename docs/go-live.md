# Vor dem ersten Verkauf

Stand 25.12.2026. Diese Punkte kann nur der Betreiber erledigen; im Code sind sie vorbereitet.

## Muss

1. **Erledigt am 25.12.2026**: Version ist auf `app.fures.tech` live, die vier Migrationen
   (`20261224120000` bis `20261224150000`) sind auf der Live-Datenbank angewendet.
2. **Netlify-Variablen**: `RESEND_API_KEY` und `MAIL_FROM` (Passwort-, Einladungs- und Buchungsmails),
   `SUPABASE_SERVICE_ROLE_KEY` (Preise beim Speichern, Hotel-Websites, Online-Buchung),
   `NEXT_PUBLIC_SITE_URL=https://app.fures.tech`.
3. **Supabase → Authentication**: `https://app.fures.tech/auth/confirm` als erlaubte Weiterleitung eintragen,
   Schutz vor bekannten Passwörtern einschalten, Mindestlänge auf 10 Zeichen stellen (wie in der App).
   Region der Datenbank und tägliche Sicherungen prüfen.
4. **Impressum**: ladungsfähige Anschrift und Unternehmensdaten des Betreibers ergänzen (§ 5 ECG).
5. **Verträge**: `docs/legal/agb-entwurf.md`, `docs/legal/avv-entwurf.md` und die Datenschutzseite anwaltlich prüfen lassen.
   Es sind Entwürfe.
6. **Registrierkasse (RKSV)**: Ohne zertifizierten Signaturanbieter ist das System keine gültige Registrierkasse; ein
   kassenpflichtiges Hotel darf Bar- und Kartenzahlungen dann nicht nur hier erfassen. Benötigt wird ein Anbieterkonto; danach fehlt nur der Adapter,
   siehe `lib/fiscalization/README.md`. Bis dahin: Verkauf ohne Kassenfunktion, das Hotel behält seine eigene Kasse.

7. **Bestehende Online-Buchungen**: Buchungen über die Website von vor dieser Version haben im PMS keinen Preis. Einmal je
   Reservierung im Reiter „Preise“ speichern, sonst schließt der Tagesabschluss bei diesen Gästen nicht.

8. **Eigene Adresse je Hotel** (`<hotel>.fures.tech`): Der DNS-Eintrag `*.fures.tech` fehlt noch. Bei der Domainverwaltung
   anlegen und die Adresse in Netlify hinzufügen. Bis dahin gilt `app.fures.tech/hotel/<hotel>`.

## Entscheiden

- Registrierung: derzeit kann jeder ein Hotel anlegen. Offen lassen oder nur auf Einladung?
- Preis und Abrechnung des Produkts: nicht im System vorhanden.
- Steuersätze der Standardartikel mit der Steuerberatung bestätigen (Speisen 10 %, Getränke 20 %, Nächtigung 10 %).

## Nach dem Einspielen einmal selbst prüfen

Registrieren → Hotel anlegen → Zimmer und Startpreise → Reservierung → Check-in → Zahlung → Rechnung → Tagesabschluss →
Buchung über die Hotel-Website. Danach Passwort-vergessen-Mail anfordern und öffnen.
