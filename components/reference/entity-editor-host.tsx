"use client";

// Portal dialog that hosts a contextual entity editor ABOVE the parent form.
//
// Why a portal and not navigation: the whole point of the contextual pattern is
// that the reservation/payment/invoice form stays mounted with every unsaved
// value intact while a child record is created or edited. Rendering into
// document.body keeps this editor out of the parent form's DOM subtree, so a
// stray Enter or submit here can never post the parent form.
//
// Accessibility: role="dialog" aria-modal, focus moves in on open and returns to
// the originating control on close, Tab is trapped, and Escape closes THIS
// editor first (stopPropagation) so a nested reservation dialog stays open.

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { X } from "@/components/ui/icons";

const WIDTHS = {
  simple: "sm:max-w-md",
  medium: "sm:max-w-lg",
  sheet: "sm:max-w-xl",
} as const;

const FOCUSABLE =
  'a[href],button:not([disabled]),textarea:not([disabled]),input:not([disabled]),select:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function EntityEditorHost({
  title,
  subtitle,
  closeLabel,
  onClose,
  size = "simple",
  children,
}: {
  title: string;
  subtitle?: string;
  closeLabel: string;
  onClose: () => void;
  size?: keyof typeof WIDTHS;
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    // Remember what had focus so we can restore it when the editor closes.
    returnFocusRef.current = (document.activeElement as HTMLElement) ?? null;
    const node = dialogRef.current;
    const first = node?.querySelector<HTMLElement>(FOCUSABLE);
    (first ?? node)?.focus();
    return () => {
      returnFocusRef.current?.focus?.();
    };
  }, []);

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation(); // close THIS editor, not the parent dialog
      event.preventDefault();
      onClose();
      return;
    }
    if (event.key === "Tab") {
      const node = dialogRef.current;
      if (!node) return;
      const focusable = Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
        (element) => element.offsetParent !== null || element === document.activeElement,
      );
      if (focusable.length === 0) return;
      const firstFocusable = focusable[0];
      const lastFocusable = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === firstFocusable) {
        event.preventDefault();
        lastFocusable.focus();
      } else if (!event.shiftKey && document.activeElement === lastFocusable) {
        event.preventDefault();
        firstFocusable.focus();
      }
    }
  }

  if (typeof document === "undefined") return null;

  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-stretch justify-center overflow-y-auto overscroll-contain sm:items-start sm:p-4">
      <button
        type="button"
        aria-label={closeLabel}
        onClick={onClose}
        className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={cn(
          "relative z-10 flex min-h-full w-full flex-col border-[var(--pms-border)] bg-[var(--pms-panel)] text-[var(--pms-text)] shadow-2xl outline-none sm:my-2 sm:min-h-0 sm:rounded-2xl sm:border",
          WIDTHS[size],
        )}
      >
        <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-[var(--pms-border)] bg-[var(--pms-panel)] px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:rounded-t-2xl">
          <div className="min-w-0">
            <h2 className="truncate text-base font-bold">{title}</h2>
            {subtitle ? <p className="truncate text-xs text-[var(--pms-text-dim)]">{subtitle}</p> : null}
          </div>
          <button
            type="button"
            aria-label={closeLabel}
            onClick={onClose}
            className="shrink-0 rounded-xl border border-[var(--pms-border)] p-2 text-[var(--pms-text-dim)] hover:bg-[var(--pms-card)]"
          >
            <X size={16} />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
