// Lifecycle corrections — reinstate a cancelled / no-show booking, undo a
// check-in, undo a check-out. The database (reopen_pms_reservation) is the
// authority on every rule; this pure module only decides when the command is
// worth OFFERING and turns the typed failure into a desk-readable message.

import type { PmsErrorCode, ReopenAction } from "@/lib/reservations/transactions";

export type { ReopenAction };

type Stay = { status: string; checkIn: string; checkOut: string };

/** Target status of each correction (mirrors the RPC). */
export const REOPEN_TARGET: Record<ReopenAction, string> = {
  reinstate: "confirmed",
  undo_check_in: "confirmed",
  undo_check_out: "checked_in",
};

/**
 * Offer the correction only where it can succeed. `today` empty/unknown never
 * hides a command — the server stays authoritative.
 */
export function canOfferReopen(action: ReopenAction, stay: Stay, today: string): boolean {
  switch (action) {
    case "reinstate":
      return (stay.status === "cancelled" || stay.status === "no_show") && (!today || stay.checkOut > today);
    case "undo_check_in":
      return stay.status === "checked_in";
    case "undo_check_out":
      // Only a departure that is (or would have been) today or later can reopen.
      return stay.status === "checked_out" && (!today || stay.checkOut >= today);
  }
}

export const REOPEN_LABELS: Record<ReopenAction, { title: string; verb: string; body: string }> = {
  reinstate: {
    title: "Rezervasyonu geri al (yeniden aktif et)",
    verb: "Yeniden aktif et",
    body: "İptal / no-show kaldırılır ve rezervasyon tekrar onaylı olur. Oda bu arada satıldıysa rezervasyon odasız kalır, yeniden oda atayın.",
  },
  undo_check_in: {
    title: "Check-in'i geri al",
    verb: "Check-in'i geri al",
    body: "Yanlış yapılan check-in geri alınır, rezervasyon tekrar 'beklenen giriş' olur. Yalnızca check-in günü ve gecelik ücret işlenmeden yapılabilir.",
  },
  undo_check_out: {
    title: "Check-out'u geri al",
    verb: "Check-out'u geri al",
    body: "Misafir tekrar konaklayan olur ve folyo açılır. Yalnızca check-out günü, kesilmiş fatura ve folyo kilidi yokken yapılabilir.",
  },
};

const DETAIL_MESSAGES: Record<string, string> = {
  reinstate_status: "Yalnızca iptal veya no-show rezervasyonlar geri alınabilir.",
  reinstate_past: "Konaklama tarihi geçmiş bir rezervasyon geri alınamaz. Yeni rezervasyon açın.",
  undo_check_in_status: "Rezervasyon konaklamada değil.",
  undo_check_in_day: "Check-in yalnızca yapıldığı gün geri alınabilir.",
  undo_check_in_posted: "Gecelik oda ücreti folyoya işlenmiş; önce düzeltme kaydı yapın.",
  undo_check_out_status: "Rezervasyon çıkış yapmış değil.",
  undo_check_out_day: "Check-out yalnızca yapıldığı gün geri alınabilir.",
  undo_check_out_locked: "Folyo kilitli. Önce folyo kilidini açın.",
  undo_check_out_invoiced: "Bu konaklama için kesilmiş fatura var. Önce faturayı iptal edin.",
};

/** Turkish desk message for a failed correction. */
export function reopenErrorMessage(code: PmsErrorCode | "permission_denied", detail?: string): string {
  if (code === "invalid_transition" && detail && DETAIL_MESSAGES[detail]) return DETAIL_MESSAGES[detail];
  switch (code) {
    case "reopen_reason_required":
      return "Bir açıklama / neden yazın.";
    case "room_unavailable":
      return "Oda bu tarihler için artık dolu veya bloklu. Önce başka odaya taşıyın.";
    case "room_required":
      return "Rezervasyonun odası yok.";
    case "registration_locked":
      return "Tamamlanmış kayıt kartı nedeniyle işlem yapılamıyor.";
    case "forbidden":
    case "permission_denied":
      return "Bu işlem için yetkiniz yok.";
    case "migration_unavailable":
      return "Veritabanı güncellemesi eksik: 20260925120000_reservation_reopen.sql migration'ını uygulayın.";
    case "not_found":
      return "Rezervasyon bulunamadı.";
    default:
      return "İşlem tamamlanamadı. Tekrar deneyin.";
  }
}
