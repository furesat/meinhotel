"use client";

import { useState } from "react";

/** The map provider sees the visitor's IP address, so nothing is requested before the click. */
export function ClickToLoadMap({ src, title, address, buttonLabel, note }: { src: string; title: string; address: string; buttonLabel: string; note: string }) {
  const [open, setOpen] = useState(false);
  if (open) return <iframe title={title} referrerPolicy="strict-origin-when-cross-origin" className="h-full min-h-[320px] w-full" src={src} />;
  return (
    <div className="flex h-full min-h-[320px] flex-col items-center justify-center gap-4 bg-[var(--w-surface)] p-8 text-center">
      <p className="text-base text-slate-700">{address}</p>
      <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-12 items-center justify-center rounded-full border border-slate-400 bg-white px-6 text-sm font-semibold text-slate-800 transition hover:border-slate-600">
        {buttonLabel}
      </button>
      <p className="max-w-xs text-xs text-slate-600">{note}</p>
    </div>
  );
}
