"use client";

// Small reusable building blocks of the Bar POS terminal (dark/gold theme).

import { cn } from "@/lib/utils";
import { formatMoneyCents } from "@/lib/invoices/money";

export function posMoney(cents: number, currency: string, language: string): string {
  const locale = language === "tr" ? "tr-TR" : language === "en" ? "en-IE" : "de-AT";
  return formatMoneyCents(cents, currency, locale);
}

export function PosCard({
  className,
  children,
  glow,
}: {
  className?: string;
  children: React.ReactNode;
  glow?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-2xl border border-[var(--pos-border)] bg-[var(--pos-panel2)]/80 shadow-[0_10px_34px_rgba(0,0,0,0.35)]",
        glow && "border-[var(--pos-border-strong)] shadow-[0_0_0_1px_var(--pos-gold-soft),0_14px_40px_rgba(0,0,0,0.45)]",
        className,
      )}
    >
      {children}
    </div>
  );
}

export function PosSectionTitle({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-2">
      <h2 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[var(--pos-text-dim)]">{children}</h2>
      {right}
    </div>
  );
}

type PosButtonVariant = "gold" | "outline" | "ghost" | "danger" | "success";

const BUTTON_STYLES: Record<PosButtonVariant, string> = {
  gold: "bg-gradient-to-b from-[#e9c887] to-[#c99a4b] text-[#241a09] shadow-[0_10px_26px_rgba(212,162,78,0.28)] hover:from-[#f0d49b] hover:to-[#d3a558]",
  outline:
    "border border-[var(--pos-border-strong)] bg-[var(--pos-card)]/70 text-[var(--pos-text)] hover:border-[var(--pos-gold)] hover:bg-[var(--pos-card2)]",
  ghost: "text-[var(--pos-text-dim)] hover:bg-[var(--pos-card)] hover:text-[var(--pos-text)]",
  danger:
    "border border-[rgba(228,104,95,0.4)] bg-[rgba(228,104,95,0.12)] text-[#f0958e] hover:bg-[rgba(228,104,95,0.2)]",
  success:
    "border border-[rgba(79,206,141,0.4)] bg-[rgba(79,206,141,0.12)] text-[#7adfa9] hover:bg-[rgba(79,206,141,0.2)]",
};

export function PosButton({
  variant = "outline",
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: PosButtonVariant }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition active:scale-[0.985] disabled:pointer-events-none disabled:opacity-40",
        BUTTON_STYLES[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Selectable chip (modifier options, tabs, payment tiles use bigger variant). */
export function PosChip({
  active,
  className,
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex min-h-10 items-center justify-center rounded-xl border px-3.5 text-[13px] font-medium transition active:scale-[0.98]",
        active
          ? "border-[var(--pos-gold)] bg-[var(--pos-gold-soft)] text-[var(--pos-gold-strong)]"
          : "border-[var(--pos-border)] bg-[var(--pos-card)]/60 text-[var(--pos-text-dim)] hover:border-[var(--pos-border-strong)] hover:text-[var(--pos-text)]",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function PosBadge({
  tone = "gold",
  className,
  children,
}: {
  tone?: "gold" | "green" | "red" | "purple" | "amber" | "dim";
  className?: string;
  children: React.ReactNode;
}) {
  const tones: Record<string, string> = {
    gold: "bg-[var(--pos-gold-soft)] text-[var(--pos-gold-strong)]",
    green: "bg-[var(--pos-green-soft)] text-[var(--pos-green)]",
    red: "bg-[var(--pos-red-soft)] text-[var(--pos-red)]",
    purple: "bg-[var(--pos-purple-soft)] text-[var(--pos-purple)]",
    amber: "bg-[var(--pos-amber-soft)] text-[var(--pos-amber)]",
    dim: "bg-[var(--pos-card2)] text-[var(--pos-text-dim)]",
  };
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-semibold", tones[tone], className)}>
      {children}
    </span>
  );
}

export function PosDot({ tone }: { tone: "green" | "red" | "purple" | "amber" | "gold" | "dim" }) {
  const colors: Record<string, string> = {
    green: "var(--pos-green)",
    red: "var(--pos-red)",
    purple: "var(--pos-purple)",
    amber: "var(--pos-amber)",
    gold: "var(--pos-gold)",
    dim: "var(--pos-text-faint)",
  };
  return <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: colors[tone] }} />;
}

/** Gradient product tile "image": emoji glyph on a warm dark gradient. */
export function ProductGlyph({ icon, className }: { icon: string; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "flex items-center justify-center rounded-xl border border-[var(--pos-border)] bg-[radial-gradient(120%_120%_at_30%_15%,rgba(212,162,78,0.22),rgba(20,15,9,0.9)_70%)] text-3xl",
        className,
      )}
    >
      <span className="drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]">{icon}</span>
    </div>
  );
}

export function PosRow({
  label,
  value,
  strong,
  tone,
}: {
  label: React.ReactNode;
  value: React.ReactNode;
  strong?: boolean;
  tone?: "gold" | "green" | "red";
}) {
  return (
    <div className={cn("flex items-center justify-between gap-3 text-sm", strong ? "font-semibold text-[var(--pos-text)]" : "text-[var(--pos-text-dim)]")}>
      <span className="min-w-0 truncate">{label}</span>
      <span
        className={cn(
          "shrink-0 tabular-nums",
          tone === "gold" && "text-[var(--pos-gold-strong)]",
          tone === "green" && "text-[var(--pos-green)]",
          tone === "red" && "text-[var(--pos-red)]",
        )}
      >
        {value}
      </span>
    </div>
  );
}

export function PosToast({ kind, text }: { kind: "ok" | "err"; text: string }) {
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-xl border px-5 py-3 text-sm font-semibold shadow-[var(--pos-shadow)]",
        kind === "ok"
          ? "border-[rgba(79,206,141,0.45)] bg-[#10241a] text-[#8ce7b4]"
          : "border-[rgba(228,104,95,0.45)] bg-[#2a1210] text-[#f0958e]",
      )}
    >
      {text}
    </div>
  );
}
