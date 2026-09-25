import type { AppLanguage } from "@/lib/i18n";
import type { NightAuditIssueKind } from "@/lib/night-audit/plan";

type Strings = {
  eyebrow: string;
  title: string;
  subtitle: string;
  businessDate: string;
  calendarDate: string;
  lag: string;
  upToDate: string;
  unavailable: string;
  checks: string;
  noIssues: string;
  blocker: string;
  warning: string;
  issues: Record<NightAuditIssueKind, string>;
  plan: string;
  planPostings: string;
  planArrivals: Record<"keep" | "noShow" | "cancel", string>;
  planRooms: string;
  planExtensions: string;
  planRolls: string;
  planNoRooms: string;
  roomStatus: Record<"dirty" | "clean" | "inspected", string>;
  settingsHint: string;
  stats: string;
  statLabels: {
    occupancy: string;
    occupiedRooms: string;
    sellableRooms: string;
    outOfOrder: string;
    guests: string;
    arrivals: string;
    departures: string;
    noShows: string;
    roomRevenue: string;
    adr: string;
    revpar: string;
  };
  run: string;
  resume: string;
  confirm: string;
  blocked: string;
  futureBlocked: string;
  history: string;
  historyEmpty: string;
  historyCols: { date: string; status: string; occupancy: string; revenue: string; adr: string; posted: string; closedAt: string };
  statusRunning: string;
  statusCompleted: string;
  notice: string;
  errors: {
    stale: string;
    alreadyClosed: string;
    blocked: string;
    lock: string;
    partial: string;
  };
};

