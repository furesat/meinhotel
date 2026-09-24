import type { AppLanguage } from "@/lib/i18n";
import type { RoomBlockError, RoomBlockKind } from "@/lib/housekeeping/room-blocks";

type Strings = {
  title: string;
  hint: string;
  room: string;
  from: string;
  to: string;
  kind: string;
  kinds: Record<RoomBlockKind, string>;
  reason: string;
  reasonPlaceholder: string;
  add: string;
  release: string;
  releaseConfirm: string;
  empty: string;
  activeNow: string;
  upcoming: string;
  created: string;
  released: string;
  unavailable: string;
  errors: Record<RoomBlockError | "occupied" | "overlap" | "saveFailed" | "unavailable", string>;
};

const tr: Strings = {
  title: "Arıza / bakım blokları",
  hint: "Oda seçilen tarihler arasında satışa ve oda atamasına kapanır (çıkış günü dahil değil). Arızalı (OOO) bloklar doluluk ve online satıştan da düşer.",
  room: "Oda",
  from: "Başlangıç",
  to: "Bitiş (hariç)",
  kind: "Tür",
  kinds: { out_of_order: "Arızalı (OOO)", out_of_service: "Hizmet dışı (OOS)" },
  reason: "Sebep",
  reasonPlaceholder: "ör. banyo tadilatı",
  add: "Blok ekle",
  release: "Kaldır",
  releaseConfirm: "Blok kaldırılsın ve oda tekrar satışa açılsın mı?",
  empty: "Aktif veya planlı blok yok.",
  activeNow: "Şu an",
  upcoming: "Planlı",
  created: "Blok eklendi.",
  released: "Blok kaldırıldı.",
  unavailable: "Blok tablosu yok — 20260924130000_room_blocks.sql migration'ını uygulayın.",
  errors: {
    room_required: "Oda seçin.",
    dates_invalid: "Geçerli bir tarih aralığı girin (bitiş başlangıçtan sonra).",
    in_past: "Geçmişte kalan bir blok eklenemez.",
    kind_invalid: "Geçersiz blok türü.",
    reason_required: "Sebep girin.",
    too_long: "Blok en fazla 1 yıl olabilir.",
    occupied: "Bu tarihlerde odada rezervasyon var. Önce misafiri başka odaya taşıyın.",
    overlap: "Bu tarihlerde oda için zaten bir blok var.",
    saveFailed: "Blok kaydedilemedi.",
    unavailable: "Blok tablosu yok — 20260924130000_room_blocks.sql migration'ını uygulayın.",
  },
};

const de: Strings = {
  title: "Außer-Betrieb-Sperren",
  hint: "Das Zimmer ist im Zeitraum für Verkauf und Zuweisung gesperrt (Enddatum exklusiv). OOO-Sperren zählen auch nicht zur Auslastung und zum Online-Verkauf.",
  room: "Zimmer",
  from: "Von",
  to: "Bis (exklusiv)",
  kind: "Art",
  kinds: { out_of_order: "Außer Betrieb (OOO)", out_of_service: "Außer Dienst (OOS)" },
  reason: "Grund",
  reasonPlaceholder: "z. B. Badrenovierung",
  add: "Sperre anlegen",
  release: "Aufheben",
  releaseConfirm: "Sperre aufheben und Zimmer wieder verkaufen?",
  empty: "Keine aktiven oder geplanten Sperren.",
  activeNow: "Aktuell",
  upcoming: "Geplant",
  created: "Sperre angelegt.",
  released: "Sperre aufgehoben.",
  unavailable: "Tabelle fehlt — Migration 20260924130000_room_blocks.sql ausführen.",
  errors: {
    room_required: "Zimmer wählen.",
    dates_invalid: "Gültigen Zeitraum eingeben (Ende nach Beginn).",
    in_past: "Eine vergangene Sperre kann nicht angelegt werden.",
    kind_invalid: "Ungültige Art.",
    reason_required: "Grund eingeben.",
    too_long: "Eine Sperre darf höchstens 1 Jahr dauern.",
    occupied: "Im Zeitraum ist das Zimmer reserviert. Gast zuerst umziehen.",
    overlap: "Für diesen Zeitraum besteht bereits eine Sperre.",
    saveFailed: "Sperre konnte nicht gespeichert werden.",
    unavailable: "Tabelle fehlt — Migration 20260924130000_room_blocks.sql ausführen.",
  },
};

const en: Strings = {
  title: "Out-of-order blocks",
  hint: "The room is closed for sale and assignment in the period (end date exclusive). Out-of-order blocks are also removed from occupancy and online sales.",
  room: "Room",
  from: "From",
  to: "To (exclusive)",
  kind: "Kind",
  kinds: { out_of_order: "Out of order (OOO)", out_of_service: "Out of service (OOS)" },
  reason: "Reason",
  reasonPlaceholder: "e.g. bathroom renovation",
  add: "Add block",
  release: "Release",
  releaseConfirm: "Release the block and sell the room again?",
  empty: "No active or planned blocks.",
  activeNow: "Now",
  upcoming: "Planned",
  created: "Block added.",
  released: "Block released.",
  unavailable: "Table missing — apply migration 20260924130000_room_blocks.sql.",
  errors: {
    room_required: "Select a room.",
    dates_invalid: "Enter a valid period (end after start).",
    in_past: "A block entirely in the past cannot be added.",
    kind_invalid: "Invalid kind.",
    reason_required: "Enter a reason.",
    too_long: "A block can last at most 1 year.",
    occupied: "The room is booked in this period. Move the guest first.",
    overlap: "The room already has a block in this period.",
    saveFailed: "The block could not be saved.",
    unavailable: "Table missing — apply migration 20260924130000_room_blocks.sql.",
  },
};

export const roomBlockStrings: Record<AppLanguage, Strings> = { tr, de, en };
