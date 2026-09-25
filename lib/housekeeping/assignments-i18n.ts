import type { AppLanguage } from "@/lib/i18n";
import type { HkTaskStatus, HkTaskType } from "@/lib/housekeeping/assignments";

type Strings = {
  panelTitle: string;
  panelHint: string;
  room: string;
  task: string;
  assignee: string;
  status: string;
  unassigned: string;
  save: string;
  autoAssign: string;
  autoAssignHint: string;
  noTasks: string;
  progress: string;
  myTitle: string;
  mySubtitle: string;
  myEmpty: string;
  myLink: string;
  start: string;
  finish: string;
  reopen: string;
  guest: string;
  arrivalToday: string;
  tasks: Record<HkTaskType, string>;
  statuses: Record<HkTaskStatus, string>;
  saved: string;
  autoAssigned: string;
  updated: string;
  errors: {
    unavailable: string;
    noStaff: string;
    notYours: string;
    invalidMove: string;
    saveFailed: string;
  };
};

const tr: Strings = {
  panelTitle: "Bugünün görev dağıtımı",
  panelHint: "Temizlik gereken odalar otomatik listelenir. Görevli seçip kaydedin ya da 'Otomatik dağıt' ile kat sırasına göre adil paylaştırın (çıkış temizliği 3, boş kirli 2, konaklayan / kontrol 1 puan).",
  room: "Oda",
  task: "Görev",
  assignee: "Görevli",
  status: "Durum",
  unassigned: "— Atanmadı —",
  save: "Dağıtımı kaydet",
  autoAssign: "Otomatik dağıt",
  autoAssignHint: "Yalnızca 'Kat hizmetleri' rolündeki üyelere, atanmamış odaları dağıtır.",
  noTasks: "Bugün temizlik gereken oda yok.",
  progress: "{done}/{total} oda · {credits} puan",
  myTitle: "Odalarım",
  mySubtitle: "Bugün size atanan odalar. Başlarken ve bitirince dokunun; oda durumu otomatik güncellenir.",
  myEmpty: "Bugün size atanmış oda yok.",
  myLink: "Odalarım (mobil)",
  start: "Başla",
  finish: "Bitti",
  reopen: "Geri al",
  guest: "Misafir",
  arrivalToday: "Bugün giriş var",
  tasks: { departure: "Çıkış temizliği", stayover: "Konaklayan temizliği", vacant_dirty: "Boş kirli oda", inspection: "Kontrol" },
  statuses: { pending: "Bekliyor", in_progress: "Temizleniyor", done: "Bitti" },
  saved: "Dağıtım kaydedildi.",
  autoAssigned: "{n} oda dağıtıldı.",
  updated: "Görev güncellendi.",
  errors: {
    unavailable: "Görev tablosu yok — 20260925140000_housekeeping_assignments.sql migration'ını uygulayın.",
    noStaff: "'Kat hizmetleri' rolünde ekip üyesi yok. Ayarlar → Ekip'ten rol verin.",
    notYours: "Bu oda size atanmamış.",
    invalidMove: "Bu durum değişikliği yapılamaz.",
    saveFailed: "Kaydedilemedi.",
  },
};

const de: Strings = {
  panelTitle: "Aufgabenverteilung heute",
  panelHint: "Zimmer mit Reinigungsbedarf werden automatisch gelistet. Mitarbeiter wählen und speichern oder mit 'Automatisch verteilen' fair nach Etagen aufteilen (Abreise 3, leer/schmutzig 2, Bleiber/Kontrolle 1 Punkt).",
  room: "Zimmer",
  task: "Aufgabe",
  assignee: "Mitarbeiter",
  status: "Status",
  unassigned: "— Nicht zugewiesen —",
  save: "Verteilung speichern",
  autoAssign: "Automatisch verteilen",
  autoAssignHint: "Verteilt nicht zugewiesene Zimmer nur an Mitglieder mit der Rolle 'Housekeeping'.",
  noTasks: "Heute kein Zimmer mit Reinigungsbedarf.",
  progress: "{done}/{total} Zimmer · {credits} Punkte",
  myTitle: "Meine Zimmer",
  mySubtitle: "Ihre Zimmer für heute. Zu Beginn und am Ende tippen; der Zimmerstatus wird automatisch aktualisiert.",
  myEmpty: "Heute sind Ihnen keine Zimmer zugewiesen.",
  myLink: "Meine Zimmer (mobil)",
  start: "Start",
  finish: "Fertig",
  reopen: "Zurücksetzen",
  guest: "Gast",
  arrivalToday: "Anreise heute",
  tasks: { departure: "Abreisereinigung", stayover: "Bleiberreinigung", vacant_dirty: "Leer & schmutzig", inspection: "Kontrolle" },
  statuses: { pending: "Offen", in_progress: "In Arbeit", done: "Fertig" },
  saved: "Verteilung gespeichert.",
  autoAssigned: "{n} Zimmer verteilt.",
  updated: "Aufgabe aktualisiert.",
  errors: {
    unavailable: "Tabelle fehlt — Migration 20260925140000_housekeeping_assignments.sql ausführen.",
    noStaff: "Kein Teammitglied mit der Rolle 'Housekeeping'. Unter Einstellungen → Team zuweisen.",
    notYours: "Dieses Zimmer ist Ihnen nicht zugewiesen.",
    invalidMove: "Diese Statusänderung ist nicht möglich.",
    saveFailed: "Speichern fehlgeschlagen.",
  },
};

const en: Strings = {
  panelTitle: "Today's task assignment",
  panelHint: "Rooms that need cleaning are listed automatically. Pick an attendant and save, or use 'Auto-assign' for a fair split by floor (departure 3, vacant dirty 2, stay-over / inspection 1 credit).",
  room: "Room",
  task: "Task",
  assignee: "Attendant",
  status: "Status",
  unassigned: "— Unassigned —",
  save: "Save assignment",
  autoAssign: "Auto-assign",
  autoAssignHint: "Distributes unassigned rooms to members with the 'Housekeeping' role only.",
  noTasks: "No room needs cleaning today.",
  progress: "{done}/{total} rooms · {credits} credits",
  myTitle: "My rooms",
  mySubtitle: "Rooms assigned to you today. Tap when you start and when you finish; the room status updates automatically.",
  myEmpty: "No rooms are assigned to you today.",
  myLink: "My rooms (mobile)",
  start: "Start",
  finish: "Done",
  reopen: "Undo",
  guest: "Guest",
  arrivalToday: "Arrival today",
  tasks: { departure: "Departure clean", stayover: "Stay-over clean", vacant_dirty: "Vacant dirty", inspection: "Inspection" },
  statuses: { pending: "Pending", in_progress: "Cleaning", done: "Done" },
  saved: "Assignment saved.",
  autoAssigned: "{n} rooms assigned.",
  updated: "Task updated.",
  errors: {
    unavailable: "Table missing — apply migration 20260925140000_housekeeping_assignments.sql.",
    noStaff: "No team member has the 'Housekeeping' role. Assign it under Settings → Team.",
    notYours: "This room is not assigned to you.",
    invalidMove: "This status change is not allowed.",
    saveFailed: "Could not save.",
  },
};

export const hkTaskStrings: Record<AppLanguage, Strings> = { tr, de, en };