const tr: Strings = {
  eyebrow: "Ön Büro",
  title: "Gün Sonu",
  subtitle: "İşletme gününü kapatır: gecelik oda ücretlerini folyoya işler, gelmeyenleri işler, günün istatistiğini saklar ve işletme tarihini ilerletir.",
  businessDate: "İşletme tarihi",
  calendarDate: "Takvim tarihi",
  lag: "Gün sonu {n} gün geride — sırayla kapatın.",
  upToDate: "Güncel",
  unavailable: "Gün sonu tablosu henüz yok. Supabase'de 20260924120000_night_audit.sql migration'ını uygulayın.",
  checks: "Kontroller",
  noIssues: "Engel yok — gün kapatılabilir.",
  blocker: "Engel",
  warning: "Uyarı",
  issues: {
    future_date: "Bu gün henüz başlamadı; gelecek bir gün kapatılamaz.",
    overdue_departure: "Çıkış günü geçmiş ama hâlâ konaklıyor — check-out yapın veya çıkış tarihini uzatın.",
    pending_arrival: "Bekleyen giriş (gelmedi) — ayar 'koru' olduğu için dokunulmayacak.",
    missing_room_price: "Bu gece için oda fiyatı yok — folyoya ücret işlenmeyecek.",
    zero_room_price: "Bu gece oda fiyatı sıfır (ayar gereği engel).",
    open_pos_checks: "Açık POS adisyonu var: {n}",
    open_checkout_folio: "Çıkış yapmış ama folyo bakiyesi kapanmamış (ayar gereği engel).",
    rksv_month_receipt: "Ay sonu: RKSV Monatsbeleg (sıfır fiş) kasa sağlayıcısında oluşturulmalı.",
    rksv_year_receipt: "Yıl sonu: RKSV Jahresbeleg oluşturulmalı, kontrol edilip (BMF app) 7 yıl saklanmalı.",
  },
  plan: "Gün sonunda yapılacaklar",
  planPostings: "{n} gece oda ücreti folyoya işlenecek ({amount})",
  planArrivals: {
    keep: "{n} gelmeyen rezervasyon olduğu gibi bırakılacak",
    noShow: "{n} gelmeyen rezervasyon no-show yapılacak",
    cancel: "{n} gelmeyen rezervasyon iptal edilecek",
  },
  planRooms: "{n} dolu oda '{status}' durumuna alınacak",
  planExtensions: "{n} çıkışı geçmiş konaklama bir gece uzatılacak",
  planRolls: "{n} gelmeyen rezervasyonun girişi ertesi güne kaydırılacak",
  planNoRooms: "Oda durumları değişmeyecek",
  roomStatus: { dirty: "Kirli", clean: "Temiz", inspected: "Kontrol edildi" },
  settingsHint: "Davranış Ayarlar → Otel tanımları → Gün sonu ve Kat hizmetleri gruplarından gelir.",
  stats: "Günün özeti",
  statLabels: {
    occupancy: "Doluluk",
    occupiedRooms: "Dolu oda",
    sellableRooms: "Satılabilir oda",
    outOfOrder: "Arızalı",
    guests: "Konaklayan kişi",
    arrivals: "Giriş",
    departures: "Çıkış",
    noShows: "No-show",
    roomRevenue: "Oda geliri",
    adr: "ADR",
    revpar: "RevPAR",
  },
  run: "Gün sonunu çalıştır",
  resume: "Yarım kalan gün sonuna devam et",
  confirm: "{date} günü kapatılacak ve işletme tarihi ilerleyecek. Devam edilsin mi?",
  blocked: "Engeller giderilmeden gün sonu çalıştırılamaz.",
  futureBlocked: "İşletme tarihi takvimin ilerisinde; yarın tekrar deneyin.",
  history: "Geçmiş gün sonları",
  historyEmpty: "Henüz gün sonu yapılmadı.",
  historyCols: { date: "Tarih", status: "Durum", occupancy: "Doluluk", revenue: "Oda geliri", adr: "ADR", posted: "İşlenen gece", closedAt: "Kapanış" },
  statusRunning: "Yarım kaldı",
  statusCompleted: "Kapandı",
  notice: "{date} günü kapatıldı: {posted} gece işlendi, {noShows} no-show, {cancels} iptal, {rooms} oda güncellendi.",
  errors: {
    stale: "İşletme tarihi değişti (başka biri gün sonu yapmış olabilir). Sayfayı yenileyin.",
    alreadyClosed: "Bu gün zaten kapatılmış.",
    blocked: "Gün sonu engellendi: önce kontrol listesindeki engelleri giderin.",
    lock: "Gün sonu kaydı oluşturulamadı.",
    partial: "Gün sonu tamamlanamadı, gün açık kaldı. Sorunu giderip tekrar çalıştırın (işlenenler tekrar işlenmez): {details}",
  },
};

