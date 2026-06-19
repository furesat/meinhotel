# Hotel PMS MVP — Architektur- & Startplan

> Pragmatischer Bauplan für ein kleines, sauberes, erweiterbares PMS.
> Stack: Next.js (App Router) · TypeScript · Tailwind · Supabase (Postgres + Auth) · Vercel
> Zielgruppe: kleine Hotels, Pensionen, Aparthotels, Familienhotels (5–100 Zimmer)
> **Umfang (aktualisiert):** inkl. Rechnungen, Zahlungen und Meldewesen. Annahme der rechtlichen Details: **Österreich** (wegen Begriff „Meldezettel"); für Deutschland o. a. Länder leicht anpassbar. **Dies ist keine Steuer- oder Rechtsberatung.**

---

## 0. Grundprinzipien (gelten für das gesamte Projekt)

Fünf Regeln, die du nie aufweichen solltest:

1. **Multi-Tenant ab Tag 1.** Jede fachliche Tabelle hat eine `hotel_id`. Mandantentrennung lässt sich später *nicht* sauber nachrüsten.
2. **Die Datenbank ist die Wahrheit, nicht die App.** Doppelbuchungs-Schutz und Mandantentrennung werden in Postgres erzwungen (Exclusion Constraint + RLS), nicht nur im UI-Code. App-Checks sind nur für schöne Fehlermeldungen da.
3. **Datum statt Zeitstempel für Aufenthalte.** `check_in` und `check_out` sind `date`, nicht `timestamp`. Das verhindert 90 % aller Off-by-one- und Zeitzonen-Bugs. Check-in inklusive, Check-out exklusiv — also das Halb-offene Intervall `[check_in, check_out)`.
4. **Vorbereiten ≠ überbauen.** Spätere Features (Mehrzimmer, Split-Stays, Channel Manager, Online-Check-in-Portal) werden durch *gute Benennung und saubere Trennung* vorbereitet — nicht durch leere Tabellen oder ungenutzte Spalten.
5. **Die regulierte Schicht ist Pflicht, aber kein Selbstbau.** Rechnungen, Zahlungen und Meldewesen unterliegen Steuer-, Kassen- und Melderecht. Diese Bereiche werden sauber modelliert, aber die heiklen Teile — Kassensicherheit/Fiskalisierung und elektronische Meldeübermittlung — werden über einen **zertifizierten Dienst** gelöst statt selbst gebaut. **Keine Steuer-/Rechtsberatung: konkrete Pflichten mit Steuerberater und der zuständigen Behörde / dem Tourismusverband abklären.**

---

## 1. MVP-Grenze

### ✅ Gehört in v1

| Bereich | Umfang in v1 |
|---|---|
| Auth | E-Mail/Passwort Login, Logout, Session, geschützte Routen |
| Hotel Setup | Hotel anlegen (Name, Land, **Zeitzone**, Währung) + **Rechnungs-/Steuerstammdaten** (Firmenname, Adresse, UID/Steuernr., IBAN), Nutzer ↔ Hotel verknüpfen |
| Zimmerkategorien | CRUD, max. Belegung, optionaler Basispreis (nur Feld, keine Logik) |
| Zimmer | CRUD, Zimmernummer, Etage, aktueller Housekeeping-Status |
| Gästekartei | CRUD, Suche nach Name/E-Mail |
| Reservierungen | 1 Reservierung = 1 Zimmer, mehrere Gäste, Status-Workflow |
| Zimmerplan | Einfaches Raster Zimmer × Tage, Reservierungen als Balken |
| Check-in / Check-out | Statuswechsel inkl. Auswirkung auf Housekeeping |
| Housekeeping | Status setzen (clean, dirty, inspected, out_of_order) |
| Dashboard | Anreisen heute, Abreisen heute, belegt, frei, schmutzig, out-of-order |
| Rechnungen | Rechnung aus Aufenthalt erstellen, Positionen, MwSt, **fortlaufende Nummer**, PDF, Storno via Gutschrift |
| Zahlungen | Zahlungen erfassen (bar/Karte/Überweisung/online), Anzahlung, Rückerstattung, offener Betrag |
| Meldewesen | Meldedaten erfassen, Meldeschein/Gästeblatt erzeugen, Unterschrift, Aufbewahrung, Statistik-Export |

### ❌ Gehört NICHT in v1 (bewusst weglassen)

- Mehrzimmer-Reservierungen, Gruppen, Split-Stays
- Preis-/Ratenmanagement, Saisons, Restriktionen (Min-Stay etc.)
- Channel Manager / OTA-Sync (Booking, Airbnb …)
- Online-Check-in-**Portal** für Gäste, Gäste-E-Mails, automatische Benachrichtigungen
- Aktivitäten / Upselling / Zusatzleistungen
- Mehrsprachigkeit der Gästekommunikation
- Rollen- & Rechtesystem über „Owner / Mitarbeiter" hinaus
- Reporting/Statistik über das erweiterte Dashboard hinaus
- **Selbstgebaute** Kassensicherheit/Fiskalisierung (RKSV/TSE) — stattdessen zertifizierter Anbieter (siehe Teil 5)
- **Vollautomatische** behördliche Meldeübermittlung ohne bekanntes Zielportal — erst integrieren, wenn Land/Region/Format feststehen

**Faustregel:** Der operative Kern (wer schläft wo, ist das Zimmer sauber) wird zuerst gebaut; die regulierte Schicht (Rechnung/Zahlung/Meldewesen) baut darauf auf. Alles darüber hinaus (Channel Manager, Online-Portal, Mehrzimmer …) bleibt draußen.

---

## 2. Datenbankstruktur (Supabase / Postgres)

### Tabellenübersicht & Beziehungen

```
auth.users (von Supabase)
     │
     │ 1:n
     ▼
hotel_members ──n:1──► hotels ◄─────────────────┐
                          │                      │
                          │ 1:n                  │ (hotel_id auf ALLEN Tabellen)
        ┌─────────────────┼──────────────┬───────┤
        ▼                 ▼              ▼        │
 room_categories       guests      reservations  │
        │ 1:n                            │        │
        ▼                                │ n:1 ───┘ (room_id)
      rooms ◄────────────────────────────┘
                                         │
                                         │ 1:n (weitere Gäste)
                                         ▼
                                 reservation_guests ──n:1──► guests
```

**Kerngedanke der Mandantentrennung:** Jede fachliche Zeile gehört zu genau einem Hotel (`hotel_id`). Wer auf ein Hotel zugreifen darf, steht in `hotel_members`. RLS prüft bei *jeder* Abfrage, ob der eingeloggte Nutzer Mitglied dieses Hotels ist.

---

### Tabellen im Detail

#### `hotels` — die Mandanten-Wurzel
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | `default gen_random_uuid()` |
| name | text **NOT NULL** | |
| country | text | ISO-Code, z. B. `AT` |
| timezone | text **NOT NULL** | z. B. `Europe/Vienna` — entscheidend für „heute" |
| currency | text **NOT NULL** default `'EUR'` | |
| created_at / updated_at | timestamptz | |

#### `hotel_members` — Nutzer ↔ Hotel (Herzstück der Tenancy)
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | ON DELETE CASCADE |
| user_id | uuid **NOT NULL** → auth.users | |
| role | text **NOT NULL** default `'owner'` | nur `owner` / `staff` in v1 |
| created_at | timestamptz | |
| | | **UNIQUE (hotel_id, user_id)** |

> Ein Nutzer kann theoretisch mehreren Hotels angehören. Die MVP-Oberfläche kann sich aber auf ein „aktives Hotel" beschränken. Das ist die minimal korrekte Tenancy — kein Overengineering.

#### `room_categories` — Zimmerkategorien
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| name | text **NOT NULL** | z. B. „Doppelzimmer Komfort" |
| code | text | optionales Kürzel, z. B. „DZK" |
| max_occupancy | int **NOT NULL** default 2 | |
| base_price_cents | int | **Geld immer in Cents (int)**, nie float — nur Feld, keine Logik in v1 |
| description | text | |
| created_at / updated_at | timestamptz | |
| | | Index auf `hotel_id` |

#### `rooms` — Zimmer
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| category_id | uuid **NOT NULL** → room_categories | |
| number | text **NOT NULL** | z. B. „101" |
| floor | text | |
| housekeeping_status | enum **NOT NULL** default `'clean'` | clean / dirty / inspected / out_of_order |
| notes | text | |
| created_at / updated_at | timestamptz | |
| | | **UNIQUE (hotel_id, number)** — Zimmernr. eindeutig pro Hotel |
| | | Index auf `hotel_id`, Index auf `category_id` |

> Hinweis zu `out_of_order`: Der Status liegt laut deiner Vorgabe im Housekeeping-Enum. Für das MVP ist OOO ein **aktueller Zimmerzustand** (kein Zeitraum). Ein OOO-Zimmer ist nicht buchbar — die Verfügbarkeitsprüfung muss das beachten. Datumsbasierte Sperrungen (Renovierung von–bis) sind ein späteres Feature.

#### `guests` — Gästekartei
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| first_name | text | |
| last_name | text **NOT NULL** | |
| email | text | |
| phone | text | |
| address_line / city / zip / country | text | optional |
| date_of_birth | date | optional (DSGVO: nur wenn nötig) |
| nationality | text | optional |
| notes | text | |
| created_at / updated_at | timestamptz | |
| | | Index auf `hotel_id`, Index auf `(hotel_id, last_name)` für Suche |

#### `reservations` — Reservierungen (1 Zimmer pro Reservierung in v1)
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| room_id | uuid **NOT NULL** → rooms | genau ein Zimmer in v1 |
| primary_guest_id | uuid **NOT NULL** → guests | der Hauptgast / Bucher |
| status | enum **NOT NULL** default `'confirmed'` | inquiry / confirmed / checked_in / checked_out / cancelled / no_show |
| check_in | date **NOT NULL** | **inklusive** |
| check_out | date **NOT NULL** | **exklusiv** |
| adults | int **NOT NULL** default 1 | |
| children | int **NOT NULL** default 0 | |
| notes | text | |
| created_at / updated_at | timestamptz | |
| | | **CHECK (check_out > check_in)** |
| | | Indizes: `(hotel_id, check_in)`, `(hotel_id, check_out)`, `(hotel_id, room_id)` |

#### `reservation_guests` — weitere Gäste einer Reservierung
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| reservation_id | uuid **NOT NULL** → reservations | ON DELETE CASCADE |
| guest_id | uuid **NOT NULL** → guests | |
| | | **UNIQUE (reservation_id, guest_id)** |

> Modell-Logik: `primary_guest_id` = Hauptgast (immer gesetzt). `reservation_guests` = Mitreisende. Das ist für eine Rezeptionskraft das einfachste mentale Modell.

---

### 🔒 Schutz gegen Doppelbuchungen (das Wichtigste)

App-seitige „Ist das Zimmer frei?"-Checks haben **immer** eine Race Condition: Zwei Mitarbeiter buchen im selben Moment dasselbe Zimmer. Die einzig verlässliche Lösung ist ein **Exclusion Constraint** in Postgres. Das ist DB-Standard und für genau diesen Fall gemacht.

```sql
-- Einmalig aktivieren:
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Verhindert überlappende Aufenthalte im selben Zimmer:
ALTER TABLE reservations
  ADD CONSTRAINT no_double_booking
  EXCLUDE USING gist (
    room_id WITH =,
    daterange(check_in, check_out, '[)') WITH &&   -- '[)' = Start inkl., Ende exkl.
  )
  WHERE (status IN ('confirmed', 'checked_in'));
```

Was das bewirkt:
- Zwei Reservierungen für **dasselbe Zimmer**, deren Datumsbereiche sich **überschneiden**, können nicht gleichzeitig existieren — auch nicht bei parallelen Transaktionen.
- Das `'[)'` setzt deine Regel direkt um: Wer am 5. auscheckt, gibt das Zimmer für den frei, der am 5. anreist. **Keine Überschneidung.**
- Welche Status „blockieren“: nur `confirmed` und `checked_in`. **`inquiry`, `cancelled`, `no_show` und `checked_out` blockieren bewusst nicht**; ausgecheckte Aufenthalte bleiben Historie, geben das Zimmer aber für neue Aufenthalte frei. Beim Bestätigen einer `inquiry` greift der Constraint dann automatisch.

In der App machst du **zusätzlich** einen Verfügbarkeits-Vorcheck (Query nach überlappenden Reservierungen + OOO-Status), aber nur, um *vor* dem Speichern „Zimmer nicht verfügbar" anzuzeigen. Die echte Garantie liefert die DB.

---

### 🔒 Mandantentrennung mit Row Level Security (RLS)

Zweite Säule der Sicherheit. **Auf jeder fachlichen Tabelle aktivieren** und eine Policy setzen, die nur Zeilen des eigenen Hotels durchlässt:

```sql
ALTER TABLE room_categories ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_isolation ON room_categories
  USING (
    hotel_id IN (
      SELECT hotel_id FROM hotel_members WHERE user_id = auth.uid()
    )
  );
-- analog für rooms, guests, reservations, reservation_guests, hotels,
-- tax_rates, invoices, invoice_items, payments, guest_registrations
```

Verteidigung in mehreren Schichten:
1. `hotel_id` auf jeder Tabelle (Datenmodell)
2. RLS-Policies (DB erzwingt Trennung)
3. App filtert zusätzlich immer nach `hotel_id` (defensiv)

**Goldene Regel:** Den Supabase **Service-Role-Key niemals** in Code verwenden, der auf Nutzeraktionen reagiert — er umgeht RLS. Nur den normalen, RLS-respektierenden Client nutzen.

### Trigger für `updated_at`
Ein einfacher Trigger, der `updated_at = now()` bei jedem Update setzt — auf allen Tabellen mit `updated_at`. Standard, einmal schreiben, überall anhängen.

---

### Regulierte Tabellen: Rechnungen, Zahlungen & Meldewesen

Diese Tabellen bilden die rechtlich regulierte Schicht ab. Sie folgen **denselben Tenancy-Regeln** wie alles andere: jede hat `hotel_id` + RLS.

#### `tax_rates` — Steuersätze (konfigurierbar pro Hotel)
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| name | text **NOT NULL** | z. B. „Beherbergung", „Speisen", „Standard" |
| rate_percent | numeric(5,2) **NOT NULL** | **exakte Sätze mit Steuerberater abklären — nicht hardcoden** |
| kind | enum | accommodation / food / other / city_tax |
| is_active | bool default true | |

> Hotels haben meist mehrere MwSt-Sätze (Übernachtung vs. Frühstück/Speisen) plus eine **Ortstaxe/Kurtaxe** pro Person & Nacht, die steuerlich gesondert behandelt wird. Sätze gehören in Daten, nicht in Code.

#### `hotels` — Erweiterung um Rechnungsstammdaten
Zusätzliche Spalten (werden beim Hotel-Setup erfasst): `legal_name`, `legal_address`, `tax_id` (UID/USt-IdNr.), `commercial_register`, `iban`, `bic`, `invoice_footer`. **Snapshot-Prinzip:** Beim Ausstellen einer Rechnung werden die relevanten Daten in die Rechnung kopiert.

#### `invoices` — Rechnungen (rechtliches Dokument)
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| reservation_id | uuid → reservations | meist gesetzt, optional |
| type | enum **NOT NULL** | invoice / credit_note (Gutschrift/Storno) |
| cancels_invoice_id | uuid → invoices | nur bei Gutschrift |
| status | enum **NOT NULL** default `'draft'` | draft / issued / cancelled |
| invoice_number | text | **fortlaufend & lückenlos** pro Hotel/Jahr, erst bei `issued` vergeben, danach **unveränderlich** |
| issued_at | timestamptz | wann es Dokument wurde (null im Entwurf) |
| bill_to_name / bill_to_address | text | **Snapshot** des Empfängers (Gast oder Firma) |
| currency | text **NOT NULL** | |
| subtotal_cents / tax_total_cents / total_cents | int | Snapshot bei Ausstellung |
| notes | text | |
| created_at / updated_at | timestamptz | |

#### `invoice_items` — Rechnungspositionen
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| invoice_id | uuid **NOT NULL** → invoices | ON DELETE CASCADE |
| hotel_id | uuid **NOT NULL** | |
| description | text **NOT NULL** | z. B. „Übernachtung DZ 12.–15.06." |
| kind | enum | accommodation / food / extra / city_tax |
| quantity | numeric **NOT NULL** | |
| unit_price_cents | int **NOT NULL** | |
| tax_rate_percent | numeric(5,2) **NOT NULL** | **Snapshot** des Satzes |
| tax_amount_cents / line_total_cents | int | |
| sort_order | int | |

#### `payments` — Zahlungen
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| reservation_id | uuid → reservations | immer wenn möglich |
| invoice_id | uuid → invoices | wenn die Zahlung eine Rechnung begleicht |
| type | enum **NOT NULL** | charge / refund |
| method | enum **NOT NULL** | cash / card / bank_transfer / online |
| amount_cents | int **NOT NULL** | immer positiv; Richtung über `type` |
| currency | text **NOT NULL** | |
| paid_at | timestamptz **NOT NULL** | |
| reference | text | PSP-Transaktions-ID / Beleg / letzte 4 Stellen |
| notes | text | |

> **Offener Betrag** = Rechnungssumme − Summe der Zahlungen. **Nicht** als Spalte speichern, sondern berechnen.
> **Online-Zahlung:** nur über gehostetes Stripe-Checkout / Payment Intents. **Niemals Kartendaten speichern** — nur Token/Referenz (PCI).

#### `guest_registrations` — Meldescheine / Gästeblatt
| Spalte | Typ | Hinweis |
|---|---|---|
| id | uuid PK | |
| hotel_id | uuid **NOT NULL** → hotels | |
| reservation_id | uuid **NOT NULL** → reservations | |
| guest_id | uuid **NOT NULL** → guests | je meldepflichtige Person |
| surname / given_name | text **NOT NULL** | |
| date_of_birth | date | |
| nationality | text | |
| home_address (street/zip/city/country) | text | Wohnanschrift |
| document_type / document_number | text | Ausweis/Pass — v. a. bei Auslandsgästen |
| arrival_date / departure_date | date | |
| accompanying_count | int | Mitreisende |
| signature_data | text/bytea | digitale Unterschrift oder Referenz |
| status | enum **NOT NULL** default `'draft'` | draft / completed / signed / submitted |
| submitted_at / submission_reference | … | nur wo elektronische Übermittlung greift |
| created_at / updated_at | timestamptz | |

> **Aufbewahrungsfristen unterscheiden sich je Land** (z. B. AT vs. DE) — als Konfiguration behandeln, nicht hardcoden. Meldedaten (Ausweisnummern) sind **besonders sensible** personenbezogene Daten → minimieren, schützen, Löschkonzept.

#### Rechnungs-Compliance — die wichtigsten Prinzipien
- **Lückenlose, fortlaufende Nummern** pro Hotel/Jahr, **atomar** vergeben (Sequenz-Tabelle oder Funktion mit Row-Lock) — sonst Lücken/Duplikate bei Parallelzugriff. Nummer erst bei Ausstellung setzen.
- **Unveränderlichkeit:** Eine ausgestellte Rechnung wird **nie** geändert oder gelöscht. Korrektur ausschließlich über eine **Gutschrift/Storno** (`type='credit_note'`), die das Original referenziert. Per Trigger absichern.
- **Snapshot:** Empfänger, Beträge und Steuersätze werden in Rechnung/Position kopiert, damit spätere Stammdaten-Änderungen alte Rechnungen nicht verändern.
- **Kassensicherheit/Fiskalisierung:** Bei **Barzahlungen** greift in AT die RKSV (Registrierkasse mit Signatureinrichtung, FinanzOnline-Registrierung), in DE die KassenSichV (zertifizierte TSE). **Nicht selbst bauen** — entweder bargeldlos bleiben oder einen zertifizierten Fiskalisierungsdienst anbinden (z. B. fiskaltrust in AT, TSE-Anbieter in DE).

---

## 3. Ordnerstruktur (Next.js App Router)

```
/
├── app/
│   ├── (auth)/                    # öffentlicher Bereich
│   │   ├── login/page.tsx
│   │   └── layout.tsx
│   ├── (app)/                     # geschützter Bereich
│   │   ├── layout.tsx             # prüft Auth, lädt Hotel-Kontext + Navigation
│   │   ├── dashboard/page.tsx
│   │   ├── reservations/
│   │   │   ├── page.tsx           # Liste
│   │   │   ├── new/page.tsx
│   │   │   └── [id]/page.tsx
│   │   ├── calendar/page.tsx
│   │   ├── rooms/
│   │   │   ├── page.tsx
│   │   │   └── categories/page.tsx
│   │   ├── guests/
│   │   │   ├── page.tsx
│   │   │   └── [id]/page.tsx
│   │   ├── housekeeping/page.tsx
│   │   ├── invoices/
│   │   │   ├── page.tsx           # Rechnungsliste
│   │   │   ├── new/page.tsx
│   │   │   └── [id]/page.tsx      # Rechnung ansehen / Storno
│   │   └── settings/
│   │       ├── page.tsx           # Hotel Setup
│   │       └── billing/page.tsx   # Steuerstammdaten + Steuersätze
│   ├── layout.tsx                 # Root-Layout
│   └── globals.css
│
├── components/
│   ├── ui/                        # Primitive: Button, Input, Dialog, Table …
│   ├── reservations/
│   ├── rooms/
│   ├── guests/
│   ├── calendar/
│   ├── invoices/
│   ├── payments/
│   ├── registration/             # Meldeschein-Formular
│   └── dashboard/
│
├── lib/
│   ├── supabase/
│   │   ├── client.ts              # Browser-Client
│   │   ├── server.ts              # Server-Client (RSC / Server Actions)
│   │   └── middleware.ts          # Session-Refresh
│   ├── auth.ts                    # requireUser(), getCurrentHotel() …
│   ├── dates.ts                   # Intervall-Logik [in, out), „heute" in Hotel-TZ
│   ├── pdf/                       # Rechnungs- & Meldeschein-PDF (serverseitig)
│   ├── fiscalization/            # Adapter für Kassen-/Fiskaldienst (nur bei Bargeld)
│   └── validations/               # Zod-Schemas pro Domäne
│
├── server/
│   └── actions/                   # Server Actions = primäre Schreib-Schicht
│       ├── reservations.ts
│       ├── rooms.ts
│       ├── guests.ts
│       ├── housekeeping.ts
│       ├── invoices.ts
│       ├── payments.ts
│       ├── registrations.ts
│       └── hotel.ts
│
├── types/
│   ├── database.ts                # via `supabase gen types` generiert
│   └── domain.ts                  # ReservationStatus, HousekeepingStatus …
│
├── supabase/
│   ├── migrations/                # SQL-Migrationen (versioniert)
│   └── seed.sql                   # Beispieldaten
│
├── middleware.ts                  # Auth-Guard + Session-Refresh
└── (config: next, tailwind, tsconfig, .env.local)
```

**Server Actions vs. API Routes:** Für diese CRUD-App sind **Server Actions** die pragmatische Wahl — weniger Boilerplate, typsicher, perfekt mit Formularen. API Routes nur dort, wo etwas Externes reinkommt (z. B. Stripe-Zahlungs-Webhooks oder später der Channel Manager). **Jede Server Action validiert ihren Input mit Zod**, bevor sie schreibt.

**Route Groups:** `(auth)` und `(app)` trennen öffentlich/geschützt sauber, ohne die URL zu verändern.

**Wo Meldeschein & Zahlung leben:** Der Meldeschein wird im Check-in-/Reservierungsdetail (`reservations/[id]`) erfasst, Zahlungen im Reservierungs- bzw. Rechnungsdetail. Eigene Top-Level-Seiten brauchen sie im MVP nicht.

---

## 4. Entwicklungs-Roadmap (Phasen)

Diese Roadmap beschreibt die Produktarchitektur auf hoher Ebene. Sie ist kein Implementierungsprompt; konkrete Umsetzungsschritte gehören in phasenspezifische Tasks.

### ✅ Abgeschlossen: Phase 1 — Foundation
- Repo, Next.js + TS + Tailwind, Konfiguration, Linting
- Supabase-Projekt (EU-Region), `.env`, drei Supabase-Clients (browser/server/middleware)
- Auth: Login, Logout, Session, geschützte Routen via `middleware.ts`
- DB-Fundament: `hotels`, `hotel_members`, `gen_random_uuid`, `btree_gist`, `updated_at`-Trigger
- RLS-Pattern etabliert (an `hotels` + `hotel_members` demonstriert)
- Hotel Setup: Hotel anlegen (inkl. **Rechnungs-/Steuerstammdaten**: Firmenname, Adresse, UID/Steuernr., IBAN) → Mitgliedschaft erzeugen → aktiver Hotel-Kontext
- Basis-Layout, Navigation, Design-Tokens, leeres Dashboard
- Deploy des Skeletons auf Vercel
- **Ergebnis:** Man kann sich einloggen, ein Hotel anlegen und sieht eine geschützte, leere App.

### ✅ Abgeschlossen: Phase 2 — Rooms + Guests
- `room_categories` CRUD (+ RLS)
- `rooms` CRUD inkl. `housekeeping_status`-Feld (noch ohne Workflow) (+ RLS)
- `guests` CRUD + Suche (+ RLS)
- DB-Typen generieren, Domain-Typen festziehen

### ✅ Abgeschlossen: Phase 3 — Reservations Core
- `reservations` + **Exclusion Constraint** + `reservation_guests`
- Reservierung anlegen/bearbeiten mit Verfügbarkeits-Vorcheck (überlappende + OOO ausschließen)
- Status-Workflow: inquiry → confirmed → checked_in → checked_out, plus cancel / no_show
- Liste + Filter (Status, Datum, Gast)

### ⏭️ Nächster Schritt: Phase 4 — Calendar / Zimmerplan
- Raster: Zeilen = Zimmer, Spalten = Tage
- Reservierungen als Balken (Farbe nach Status)
- Klick → Reservierungsliste/Reservierungskontext; keine Inline-Bearbeitung
- 14-Tage-Navigation mit `?start=YYYY-MM-DD`, Previous/Today/Next
- Read-only im ersten Schritt: kein Drag & Drop, kein Resize, keine Erstellen-Modalität

### Phase 5 — Housekeeping
- Housekeeping-Board: Zimmer nach Status gruppiert
- Statuswechsel clean / dirty / inspected / out_of_order
- Regel: bei Check-out automatisch `dirty` setzen
- OOO fließt in Verfügbarkeitsprüfung ein

### Phase 6 — Dashboard + Polish
- Anreisen heute / Abreisen heute (in **Hotel-Zeitzone** berechnet)
- Zähler: belegt / frei / schmutzig / out-of-order
- Empty States, Lade- & Fehlerzustände
- Mobile-Tauglichkeit (Rezeption nutzt oft Tablet/Handy)
- Letzter Feinschliff

> Damit ist der **operative Kern** fertig. Die folgenden Phasen sind die **regulierte Schicht** — pro Phase zuerst Land/Recht klären, dann bauen.

### Phase 7 — Rechnungen (Billing)
- `tax_rates` + Rechnungsstammdaten des Hotels
- `invoices` + `invoice_items`, Status draft → issued
- **Fortlaufende, lückenlose Nummernvergabe** (atomar)
- Unveränderlichkeit + Storno via Gutschrift (Trigger-gesichert)
- Rechnungs-PDF (serverseitig)
- Rechnung aus Aufenthalt vorbefüllen (Übernachtungen, Ortstaxe, Extras)

### Phase 8 — Zahlungen
- `payments`: bar / Karte / Überweisung erfassen, Anzahlung, Rückerstattung
- Offener Betrag je Reservierung/Rechnung (berechnet)
- Optional Online-Zahlung über Stripe (gehostet) + Webhook-API-Route
- **Bei Bargeld:** zertifizierten Fiskalisierungsdienst anbinden (kein Selbstbau)

### Phase 9 — Meldewesen
- `guest_registrations`: Meldedaten im Check-in-Flow erfassen
- Meldeschein / Gästeblatt als PDF erzeugen, digitale Unterschrift
- Aufbewahrung (konfigurierbare Frist) + Statistik-Export (Nächtigungen)
- Elektronische Übermittlung als **regionsspezifischer Adapter** (nur wenn Zielportal/Format bekannt)

### Future Module — Booking Engine
- Öffentliche, markenfähige Buchungsstrecke für Direktbuchungen.
- Nutzt die bestehende Verfügbarkeitslogik; schreibt weiterhin tenant-sicher und ohne Service-Role-Key in Nutzerpfaden.
- Erst nach stabilem PMS-Kern, Raten/Preisen und Zahlungsentscheidung planen.

### Future Module — Channel Manager
- OTA-/Portal-Synchronisation für Verfügbarkeiten, Buchungen und ggf. Preise.
- Architektur über externe Integrationsadapter/Webhooks; keine Vermischung mit internen Server Actions für manuelle PMS-Schreibvorgänge.
- Konfliktauflösung und Idempotenz sind zentrale Designanforderungen.

### Future Module — Theme / Branding
- Hotel-spezifische Farben, Logo, Texte und ggf. öffentliche Seiten-/Booking-Engine-Darstellung.
- Muss tenant-scoped bleiben und darf geschützte PMS-Routen nicht öffentlich crawlbar machen.

### Future Module — Tagesabschluss / Night Audit
- Tagesabschluss für operative Kontrolle: offene An-/Abreisen, No-shows, Kassen-/Zahlungsabgleich, Revenue-Snapshots.
- Muss Hotel-Zeitzone verwenden und regulatorische Anforderungen aus Rechnungen/Zahlungen berücksichtigen.

---

## 5. Risiken & typische Fehler

**Technische Stolperfallen:**
- **Race Condition bei Buchungen** — wenn man sich nur auf App-Checks verlässt. → Exclusion Constraint in der DB (siehe Teil 2). Wichtigster einzelner Punkt.
- **Zeitzonen-Bugs** — „Anreisen heute" in Server-UTC statt Hotel-Ortszeit berechnet. → Hotel-Zeitzone speichern, „heute" immer in dieser TZ bestimmen. `date` statt `timestamp` für Aufenthalte.
- **Off-by-one beim Check-out** — vergessen, dass Check-out exklusiv ist. → `[check_in, check_out)` **überall** konsequent, auch im Zimmerplan.
- **Schwache Mandantentrennung** — RLS vergessen oder mit Service-Role-Key ausgehebelt. → RLS auf allen Tabellen + nie Service-Key in Nutzerpfaden.
- **Status als freier Text** — `"checkd_in"` als Tippfehler in der DB. → Postgres-Enums oder CHECK-Constraints, gespiegelt in TS-Typen.
- **Geld als Float** — Rundungsfehler. → Immer `int` in Cents, selbst wenn Preise im MVP kaum genutzt werden.
- **DB-Typen driften** — Schema und TS laufen auseinander. → `supabase gen types` als fester Schritt.
- **Auth/Session im App Router falsch** — Cookies/Refresh verbockt. → Offizielles `@supabase/ssr`-Pattern strikt befolgen.
- **Löschen mit Abhängigkeiten** — Gast mit Reservierungen löschen. → FK-Verhalten bewusst wählen (`RESTRICT` für Gäste mit Buchungen); DSGVO-Löschung gesondert behandeln.

**Strategische Fehler:**
- **Zu früh zu viel** — Raten, Channel Manager, Mehrzimmer bauen, bevor der Kern läuft. → Reihenfolge der Roadmap einhalten.
- **Spätere Features „mitbauen"** — leere Tabellen, ungenutzte Spalten „für später". → Vorbereiten heißt *gute Benennung & saubere Trennung*. Mehrzimmer kommt später als übergeordnete `bookings`-Tabelle, die Reservierungen gruppiert — **jetzt nichts dafür anlegen**.
- **Cancelled-Reservierungen falsch behandeln** — sollen Zimmer nicht blockieren, aber für die Historie erhalten bleiben (nicht löschen).
- **UI vor Datenmodell** — hübsche Screens auf wackligem Schema. → Erst Schema + Constraints, dann UI.

**Rechtliche & fiskalische Stolperfallen (neu durch Rechnung/Zahlung/Meldewesen):**
- **Rechnungsnummern mit Lücken/Duplikaten** — bei Parallelzugriff. → Atomare Vergabe (Sequenz/Row-Lock), Nummer erst bei Ausstellung.
- **Ausgestellte Rechnung ändern/löschen** — unzulässig. → Unveränderlich; Korrektur nur per Gutschrift/Storno, per Trigger erzwingen.
- **Kassensicherheit selbst bauen** — RKSV (AT) / KassenSichV-TSE (DE) ist ein rechtlich-technischer Sumpf. → Bargeldlos bleiben oder zertifizierten Dienst (z. B. fiskaltrust) anbinden.
- **Falsche MwSt** — Übernachtung, Speisen und Ortstaxe werden unterschiedlich behandelt. → Sätze als Konfiguration, Satz als Snapshot auf der Position, mit Steuerberater abklären.
- **Empfängerdaten live verknüpft** — spätere Gast-Änderung verändert alte Rechnung. → Empfänger/Beträge auf der Rechnung als Snapshot speichern.
- **Meldeschein-Annahmen** — Fristen und Übermittlungswege unterscheiden sich je Land/Region. → Frist konfigurierbar; elektronische Übermittlung erst bei bekanntem Zielportal.
- **Kartendaten speichern** — PCI-Verstoß. → Nur gehostetes Stripe, nur Token/Referenz.
- **DSGVO bei Meldedaten** — Ausweis-/Passnummern sind besonders sensibel. → Datenminimierung, Zugriffsschutz, Löschkonzept.
- **Kein Ersatz für Beratung** — dies ist keine Steuer-/Rechtsberatung; vor dem Echtbetrieb mit Steuerberater und Behörde/Tourismusverband prüfen.

---

## 6. Historische Referenz

Der frühere ausführliche Codex-Folgeprompt für Phase 1 wurde aus der Haupt-Roadmap entfernt, weil Phase 1 bereits abgeschlossen ist und dieses Dokument als High-Level-Architekturplan dienen soll. Historische Implementierungsprompts gehören nicht in die aktive Roadmap.

### Wie es weitergeht
Die nächsten Arbeiten sollen jeweils als kleine, fokussierte Tasks aus dieser Architektur abgeleitet werden — nicht als monolithischer Implementierungsprompt. Phase 4 (Calendar/Zimmerplan) ist der nächste fachliche Schritt. Danach folgen Housekeeping, Dashboard/Polish und die regulierten Phasen Rechnungen, Zahlungen und Meldewesen. Future Modules wie Booking Engine, Channel Manager, Theme/Branding und Tagesabschluss/Night Audit bleiben geplant, aber außerhalb des aktuellen PMS-Kerns, bis sie ausdrücklich beauftragt werden.
