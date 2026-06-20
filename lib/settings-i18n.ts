import type { AppLanguage } from "@/lib/i18n";

const de = {
  sections: { property: "Hotel / Betrieb", billing: "Rechnung & Steuer", categories: "Zimmerkategorien", rooms: "Zimmer", team: "Benutzer / Team", operations: "Betrieb & Housekeeping" },
  hub: "Zentrale Konfiguration für Stammdaten, Zimmer, Steuern und operative Standards.", saved: "Gespeichert.", later: "Kommt in einer späteren Phase.", invoiceNote: "Hier werden nur Stammdaten gespeichert. Rechnungserstellung, Nummernkreise und PDFs kommen später.", inviteTodo: "Einladung per E-Mail folgt später; aktuell können bestehende Mitglieder verwaltet werden.", future: "Meldewesen, Zahlungsarten, Channel Manager und Ratenpläne werden später aktiviert.",
  fields: { name:"Name", street:"Straße", zip:"PLZ", city:"Stadt", country:"Land", phone:"Telefon", email:"E-Mail", website:"Website", timezone:"Zeitzone", currency:"Währung", language:"Standardsprache", checkin:"Check-in", checkout:"Check-out", legalName:"Firmenname", legalAddress:"Rechnungsadresse", taxId:"UID / USt-IdNr.", register:"Firmenbuch", iban:"IBAN", bic:"BIC", footer:"Rechnungsfuß", cityTax:"Ortstaxe (Cent pro Person/Nacht)", taxName:"Steuername", rate:"Satz %", kind:"Art", active:"Aktiv", number:"Nummer", floor:"Etage", category:"Kategorie", notes:"Notizen", role:"Rolle", user:"Benutzer", defaultStatus:"Standard-Reservierungsstatus", taxAccommodation:"Beherbergung", taxFood:"Speisen", taxOther:"Sonstiges", taxCity:"Ortstaxe" },
  actions: { addTax:"Steuersatz hinzufügen", addCategory:"Kategorie hinzufügen", addRoom:"Zimmer hinzufügen", deactivate:"Deaktivieren", remove:"Entfernen", save:"Speichern" },
  ops: { autoDirty:"Beim Check-out automatisch auf schmutzig setzen", inspect:"Nur kontrollierte Zimmer als verkaufbar zählen", defaultConfirmed:"Bestätigt", defaultInquiry:"Anfrage" },
  confirms: { deleteTax:"Steuersatz löschen?", deleteCategory:"Kategorie löschen? Nur möglich, wenn kein Zimmer sie nutzt.", deleteRoom:"Zimmer endgültig löschen? Nur möglich ohne Reservierungshistorie.", removeMember:"Teammitglied entfernen?" },
  empty: { cats:"Noch keine Kategorien.", rooms:"Noch keine Zimmer.", tax:"Noch keine Steuersätze.", team:"Noch keine Mitglieder sichtbar." },
  table: { uses:"Zimmer", history:"Historie", edit:"Bearbeiten" }
};
const tr: typeof de = {
  sections: { property: "Otel / Tesis", billing: "Fatura & Vergi", categories: "Oda kategorileri", rooms: "Odalar", team: "Kullanıcılar / Ekip", operations: "Operasyon & Kat Hizmetleri" },
  hub: "Ana veriler, odalar, vergiler ve operasyon varsayılanları için merkezi ayarlar.", saved: "Kaydedildi.", later: "Daha sonraki aşamada gelecek.", invoiceNote: "Burada yalnızca ana veriler saklanır. Fatura oluşturma, numaralandırma ve PDF daha sonra gelecek.", inviteTodo: "E-posta daveti daha sonra eklenecek; şimdilik mevcut üyeler yönetilir.", future: "Meldewesen, ödeme yöntemleri, kanal yöneticisi ve fiyat planları daha sonra etkinleşecek.",
  fields: { name:"Ad", street:"Sokak", zip:"Posta kodu", city:"Şehir", country:"Ülke", phone:"Telefon", email:"E-posta", website:"Web sitesi", timezone:"Saat dilimi", currency:"Para birimi", language:"Varsayılan dil", checkin:"Giriş saati", checkout:"Çıkış saati", legalName:"Yasal ad", legalAddress:"Fatura adresi", taxId:"Vergi No / UID", register:"Ticaret sicili", iban:"IBAN", bic:"BIC", footer:"Fatura alt metni", cityTax:"Şehir vergisi (kişi/gece kuruş)", taxName:"Vergi adı", rate:"Oran %", kind:"Tür", active:"Aktif", number:"Numara", floor:"Kat", category:"Kategori", notes:"Notlar", role:"Rol", user:"Kullanıcı", defaultStatus:"Varsayılan rezervasyon durumu", taxAccommodation:"Konaklama", taxFood:"Yiyecek", taxOther:"Diğer", taxCity:"Şehir vergisi" },
  actions: { addTax:"Vergi oranı ekle", addCategory:"Kategori ekle", addRoom:"Oda ekle", deactivate:"Pasifleştir", remove:"Kaldır", save:"Kaydet" },
  ops: { autoDirty:"Çıkışta odayı otomatik kirli yap", inspect:"Satılabilir için yalnızca kontrol edildi kabul edilsin", defaultConfirmed:"Onaylandı", defaultInquiry:"Talep" },
  confirms: { deleteTax:"Vergi oranı silinsin mi?", deleteCategory:"Kategori silinsin mi? Yalnızca hiçbir oda kullanmıyorsa mümkün.", deleteRoom:"Oda kalıcı silinsin mi? Yalnızca rezervasyon geçmişi yoksa mümkün.", removeMember:"Ekip üyesi kaldırılsın mı?" },
  empty: { cats:"Henüz kategori yok.", rooms:"Henüz oda yok.", tax:"Henüz vergi oranı yok.", team:"Görünen üye yok." },
  table: { uses:"Oda", history:"Geçmiş", edit:"Düzenle" }
};
export function getSettingsStrings(language: AppLanguage) { return language === "tr" ? tr : de; }
