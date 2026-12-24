"use client";

import { useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";

const labels = { de: ["Kopieren", "Kopiert ✓"], en: ["Copy", "Copied ✓"], tr: ["Kopyala", "Kopyalandı ✓"] } as const;

/** Read-only URL field with a copy button (used for the booking-engine link). */
export function CopyField({ value }: { value: string }) {
  const [copyLabel, copiedLabel] = labels[useAppLanguage()];
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex w-full items-stretch gap-2">
      <input
        readOnly
        value={value}
        onFocus={(event) => event.currentTarget.select()}
        className="h-11 min-w-0 flex-1 rounded-xl border bg-muted/40 px-3 font-mono text-xs sm:text-sm"
      />
      <button
        type="button"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          } catch {
            // Clipboard may be blocked — the field is selectable as fallback.
          }
        }}
        className="shrink-0 rounded-xl border bg-white px-4 text-sm font-medium hover:bg-slate-50"
      >
        {copied ? copiedLabel : copyLabel}
      </button>
    </div>
  );
}
