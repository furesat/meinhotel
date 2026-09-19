# MeinHotel PMS terminology standard

MeinHotel uses hotel-operation terminology consistently across German, English, and Turkish.
The vocabulary follows common front-office conventions found across established PMS products
such as OPERA/Fidelio, protel, Casablanca and Elektra, while keeping MeinHotel's own UI wording.

## Core vocabulary

| Concept | Deutsch | English | Türkçe |
| --- | --- | --- | --- |
| Front desk | Rezeption / Front Office | Front Desk | Ön Büro / Resepsiyon |
| Reservations | Reservierungen | Reservations | Rezervasyonlar |
| Room rack / plan | Zimmerplan | Room Rack / Room Plan | Oda Planı |
| Room type | Zimmertyp | Room Type | Oda Tipi |
| Available rooms | Verfügbare Zimmer | Available Rooms | Müsait Odalar |
| Housekeeping | Housekeeping | Housekeeping | Kat Hizmetleri |
| Guest profile | Gästekartei / Gastprofil | Guest Profile | Misafir Kartı |
| Folio | Folio | Folio | Folyo |
| Folio posting | Foliobuchung | Folio Posting | Folyo İşlemi |
| Front-desk cashier | Rezeptionskasse | Front Desk Cashier | Resepsiyon Kasası |
| Rate management | Ratenverwaltung | Rate Management | Fiyat Yönetimi |
| Rate code | Ratencode | Rate Code | Fiyat Kodu |
| Rate calendar | Ratenkalender | Rate Calendar | Fiyat Takvimi |
| Arrivals | Anreisen | Arrivals | Girişler |
| Departures | Abreisen | Departures | Çıkışlar |
| In house | Im Haus | In House | Konaklayanlar |
| Check-in | Check-in / Einchecken | Check-in | Check-in |
| Check-out | Check-out / Auschecken | Check-out | Check-out |
| Accounts receivable | Debitoren | Accounts Receivable | Cari Hesaplar |
| Batch invoicing | Sammelrechnungen | Batch Invoicing | Toplu Faturalama |

## Rules

- User-facing labels use hotel vocabulary, not database/entity names.
- Internal identifiers and database schema names stay unchanged.
- "Room type" is preferred over "room category" in operational UI.
- "Rate code" is preferred over generic "rate plan" where the PMS refers to a sellable rate definition.
- Guest financial activity is described as a folio and folio postings; accounting/bank accounts remain accounts.
- POS terminology remains POS-specific. A service charge, check/adisyon, or accounting account is not renamed to a folio term.
- New user-facing terminology changes must be applied in DE, EN, and TR together.
