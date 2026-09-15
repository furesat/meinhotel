"use client";

export function PrintButton({ label }: { label: string }) {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      className="inline-flex h-12 items-center justify-center rounded-full border border-slate-300 px-6 text-sm font-semibold uppercase tracking-[0.12em] text-slate-700 print:hidden"
    >
      {label}
    </button>
  );
}
