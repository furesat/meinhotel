"use client";

// Shared cancellation / no-show reason dialog. Mounted ONCE at the app shell so
// every reservation surface (Reception calendar, Reservations Center, room rack,
// reservation detail) opens the SAME dialog through the command runtime's
// `openStatusDialog`. It collects the reason + optional note + explicit
// confirmation and submits through the hardened `changeReservationStatus`
// transition, so a reservation is never silently cancelled without a reason
// when the hotel policy requires one (the database still enforces PT424).

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useTransition,
} from "react";
import { useRouter } from "next/navigation";
import {
  loadCancellationReasons,
  type CancellationReasonOption,
} from "@/server/actions/cancellation";
import { changeReservationStatus, reopenReservation } from "@/server/actions/reservations";
import { REOPEN_LABELS, type ReopenAction } from "@/lib/front-office/reservation-reopen";
import type { StatusDialogTarget } from "@/lib/front-office/reservation-commands";

type TargetStatus = StatusDialogTarget;

function isReopen(target: TargetStatus): target is ReopenAction {
  return target === "reinstate" || target === "undo_check_in" || target === "undo_check_out";
}

type OpenArgs = { reservationId: string; targetStatus: TargetStatus; onDone?: () => void };

type DialogApi = { openStatusDialog: (args: OpenArgs) => void };

const StatusTransitionContext = createContext<DialogApi | null>(null);

/** Command runtimes read this to wire `openStatusDialog`. When no provider is
 *  mounted the dialog is unavailable — we deliberately DO NOTHING rather than
 *  cancel without a reason (fail-safe). */
export function useStatusTransitionDialog(): DialogApi {
  const ctx = useContext(StatusTransitionContext);
  return ctx ?? { openStatusDialog: () => {} };
}

const LABEL: Record<TargetStatus, { title: string; verb: string }> = {
  cancelled: { title: "Rezervasyonu iptal et", verb: "İptal et" },
  no_show: { title: "No-show işaretle", verb: "No-show işaretle" },
  reinstate: REOPEN_LABELS.reinstate,
  undo_check_in: REOPEN_LABELS.undo_check_in,
  undo_check_out: REOPEN_LABELS.undo_check_out,
};

function reasonsFor(status: TargetStatus, reasons: CancellationReasonOption[]): CancellationReasonOption[] {
  const typed =
    status === "no_show"
      ? reasons.filter((r) => r.reason_type === "no_show" || r.reason_type === "other")
      : reasons.filter((r) => r.reason_type === "cancellation" || r.reason_type === "other");
  return typed.length ? typed : reasons;
}

