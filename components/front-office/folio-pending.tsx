"use client";

import { createContext, useContext, useOptimistic } from "react";
import { formatMoneyCents } from "@/lib/invoices/money";

export type PendingFolioEntry = {
  key: string;
  description: string;
  amountCents: number | null; // null when the client cannot parse the amount
  postingDate: string;
};

type PendingFolioContextValue = {
  pending: PendingFolioEntry[];
  addPending: (entry: PendingFolioEntry) => void;
};

const PendingFolioContext = createContext<PendingFolioContextValue | null>(null);

/**
 * Optimistic add hook for the folio posting forms. Returns null outside the
 * provider so the forms keep working unchanged wherever the pending strip is
 * not rendered.
 */
export function usePendingFolio() {
  return useContext(PendingFolioContext);
}

/**
 * Optimistic layer for folio postings (charges/corrections only — payments
 * stay confirmation-first by design). Forms inside `children` call
 * `usePendingFolio().addPending(...)` at the start of their form action; the
 * row shows instantly in <PendingFolioRows/> and React reverts the optimistic
 * state automatically when the server action finishes, at which point the
 * refreshed ledger contains the real row (or the URL carries the error banner).
 */
export function PendingFolioProvider({ children }: { children: React.ReactNode }) {
  const [pending, addPending] = useOptimistic<PendingFolioEntry[], PendingFolioEntry>(
    [],
    (rows, row) => [...rows, row],
  );
  return (
    <PendingFolioContext.Provider value={{ pending, addPending }}>
      {children}
    </PendingFolioContext.Provider>
  );
}

/** Renders the in-flight postings directly above the ledger. */
export function PendingFolioRows({ currency, label }: { currency: string; label: string }) {
  const ctx = useContext(PendingFolioContext);
  if (!ctx || ctx.pending.length === 0) return null;
  return (
    <div className="space-y-1" role="status" aria-live="polite">
      {ctx.pending.map((entry) => (
        <div
          key={entry.key}
          className="flex animate-pulse items-center justify-between gap-3 rounded-xl border border-dashed bg-muted/50 px-3 py-2 text-sm"
        >
          <span className="flex min-w-0 items-center gap-2">
            <span className="text-xs tabular-nums text-muted-foreground">{entry.postingDate}</span>
            <span className="truncate">{entry.description}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="tabular-nums">
              {entry.amountCents != null ? formatMoneyCents(entry.amountCents, currency) : "…"}
            </span>
            <span className="text-xs font-medium text-muted-foreground">{label}</span>
          </span>
        </div>
      ))}
    </div>
  );
}
