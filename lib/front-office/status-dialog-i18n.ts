import type { AppLanguage } from "@/lib/i18n";
import type { StatusDialogTarget } from "@/lib/front-office/reservation-commands";

type Copy = { title: string; verb: string; body: string };
type StatusDialogStrings = {
  targets: Record<StatusDialogTarget, Copy>;
  reason: string;
  pickReason: string;
  pickReasonOptional: string;
  note: string;
  noteOptional: string;
  reopenExample: string;
  back: string;
  working: string;
  reasonMissing: string;
  noteMissing: string;
  failed: string;
  roomReleased: string;
};

const de: StatusDialogStrings = {
  targets: {
    cancelled: { title: "Reservierung stornieren", verb: "Stornieren", body: "Die Reservierung wird storniert." },
    no_show: { title: "Als No-Show markieren", verb: "Als No-Show markieren", body: "Die Reservierung wird als No-Show markiert." },
    reinstate: { title: "Reservierung wieder aktivieren", verb: "Wieder aktivieren", body: "Storno oder No-Show wird aufgehoben, die Reservierung ist wieder bestätigt. Ist das Zimmer inzwischen vergeben, bleibt sie ohne Zimmer und Sie weisen ein neues zu." },
    undo_check_in: { title: "Check-in zurücknehmen", verb: "Check-in zurücknehmen", body: "Die Reservierung wird wieder zur erwarteten Anreise. Das geht nur am Tag des Check-ins und bevor die Nächtigung gebucht ist." },
    undo_check_out: { title: "Check-out zurücknehmen", verb: "Check-out zurücknehmen", body: "Der Gast ist wieder im Haus und das Folio wird geöffnet. Das geht nur am Tag des Check-outs, ohne ausgestellte Rechnung und ohne Foliosperre." },
  },
  reason: "Grund",
  pickReason: "Grund wählen…",
  pickReasonOptional: "Grund wählen (optional)…",
  note: "Notiz",
  noteOptional: "Notiz (optional)",
  reopenExample: "Z. B. falsche Reservierung storniert",
  back: "Zurück",
  working: "Wird gespeichert…",
  reasonMissing: "Bitte einen Stornogrund wählen.",
  noteMissing: "Bitte einen Grund angeben.",
  failed: "Das hat nicht geklappt. Bitte erneut versuchen.",
  roomReleased: "Das Zimmer ist inzwischen vergeben. Die Reservierung ist wieder aktiv, aber ohne Zimmer. Bitte ein neues zuweisen.",
};

const en: StatusDialogStrings = {
  targets: {
    cancelled: { title: "Cancel reservation", verb: "Cancel reservation", body: "The reservation will be cancelled." },
    no_show: { title: "Mark as no-show", verb: "Mark as no-show", body: "The reservation will be marked as a no-show." },
    reinstate: { title: "Restore reservation", verb: "Restore", body: "The cancellation or no-show is undone and the reservation is confirmed again. If the room has been sold, it stays without a room until you assign one." },
    undo_check_in: { title: "Undo check-in", verb: "Undo check-in", body: "The reservation becomes an expected arrival again. Only possible on the day of check-in and before the night is posted." },
    undo_check_out: { title: "Undo check-out", verb: "Undo check-out", body: "The guest is in house again and the folio opens. Only possible on the day of check-out, without an issued invoice or a folio lock." },
  },
  reason: "Reason",
  pickReason: "Choose a reason…",
  pickReasonOptional: "Choose a reason (optional)…",
  note: "Note",
  noteOptional: "Note (optional)",
  reopenExample: "E.g. wrong reservation cancelled",
  back: "Back",
  working: "Saving…",
  reasonMissing: "Please choose a cancellation reason.",
  noteMissing: "Please give a reason.",
  failed: "That did not work. Please try again.",
  roomReleased: "The room has been taken in the meantime. The reservation is active again but has no room. Please assign a new one.",
};

const tr: StatusDialogStrings = {
  targets: {
    cancelled: { title: "Rezervasyonu iptal et", verb: "İptal et", body: "Rezervasyon iptal edilecek." },
    no_show: { title: "No-show işaretle", verb: "No-show işaretle", body: "Rezervasyon no-show olarak işaretlenecek." },
    reinstate: { title: "Rezervasyonu geri al (yeniden aktif et)", verb: "Yeniden aktif et", body: "İptal / no-show kaldırılır ve rezervasyon tekrar onaylı olur. Oda bu arada satıldıysa rezervasyon odasız kalır, yeniden oda atayın." },
    undo_check_in: { title: "Check-in'i geri al", verb: "Check-in'i geri al", body: "Yanlış yapılan check-in geri alınır, rezervasyon tekrar 'beklenen giriş' olur. Yalnızca check-in günü ve gecelik ücret işlenmeden yapılabilir." },
    undo_check_out: { title: "Check-out'u geri al", verb: "Check-out'u geri al", body: "Misafir tekrar konaklayan olur ve folyo açılır. Yalnızca check-out günü, kesilmiş fatura ve folyo kilidi yokken yapılabilir." },
  },
  reason: "Neden",
  pickReason: "Neden seçin…",
  pickReasonOptional: "Neden seçin (opsiyonel)…",
  note: "Açıklama",
  noteOptional: "Opsiyonel açıklama",
  reopenExample: "Örn. yanlış rezervasyon iptal edildi",
  back: "Vazgeç",
  working: "İşleniyor…",
  reasonMissing: "İptal nedeni seçilmesi gerekiyor.",
  noteMissing: "Bir açıklama / neden yazın.",
  failed: "İşlem tamamlanamadı. Tekrar deneyin.",
  roomReleased: "Oda bu arada dolduğu için rezervasyon odasız aktif edildi. Yeni oda atayın.",
};

const strings: Record<AppLanguage, StatusDialogStrings> = { de, en, tr };

export function getStatusDialogStrings(language: AppLanguage): StatusDialogStrings {
  return strings[language];
}
