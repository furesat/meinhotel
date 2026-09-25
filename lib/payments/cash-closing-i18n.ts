import type { AppLanguage } from "@/lib/i18n";

type Strings = {
  heading: string;
  title: string;
  subtitle: string;
  date: string;
  refresh: string;
  payments: string;
  print: string;
  dayTotals: string;
  methods: Record<"cash" | "card" | "bank_transfer" | "online", string>;
  refunds: string;
  net: string;
  cashNet: string;
  cashier: string;
  unknownCashier: string;
  you: string;
  transactions: string;
  empty: string;
  onlyOwn: string;
  close: {
    title: string;
    hint: string;
    openingFloat: string;
    counted: string;
    note: string;
    submit: string;
    confirm: string;
    expected: string;
    closedAt: string;
    difference: string;
    over: string;
    short: string;
    balanced: string;
    afterClosing: string;
  };
  closings: string;
  noClosings: string;
  notice: string;
  errors: {
    unavailable: string;
    amount: string;
    futureDate: string;
    alreadyClosed: string;
    saveFailed: string;
  };
};

const tr: Strings = {
  heading: "Ön Büro",
  title: "Ön Kasa / Kasa Raporu",
  subtitle: "Seçilen gün (otelin saat dilimine göre) alınan ödemeler, kasiyer bazında toplamlar ve kasa kapanışı.",
  date: "Tarih",
  refresh: "Göster",
  payments: "Ödemeler",
  print: "Yazdır",
  dayTotals: "Günün toplamı",
  methods: { cash: "Nakit", card: "Kart", bank_transfer: "Havale", online: "Online" },
  refunds: "İadeler",
  net: "Net",
  cashNet: "Net nakit",
  cashier: "Kasiyer",
  unknownCashier: "Kasiyer kaydı olmayan eski işlemler",
  you: "siz",
  transactions: "Kasa hareketleri",
  empty: "Bu tarihte işlem yok.",
  onlyOwn: "Yalnızca kendi kasanızı görüyorsunuz. Tüm kasiyerleri yönetici ve muhasebe görür.",
  close: {
    title: "Kasa kapanışı",
    hint: "Çekmecedeki nakdi sayın. Beklenen tutar = devir (açılış) + gün içindeki net nakit tahsilatınız.",
    openingFloat: "Devir / açılış nakdi",
    counted: "Sayılan nakit",
    note: "Not (fark varsa açıklayın)",
    submit: "Kasayı kapat",
    confirm: "Kasa kapanışı kaydedilecek ve değiştirilemez. Devam edilsin mi?",
    expected: "Beklenen",
    closedAt: "Kapanış",
    difference: "Fark",
    over: "Fazla",
    short: "Eksik",
    balanced: "Denk",
    afterClosing: "Kapanıştan sonra {n} işlem daha girilmiş — kontrol edin.",
  },
  closings: "Kapanışlar",
  noClosings: "Bu tarihte kapanış yok.",
  notice: "Kasa kapatıldı: fark {diff}.",
  errors: {
    unavailable: "Kapanış tablosu yok — 20260925150000_cash_closings.sql migration'ını uygulayın.",
    amount: "Geçerli bir tutar girin.",
    futureDate: "Gelecek bir gün için kasa kapatılamaz.",
    alreadyClosed: "Bu gün ve para birimi için kasanız zaten kapatılmış.",
    saveFailed: "Kapanış kaydedilemedi.",
  },
};

const de: Strings = {
  heading: "Front Office",
  title: "Rezeptionskasse / Kassenbericht",
  subtitle: "Zahlungen des gewählten Tages (Zeitzone des Hotels), Summen je Kassierer und Kassenabschluss.",
  date: "Datum",
  refresh: "Anzeigen",
  payments: "Zahlungen",
  print: "Drucken",
  dayTotals: "Tagessumme",
  methods: { cash: "Bar", card: "Karte", bank_transfer: "Überweisung", online: "Online" },
  refunds: "Erstattungen",
  net: "Netto",
  cashNet: "Bar netto",
  cashier: "Kassierer",
  unknownCashier: "Ältere Buchungen ohne Kassierer",
  you: "Sie",
  transactions: "Kassenbewegungen",
  empty: "Keine Transaktionen für dieses Datum.",
  onlyOwn: "Sie sehen nur Ihre eigene Kasse. Alle Kassierer sehen Management und Buchhaltung.",
  close: {
    title: "Kassenabschluss",
    hint: "Bargeld in der Lade zählen. Soll = Wechselgeld (Anfangsbestand) + Ihre Bar-Nettoeinnahmen des Tages.",
    openingFloat: "Wechselgeld / Anfangsbestand",
    counted: "Gezählter Bargeldbestand",
    note: "Notiz (Differenz erklären)",
    submit: "Kasse abschließen",
    confirm: "Der Kassenabschluss wird gespeichert und kann nicht geändert werden. Fortfahren?",
    expected: "Soll",
    closedAt: "Abschluss",
    difference: "Differenz",
    over: "Überschuss",
    short: "Fehlbetrag",
    balanced: "Ausgeglichen",
    afterClosing: "Nach dem Abschluss wurden {n} weitere Buchungen erfasst — prüfen.",
  },
  closings: "Abschlüsse",
  noClosings: "Keine Abschlüsse für dieses Datum.",
  notice: "Kasse abgeschlossen: Differenz {diff}.",
  errors: {
    unavailable: "Tabelle fehlt — Migration 20260925150000_cash_closings.sql ausführen.",
    amount: "Gültigen Betrag eingeben.",
    futureDate: "Ein zukünftiger Tag kann nicht abgeschlossen werden.",
    alreadyClosed: "Ihre Kasse ist für diesen Tag und diese Währung bereits abgeschlossen.",
    saveFailed: "Abschluss konnte nicht gespeichert werden.",
  },
};

const en: Strings = {
  heading: "Front Office",
  title: "Front Cash / Cashier Report",
  subtitle: "Payments of the selected day (hotel time zone), totals per cashier and the cash-drawer closing.",
  date: "Date",
  refresh: "Show",
  payments: "Payments",
  print: "Print",
  dayTotals: "Day total",
  methods: { cash: "Cash", card: "Card", bank_transfer: "Bank transfer", online: "Online" },
  refunds: "Refunds",
  net: "Net",
  cashNet: "Net cash",
  cashier: "Cashier",
  unknownCashier: "Older transactions without a cashier",
  you: "you",
  transactions: "Cash transactions",
  empty: "No transactions for this date.",
  onlyOwn: "You only see your own drawer. Management and accounting see every cashier.",
  close: {
    title: "Cash-drawer closing",
    hint: "Count the cash in the drawer. Expected = opening float + your net cash taken today.",
    openingFloat: "Opening float",
    counted: "Counted cash",
    note: "Note (explain any difference)",
    submit: "Close drawer",
    confirm: "The closing will be saved and cannot be changed. Continue?",
    expected: "Expected",
    closedAt: "Closed",
    difference: "Difference",
    over: "Over",
    short: "Short",
    balanced: "Balanced",
    afterClosing: "{n} more transaction(s) were recorded after the closing — check them.",
  },
  closings: "Closings",
  noClosings: "No closings for this date.",
  notice: "Drawer closed: difference {diff}.",
  errors: {
    unavailable: "Table missing — apply migration 20260925150000_cash_closings.sql.",
    amount: "Enter a valid amount.",
    futureDate: "A future day cannot be closed.",
    alreadyClosed: "Your drawer is already closed for this day and currency.",
    saveFailed: "The closing could not be saved.",
  },
};

export const cashClosingStrings: Record<AppLanguage, Strings> = { tr, de, en };
