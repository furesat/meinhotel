"use client";

// Shared renderer + runtime for the reservation-command registry. Reception bar
// menus, Reservations row menus, the row "more" menu and the toolbar all render
// THIS component (or execute through THIS runtime) — no surface re-implements
// status/navigation/financial rules.

import { useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { useAppLanguage } from "@/components/i18n/language-context";
import {
  reservationCommandConfirmation,
  reservationCommandGroupLabel,
  reservationCommandMisc,
  reservationCommandReason,
  reservationCommandText,
} from "@/lib/front-office/reservation-command-i18n";
import {
  bulkCheckInReservations,
  bulkMarkRoomsCleanForReservations,
  changeReservationStatus,
  assignRoomAuto,
  clearRoomAssignment,
  deleteReservation,
  lockFolio,
  unlockFolio,
} from "@/server/actions/reservations";
import { createInvoiceFromReservation } from "@/server/actions/invoices";
import { buildCsvContent } from "@/lib/front-office/csv";
import { translateActionMessage } from "@/lib/messages/action-messages";
import { useStatusTransitionDialog } from "@/components/front-office/status-transition-dialog";
import {
  commandsForContext,
  type ReservationCommand,
  type ReservationCommandContext,
  type ReservationCommandResult,
  type ReservationCommandRuntime,
  type ResolvedReservationCommand,
} from "@/lib/front-office/reservation-commands";

function isNextRedirect(error: unknown): boolean {
  return (
    typeof (error as { digest?: string })?.digest === "string" &&
    ((error as { digest: string }).digest.startsWith("NEXT_REDIRECT") ||
      (error as { digest: string }).digest.startsWith("NEXT_NOT_FOUND"))
  );
}

async function callFormAction(
  action: (formData: FormData) => Promise<void>,
  fields: Record<string, string>,
): Promise<ReservationCommandResult> {
  const formData = new FormData();
  for (const [key, value] of Object.entries(fields)) formData.set(key, value);
  try {
    await action(formData);
    return { ok: true };
  } catch (error) {
    if (isNextRedirect(error)) throw error; // let Next perform the navigation
    console.error("pms:reservation-command-failed", error);
    return { ok: false, message: "İşlem tamamlanamadı. Tekrar deneyin." };
  }
}

export type CommandCsvRow = {
  id: string;
  guest: string;
  roomNumber: string | null;
  checkIn: string;
  checkOut: string;
  nights?: number;
  status: string;
  channel?: string;
  balanceCents?: number;
};

/** Build the runtime once per surface. `resolveCsvRows` supplies row data for
 *  the CSV export; `onDone` runs after any mutating command (refresh + toast). */
export function useReservationCommandRuntime(options: {
  onResult?: (result: ReservationCommandResult) => void;
  onMutated?: () => void;
  resolveCsvRows?: (ids: string[]) => CommandCsvRow[];
}): ReservationCommandRuntime {
  const router = useRouter();
  const { openStatusDialog } = useStatusTransitionDialog();
  const language = useAppLanguage();
  const optionsRef = useRef(options);
  optionsRef.current = options;
  const dialogRef = useRef(openStatusDialog);
  dialogRef.current = openStatusDialog;
  return useMemo<ReservationCommandRuntime>(() => {
    const mutated = () => optionsRef.current.onMutated?.();
    return {
      navigate: (url) => router.push(url),
      openInNewTab: (url) => window.open(url, "_blank", "noopener,noreferrer"),
      copyText: async (text) => {
        try {
          await navigator.clipboard.writeText(text);
        } catch {
          /* clipboard denied — non-fatal */
        }
      },
      changeStatus: async (reservationId, status) => {
        const result = await callFormAction(changeReservationStatus, { id: reservationId, status });
        mutated();
        return result;
      },
      openStatusDialog: (reservationId, targetStatus) => {
        // Cancellation / no-show go through the shared reason dialog, which
        // submits the hardened transition itself and refreshes on success.
        dialogRef.current({ reservationId, targetStatus, onDone: () => optionsRef.current.onMutated?.() });
      },
      bulkCheckIn: async (reservationIds) => {
        const result = await bulkCheckInReservations(reservationIds);
        mutated();
        return result;
      },
      bulkMarkRoomsClean: async (reservationIds) => {
        const result = await bulkMarkRoomsCleanForReservations(reservationIds);
        mutated();
        return result;
      },
      assignRoomAuto: async (reservationId) => {
        const result = await callFormAction(assignRoomAuto, { id: reservationId });
        mutated();
        return result;
      },
      clearRoom: async (reservationId) => {
        const result = await callFormAction(clearRoomAssignment, { id: reservationId });
        mutated();
        return result;
      },
      setFolioLocked: async (reservationId, locked) => {
        const result = await callFormAction(locked ? lockFolio : unlockFolio, { id: reservationId });
        mutated();
        return result;
      },
      createInvoice: async (reservationId) => {
        const result = await callFormAction(createInvoiceFromReservation, {
          reservation_id: reservationId,
        });
        mutated();
        return result;
      },
      deleteReservation: async (reservationId) => {
        // Erroneous-record hard delete requires the operator to type an EXACT,
        // reservation-specific phrase — no default is ever sent to the server.
        const expected = `SIL ${reservationId.slice(0, 8).toUpperCase()}`;
        const typed = window.prompt(
          `${reservationCommandMisc(language).deletePrompt}\n\n${expected}`,
        );
        if (typed !== expected) {
          return { ok: false, message: "Silme onayı hatalı. İşlem iptal edildi." };
        }
        const result = await callFormAction(deleteReservation, { id: reservationId, confirmation: typed });
        mutated();
        return result;
      },
      exportCsv: (reservationIds) => {
        const rows = optionsRef.current.resolveCsvRows?.(reservationIds) ?? [];
        // Every cell goes through the shared sanitizer: formula-leading values
        // (=,+,-,@) are neutralized and delimiters/quotes/newlines escaped.
        const content = buildCsvContent(
          reservationCommandMisc(language).csvColumns,
          rows.map((row) => [
            row.id,
            row.guest,
            row.roomNumber ?? "",
            row.checkIn,
            row.checkOut,
            row.nights ?? "",
            row.status,
            row.channel ?? "",
            row.balanceCents ?? "",
          ]),
        );
        try {
          const blob = new Blob(["﻿" + content], { type: "text/csv;charset=utf-8;" });
          const url = URL.createObjectURL(blob);
          const anchor = document.createElement("a");
          anchor.href = url;
          anchor.download = reservationCommandMisc(language).csvFile;
          document.body.appendChild(anchor);
          anchor.click();
          anchor.remove();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch {
          /* download blocked — non-fatal */
        }
      },
    };
  }, [router, language]);
}

/** Confirmation + execution wrapper shared by menus, toolbar and shortcuts. */
export async function runReservationCommand(
  command: ReservationCommand,
  ctx: ReservationCommandContext,
  runtime: ReservationCommandRuntime,
  onResult?: (result: ReservationCommandResult) => void,
  language: "de" | "tr" | "en" = "tr",
): Promise<void> {
  const confirmation = reservationCommandConfirmation(language, command.id, command.confirmation);
  if (confirmation) {
    const ok = window.confirm(`${confirmation.title}\n\n${confirmation.message}`);
    if (!ok) return;
  }
  try {
    const result = await command.execute(ctx, runtime);
    onResult?.(result.message ? { ...result, message: translateActionMessage(result.message, language) } : result);
  } catch (error) {
    if (isNextRedirect(error)) throw error;
    console.error("pms:reservation-command-crashed", { command: command.id, error });
    onResult?.({ ok: false, message: translateActionMessage("İşlem tamamlanamadı. Tekrar deneyin.", language) });
  }
}

/**
 * Grouped, keyboard-navigable command list. Rendered inside any positioning
 * shell (desktop popup, mobile bottom sheet). Arrow keys move, Enter/Space
 * executes, disabled items show their reason as secondary text.
 */
export function ReservationCommandList({
  ctx,
  runtime,
  onAction,
  onResult,
  dense = false,
}: {
  ctx: ReservationCommandContext;
  runtime: ReservationCommandRuntime;
  onAction?: () => void;
  onResult?: (result: ReservationCommandResult) => void;
  dense?: boolean;
}) {
  const language = useAppLanguage();
  const misc = reservationCommandMisc(language);
  const resolved = useMemo(() => commandsForContext(ctx), [ctx]);
  const listRef = useRef<HTMLDivElement>(null);

  function focusSibling(delta: number) {
    const items = Array.from(
      listRef.current?.querySelectorAll<HTMLButtonElement>("button[data-command]") ?? [],
    );
    if (!items.length) return;
    const active = document.activeElement as HTMLButtonElement | null;
    const index = items.indexOf(active as HTMLButtonElement);
    const next = index < 0 ? (delta > 0 ? 0 : items.length - 1) : (index + delta + items.length) % items.length;
    items[next]?.focus();
  }

  let previousGroup: string | null = null;
  return (
    <div
      ref={listRef}
      role="menu"
      onKeyDown={(event) => {
        if (event.key === "ArrowDown") {
          event.preventDefault();
          focusSibling(1);
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          focusSibling(-1);
        }
      }}
    >
      {resolved.map((entry: ResolvedReservationCommand) => {
        const { command, enabled, disabledReason } = entry;
        const localizedReason = reservationCommandReason(language, disabledReason);
        const text = reservationCommandText(language, command.id, {
          label: command.label,
          shortLabel: command.shortLabel,
        });
        const showSeparator = previousGroup !== null && previousGroup !== command.group;
        const showGroupLabel = previousGroup !== command.group;
        previousGroup = command.group;
        return (
          <div key={command.id}>
            {showSeparator ? <hr className="my-1 border-[var(--pms-border)]" /> : null}
            {showGroupLabel && !dense ? (
              <div className="px-3 pb-0.5 pt-1 text-[10px] font-bold uppercase tracking-wider text-[var(--pms-text-faint)]">
                {reservationCommandGroupLabel(language, command.group)}
              </div>
            ) : null}
            <button
              type="button"
              role="menuitem"
              data-command={command.id}
              disabled={!enabled}
              aria-disabled={!enabled}
              title={localizedReason ?? undefined}
              onClick={() => {
                if (!enabled) return;
                onAction?.();
                void runReservationCommand(command, ctx, runtime, onResult, language);
              }}
              className="flex w-full items-start gap-2.5 rounded-lg px-3 py-2 text-left text-[12.5px] hover:bg-[var(--pms-card)] focus:bg-[var(--pms-card)] focus:outline-none disabled:cursor-not-allowed"
              style={{
                color: !enabled
                  ? "var(--pms-text-faint)"
                  : command.destructive
                    ? "var(--pms-red)"
                    : "var(--pms-text)",
              }}
            >
              <span
                aria-hidden
                className="w-4 shrink-0 text-center"
                style={{ color: command.destructive ? "var(--pms-red)" : "var(--pms-text-dim)" }}
              >
                {command.glyph}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">{text.label}</span>
                {!enabled && localizedReason ? (
                  <span className="block text-[11px] leading-snug text-[var(--pms-text-faint)]">
                    {localizedReason}
                  </span>
                ) : null}
              </span>
              {command.shortcut ? (
                <span className="shrink-0 rounded border border-[var(--pms-border)] px-1 text-[10px] text-[var(--pms-text-faint)]">
                  {command.shortcut}
                </span>
              ) : null}
            </button>
          </div>
        );
      })}
      {!resolved.length ? (
        <div className="px-3 py-2 text-xs text-[var(--pms-text-dim)]">{misc.noActions}</div>
      ) : null}
    </div>
  );
}