const de: Strings = {
  eyebrow: "Front Office",
  title: "Tagesabschluss",
  subtitle: "Schließt den Geschäftstag: bucht die Logisnächte aufs Folio, verarbeitet No-Shows, speichert die Tagesstatistik und schaltet das Geschäftsdatum weiter.",
  businessDate: "Geschäftsdatum",
  calendarDate: "Kalenderdatum",
  lag: "Tagesabschluss liegt {n} Tag(e) zurück — der Reihe nach abschließen.",
  upToDate: "Aktuell",
  unavailable: "Die Tabelle für den Tagesabschluss fehlt. Migration 20260924120000_night_audit.sql in Supabase ausführen.",
  checks: "Prüfungen",
  noIssues: "Keine Hindernisse — der Tag kann abgeschlossen werden.",
  blocker: "Hindernis",
  warning: "Hinweis",
  issues: {
    future_date: "Dieser Tag hat noch nicht begonnen und kann nicht abgeschlossen werden.",
    overdue_departure: "Abreise überfällig, Gast noch im Haus — auschecken oder Aufenthalt verlängern.",
    pending_arrival: "Erwartete Anreise nicht erschienen — bleibt unverändert (Einstellung 'behalten').",
    missing_room_price: "Kein Zimmerpreis für diese Nacht — es wird nichts gebucht.",
    zero_room_price: "Zimmerpreis dieser Nacht ist 0 (laut Einstellung ein Hindernis).",
    open_pos_checks: "Offene POS-Rechnungen: {n}",
    open_checkout_folio: "Ausgecheckt, aber Folio-Saldo offen (laut Einstellung ein Hindernis).",
    rksv_month_receipt: "Monatsende: RKSV-Monatsbeleg (Nullbeleg) beim Kassenanbieter erstellen.",
    rksv_year_receipt: "Jahresende: RKSV-Jahresbeleg erstellen, prüfen (BMF-App) und 7 Jahre aufbewahren.",
  },
  plan: "Was der Tagesabschluss erledigt",
  planPostings: "{n} Logisnacht/-nächte werden gebucht ({amount})",
  planArrivals: {
    keep: "{n} nicht angereiste Reservierung(en) bleiben unverändert",
    noShow: "{n} nicht angereiste Reservierung(en) werden No-Show",
    cancel: "{n} nicht angereiste Reservierung(en) werden storniert",
  },
  planRooms: "{n} belegte Zimmer werden auf '{status}' gesetzt",
  planExtensions: "{n} überfällige Aufenthalt(e) werden um eine Nacht verlängert",
  planRolls: "{n} nicht angereiste Reservierung(en) werden auf morgen verschoben",
  planNoRooms: "Zimmerstatus bleibt unverändert",
  roomStatus: { dirty: "Schmutzig", clean: "Sauber", inspected: "Inspiziert" },
  settingsHint: "Verhalten aus Einstellungen → Hoteldefinitionen → Tagesabschluss und Housekeeping.",
  stats: "Tageszusammenfassung",
  statLabels: {
    occupancy: "Auslastung",
    occupiedRooms: "Belegte Zimmer",
    sellableRooms: "Verkaufbare Zimmer",
    outOfOrder: "Außer Betrieb",
    guests: "Gäste im Haus",
    arrivals: "Anreisen",
    departures: "Abreisen",
    noShows: "No-Shows",
    roomRevenue: "Logisumsatz",
    adr: "ADR",
    revpar: "RevPAR",
  },
  run: "Tagesabschluss starten",
  resume: "Unterbrochenen Tagesabschluss fortsetzen",
  confirm: "Der {date} wird abgeschlossen und das Geschäftsdatum weitergeschaltet. Fortfahren?",
  blocked: "Erst die Hindernisse beheben, dann kann der Tag abgeschlossen werden.",
  futureBlocked: "Das Geschäftsdatum liegt in der Zukunft; morgen erneut versuchen.",
  history: "Letzte Tagesabschlüsse",
  historyEmpty: "Noch kein Tagesabschluss durchgeführt.",
  historyCols: { date: "Datum", status: "Status", occupancy: "Auslastung", revenue: "Logisumsatz", adr: "ADR", posted: "Gebuchte Nächte", closedAt: "Abgeschlossen" },
  statusRunning: "Unterbrochen",
  statusCompleted: "Abgeschlossen",
  notice: "{date} abgeschlossen: {posted} Nächte gebucht, {noShows} No-Shows, {cancels} Stornos, {rooms} Zimmer aktualisiert.",
  errors: {
    stale: "Das Geschäftsdatum hat sich geändert (evtl. hat jemand anderes abgeschlossen). Seite neu laden.",
    alreadyClosed: "Dieser Tag ist bereits abgeschlossen.",
    blocked: "Tagesabschluss blockiert: zuerst die Hindernisse der Prüfliste beheben.",
    lock: "Der Tagesabschluss konnte nicht angelegt werden.",
    partial: "Tagesabschluss nicht vollständig, der Tag bleibt offen. Problem beheben und erneut starten (Gebuchtes wird nicht doppelt gebucht): {details}",
  },
};

