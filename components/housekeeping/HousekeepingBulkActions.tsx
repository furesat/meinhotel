"use client";

import { Button } from "@/components/ui/button";
import { housekeepingStatusOrder, type HkLabels } from "@/lib/housekeeping/status";
import type { HousekeepingStatus } from "@/types/domain";

export function HousekeepingBulkActions({ count, labels, pending, onApply, onClear }: {
  count: number;
  labels: HkLabels;
  pending: boolean;
  onApply: (status: HousekeepingStatus) => void;
  onClear: () => void;
}) {
  if (count === 0) return null;
  return (
    <div className="sticky bottom-3 z-20 mx-auto flex w-full max-w-3xl flex-wrap items-center gap-2 rounded-2xl border border-neutral-800/80 bg-neutral-900/95 px-3 py-2.5 text-white shadow-xl">
      <span className="text-sm font-semibold">{count} {labels.selected}</span>
      <div className="flex flex-1 flex-wrap justify-end gap-2">
        {housekeepingStatusOrder.map((status) => (
          <Button
            key={status}
            type="button"
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => {
              if (status === "out_of_order" && !window.confirm(labels.bulkConfirmOOO)) return;
              onApply(status);
            }}
          >
            {labels.statuses[status]}
          </Button>
        ))}
        <Button type="button" size="sm" variant="ghost" className="text-white hover:bg-white/10" disabled={pending} onClick={onClear}>{labels.clearSelection}</Button>
      </div>
    </div>
  );
}
