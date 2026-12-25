# ENTWURF: Vertrag zur Auftragsverarbeitung (Art. 28 DSGVO)

> Ungeprüfter Entwurf. Vor Verwendung rechtlich prüfen lassen. Angaben in [Klammern] ergänzen.

**Verantwortlicher:** [Hotel, Anschrift]
**Auftragsverarbeiter:** Furkan Yonat (Fures Tech), [vollständige Anschrift]

## 1. Gegenstand und Dauer
Betrieb von MeinHotel PMS samt Hotel-Website für den Verantwortlichen, solange der Hauptvertrag läuft.

## 2. Art der Daten und betroffene Personen
- Gäste und Begleitpersonen: Name, Kontaktdaten, Anschrift, Geburtsdatum, Staatsangehörigkeit, Reisedokument, Aufenthalte, Rechnungen, Zahlungen, Wünsche. In Notizen können auch Angaben zu Allergien stehen (Art. 9 DSGVO).
- Beschäftigte des Hotels: E-Mail-Adresse, Rolle, protokollierte Vorgänge.

## 3. Weisung und Vertraulichkeit
Der Auftragsverarbeiter verarbeitet die Daten nur auf dokumentierte Weisung und verpflichtet alle Beteiligten zur Vertraulichkeit.

## 4. Technische und organisatorische Maßnahmen (Stand der Anwendung)
- Verschlüsselte Übertragung (HTTPS)
- Trennung der Hotels in der Datenbank durch Zugriffsregeln je Datensatz (Row Level Security)
- Rollen und Rechte je Benutzer; Änderungen an Rollen werden protokolliert
- Begrenzung von Anmeldeversuchen, Mindestlänge für Passwörter
- [Sicherung und Wiederherstellung: Tarif und Intervall bei Supabase eintragen, to verify]
- [Zwei-Faktor-Anmeldung für Administratoren von Hosting und Datenbank, to verify]

## 5. Unterauftragsverarbeiter
| Anbieter | Zweck | Ort der Verarbeitung |
|---|---|---|
| Supabase | Datenbank, Anmeldung, Dateien | [Region, to verify] |
| Netlify | Betrieb der Anwendung | [Region, to verify] |
| Resend | Versand von E-Mails | [Region, to verify] |

Änderungen teilt der Auftragsverarbeiter [30] Tage vorher mit; der Verantwortliche kann widersprechen.

## 6. Unterstützung
Das System bietet je Gast den Download aller Daten (Auskunft) und die Löschung mit Beachtung der Aufbewahrungsfristen. Datenschutzverletzungen meldet der Auftragsverarbeiter unverzüglich, spätestens binnen [24] Stunden.

## 7. Ende
Nach Vertragsende werden die Daten nach Wahl des Verantwortlichen zurückgegeben oder gelöscht, soweit keine gesetzliche Aufbewahrungspflicht besteht.

## 8. Nachweise
Der Auftragsverarbeiter stellt die nötigen Informationen zur Verfügung und ermöglicht Überprüfungen nach Absprache.