const en: Strings = {
  eyebrow: "Front Office",
  title: "Night Audit",
  subtitle: "Closes the business day: posts room nights to the folio, processes no-shows, stores the day's statistics and advances the business date.",
  businessDate: "Business date",
  calendarDate: "Calendar date",
  lag: "Night audit is {n} day(s) behind — close them in order.",
  upToDate: "Up to date",
  unavailable: "The night audit table is missing. Apply migration 20260924120000_night_audit.sql in Supabase.",
  checks: "Checks",
  noIssues: "No blockers — the day can be closed.",
  blocker: "Blocker",
  warning: "Warning",
  issues: {
    future_date: "This day has not started yet and cannot be closed.",
    overdue_departure: "Departure is overdue but the guest is still in house — check out or extend the stay.",
    pending_arrival: "Expected arrival did not show — left unchanged (setting 'keep').",
    missing_room_price: "No room price for tonight — nothing will be posted.",
    zero_room_price: "Tonight's room price is zero (a blocker by hotel setting).",
    open_pos_checks: "Open POS checks: {n}",
    open_checkout_folio: "Checked out but the folio balance is still open (a blocker by hotel setting).",
    rksv_month_receipt: "Month end: create the RKSV monthly receipt (Monatsbeleg) at the cash-register provider.",
    rksv_year_receipt: "Year end: create the RKSV annual receipt (Jahresbeleg), verify it (BMF app) and keep it 7 years.",
  },
  plan: "What the night audit will do",
  planPostings: "{n} room night(s) will be posted ({amount})",
  planArrivals: {
    keep: "{n} no-show reservation(s) are left unchanged",
    noShow: "{n} reservation(s) that did not arrive become no-show",
    cancel: "{n} reservation(s) that did not arrive are cancelled",
  },
  planRooms: "{n} occupied room(s) are set to '{status}'",
  planExtensions: "{n} overdue stay(s) are extended by one night",
  planRolls: "{n} reservation(s) that did not arrive move their arrival to tomorrow",
  planNoRooms: "Room statuses stay unchanged",
  roomStatus: { dirty: "Dirty", clean: "Clean", inspected: "Inspected" },
  settingsHint: "Behaviour comes from Settings → Hotel definitions → Day end and Housekeeping.",
  stats: "Day summary",
  statLabels: {
    occupancy: "Occupancy",
    occupiedRooms: "Occupied rooms",
    sellableRooms: "Sellable rooms",
    outOfOrder: "Out of order",
    guests: "Guests in house",
    arrivals: "Arrivals",
    departures: "Departures",
    noShows: "No-shows",
    roomRevenue: "Room revenue",
    adr: "ADR",
    revpar: "RevPAR",
  },
  run: "Run night audit",
  resume: "Resume interrupted night audit",
  confirm: "{date} will be closed and the business date advanced. Continue?",
  blocked: "Resolve the blockers before the day can be closed.",
  futureBlocked: "The business date is ahead of the calendar; try again tomorrow.",
  history: "Recent night audits",
  historyEmpty: "No night audit has been run yet.",
  historyCols: { date: "Date", status: "Status", occupancy: "Occupancy", revenue: "Room revenue", adr: "ADR", posted: "Nights posted", closedAt: "Closed" },
  statusRunning: "Interrupted",
  statusCompleted: "Closed",
  notice: "{date} closed: {posted} nights posted, {noShows} no-shows, {cancels} cancellations, {rooms} rooms updated.",
  errors: {
    stale: "The business date changed (someone else may have closed the day). Reload the page.",
    alreadyClosed: "This day is already closed.",
    blocked: "Night audit blocked: resolve the blockers in the checklist first.",
    lock: "The night audit record could not be created.",
    partial: "Night audit incomplete, the day stays open. Fix the problem and run it again (posted nights are never posted twice): {details}",
  },
};

export const nightAuditStrings: Record<AppLanguage, Strings> = { tr, de, en };

export function fillText(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}