export function StatusTransitionDialogProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [args, setArgs] = useState<OpenArgs | null>(null);
  const [reasons, setReasons] = useState<CancellationReasonOption[]>([]);
  const [reasonRequired, setReasonRequired] = useState(false);
  const [reasonId, setReasonId] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const openStatusDialog = useCallback((next: OpenArgs) => {
    setArgs(next);
    setReasonId("");
    setNote("");
    setError(null);
    setOpen(true);
  }, []);

  // Load the hotel's active reasons + required-policy each time the dialog opens.
  useEffect(() => {
    if (!open || !args || isReopen(args.targetStatus)) return;
    let cancelled = false;
    loadCancellationReasons()
      .then((result) => {
        if (cancelled) return;
        setReasons(result.reasons);
        setReasonRequired(result.reasonRequired);
      })
      .catch(() => {
        if (!cancelled) {
          setReasons([]);
          setReasonRequired(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, args]);

  const api = useMemo<DialogApi>(() => ({ openStatusDialog }), [openStatusDialog]);

  const target = args?.targetStatus ?? "cancelled";
  const options = useMemo(() => reasonsFor(target, reasons), [target, reasons]);
  const mustPickReason = reasonRequired && options.length > 0;

  function close() {
    setOpen(false);
    setArgs(null);
  }

  function submit() {
    if (!args) return;
    const current = args;
    const reopenAction = current.targetStatus;
    if (isReopen(reopenAction)) {
      // Lifecycle corrections: a written reason is mandatory (audit trail).
      if (!note.trim()) {
        setError("Bir açıklama / neden yazın.");
        return;
      }
      setError(null);
      startTransition(async () => {
        try {
          const result = await reopenReservation({ id: current.reservationId, action: reopenAction, reason: note.trim() });
          if (!result.ok) {
            setError(result.error);
            return;
          }
          current.onDone?.();
          router.refresh();
          close();
          if (result.roomReleased) window.alert("Oda bu arada dolduğu için rezervasyon odasız aktif edildi. Yeni oda atayın.");
        } catch {
          setError("İşlem tamamlanamadı. Tekrar deneyin.");
        }
      });
      return;
    }
    if (mustPickReason && !reasonId) {
      setError("İptal nedeni seçilmesi gerekiyor.");
      return;
    }
    setError(null);
    const formData = new FormData();
    formData.set("id", args.reservationId);
    formData.set("status", args.targetStatus);
    if (reasonId) formData.set("cancel_reason_id", reasonId);
    if (note.trim()) formData.set("cancel_note", note.trim());
    startTransition(async () => {
      try {
        await changeReservationStatus(formData);
        args.onDone?.();
        router.refresh();
        close();
      } catch (err) {
        const message = err instanceof Error ? err.message : "";
        if (/cancel_reason_required|PT424/i.test(message)) {
          setError("İptal nedeni seçilmesi gerekiyor.");
        } else {
          setError("İşlem tamamlanamadı. Tekrar deneyin.");
        }
      }
    });
  }

  return (
    <StatusTransitionContext.Provider value={api}>
      {children}
      {open && args ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={LABEL[target].title}
          className="fixed inset-0 z-[200] flex items-center justify-center bg-black/40 p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !pending) close();
          }}
        >
          <div className="w-full max-w-sm rounded-2xl bg-[var(--pms-surface)] p-5 shadow-2xl">
            <h2 className="text-sm font-bold text-[var(--pms-text)]">{LABEL[target].title}</h2>
            <p className="mt-1 text-[12px] text-[var(--pms-text-dim)]">
              {isReopen(target)
                ? REOPEN_LABELS[target].body
                : target === "cancelled"
                  ? "Rezervasyon iptal edilecek."
                  : "Rezervasyon no-show olarak işaretlenecek."}
            </p>

            {!isReopen(target) && options.length ? (
              <label className="mt-4 block">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--pms-text-faint)]">
                  Neden{mustPickReason ? " *" : ""}
                </span>
                <select
                  value={reasonId}
                  onChange={(e) => {
                    setReasonId(e.target.value);
                    setError(null);
                  }}
                  className="mt-1 w-full rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card)] px-2.5 py-2 text-[13px] text-[var(--pms-text)]"
                >
                  <option value="">{mustPickReason ? "Neden seçin…" : "Neden seçin (opsiyonel)…"}</option>
                  {options.map((reason) => (
                    <option key={reason.id} value={reason.id}>
                      {reason.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}

            <label className="mt-3 block">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-[var(--pms-text-faint)]">
                {isReopen(target) ? "Neden *" : "Açıklama"}
              </span>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                placeholder={isReopen(target) ? "Örn. yanlış rezervasyon iptal edildi" : "Opsiyonel açıklama"}
                className="mt-1 w-full resize-none rounded-lg border border-[var(--pms-border)] bg-[var(--pms-card)] px-2.5 py-2 text-[13px] text-[var(--pms-text)]"
              />
            </label>

            {error ? (
              <p className="mt-3 text-[12px] font-medium text-[var(--pms-red)]">{error}</p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={close}
                disabled={pending}
                className="rounded-lg px-3 py-2 text-[13px] text-[var(--pms-text-dim)] hover:bg-[var(--pms-card)] disabled:opacity-50"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={submit}
                disabled={pending}
                className={`rounded-lg px-3 py-2 text-[13px] font-semibold text-white disabled:opacity-60 ${isReopen(target) ? "bg-[var(--pms-accent)]" : "bg-[var(--pms-red)]"}`}
              >
                {pending ? "İşleniyor…" : LABEL[target].verb}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </StatusTransitionContext.Provider>
  );
}
