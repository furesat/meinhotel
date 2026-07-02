"use client";

// Small reusable building blocks of the Bar POS terminal (dark/gold theme).
// Cards are layered surfaces (gradient + hairline top highlight + deep
// shadow); buttons come in gold / dark-glass / danger / success variants with
// clear hover, active and disabled states; product tiles render fine-line
// drink glyphs on a warm gradient instead of emoji.

import { cn } from "@/lib/utils";
import { formatMoneyCents } from "@/lib/invoices/money";
import { DrinkIcon, isDrinkIcon, PosIcon } from "@/components/pos/bar/icons";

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
        "rounded-2xl border border-[var(--pos-border)] bg-[image:var(--pos-card-surface)] shadow-[var(--pos-card-shadow)]",
        glow && "border-[var(--pos-border-strong)] shadow-[var(--pos-card-shadow-glow)]",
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
      <h2 className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--pos-text-dim)]">
        <span aria-hidden className="h-3 w-[2.5px] rounded-full bg-[var(--pos-gold)]/70" />
        {children}
      </h2>
      {right}
    </div>
  );
}

type PosButtonVariant = "gold" | "outline" | "ghost" | "danger" | "success";

const BUTTON_STYLES: Record<PosButtonVariant, string> = {
  gold: cn(
    "border border-[rgba(242,199,107,0.55)] bg-gradient-to-b from-[#f2c76b] via-[#ddaf58] to-[#bd8c3a] text-[#2a1c07]",
    "shadow-[inset_0_1px_0_rgba(255,236,196,0.6),0_10px_26px_rgba(214,168,82,0.28)]",
    "hover:from-[#f7d187] hover:via-[#e5b964] hover:to-[#c99a45] hover:shadow-[inset_0_1px_0_rgba(255,236,196,0.7),0_12px_30px_rgba(214,168,82,0.38)]",
  ),
  outline: cn(
    "border border-[var(--pos-border-strong)] bg-[var(--pos-glass)] text-[var(--pos-text)] backdrop-blur-sm",
    "shadow-[inset_0_1px_0_rgba(242,199,107,0.06)]",
    "hover:border-[var(--pos-border-active)] hover:bg-[var(--pos-card2)] hover:text-[var(--pos-gold-strong)]",
  ),
  ghost: "text-[var(--pos-text-dim)] hover:bg-[var(--pos-card)] hover:text-[var(--pos-text)]",
  danger: cn(
    "border border-[rgba(224,119,106,0.35)] bg-gradient-to-b from-[#54160f] to-[#3a0f0a] text-[#f0a196]",
    "shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]",
    "hover:border-[rgba(224,119,106,0.6)] hover:from-[#671c13]",
  ),
  success: cn(
    "border border-[rgba(57,182,122,0.4)] bg-gradient-to-b from-[#0e3524] to-[#0a2418] text-[#6fdca6]",
    "shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]",
    "hover:border-[rgba(57,182,122,0.65)] hover:from-[#124430]",
  ),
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
        "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition-all duration-150 active:scale-[0.98] active:brightness-95 disabled:pointer-events-none disabled:opacity-35 disabled:saturate-50",
        BUTTON_STYLES[variant],
        className,
      )}
    >
      {children}
    </button>
  );
}

/** Selectable chip (modifier options, tabs). */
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
        "inline-flex min-h-10 items-center justify-center rounded-xl border px-3.5 text-[13px] font-medium transition-all duration-150 active:scale-[0.97]",
        active
          ? "border-[var(--pos-border-active)] bg-[var(--pos-gold-soft)] text-[var(--pos-gold-strong)] shadow-[inset_0_1px_0_rgba(242,199,107,0.15),0_0_18px_rgba(214,168,82,0.12)]"
          : "border-[var(--pos-border)] bg-[var(--pos-glass)] text-[var(--pos-text-dim)] hover:border-[var(--pos-border-strong)] hover:text-[var(--pos-text)]",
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
    gold: "bg-[var(--pos-gold-soft)] text-[var(--pos-gold-strong)] border-[var(--pos-border-strong)]",
    green: "bg-[var(--pos-green-soft)] text-[var(--pos-green)] border-[rgba(57,182,122,0.35)]",
    red: "bg-[var(--pos-red-soft)] text-[var(--pos-red)] border-[rgba(224,119,106,0.3)]",
    purple: "bg-[var(--pos-purple-soft)] text-[var(--pos-purple)] border-[rgba(169,143,227,0.3)]",
    amber: "bg-[var(--pos-amber-soft)] text-[var(--pos-amber)] border-[rgba(229,169,61,0.3)]",
    dim: "bg-[var(--pos-card2)] text-[var(--pos-text-dim)] border-[var(--pos-border)]",
  };
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide",
        tones[tone],
        className,
      )}
    >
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
  return (
    <span
      className="inline-block h-2 w-2 shrink-0 rounded-full"
      style={{ backgroundColor: colors[tone], boxShadow: `0 0 8px ${colors[tone]}` }}
    />
  );
}

/**
 * Product tile "image": fine-line drink/food glyph on a warm layered gradient
 * with a hairline top highlight. `icon` is a DrinkIcon key; unknown values
 * (legacy emoji from older data) still render as text.
 */
export function ProductGlyph({ icon, className }: { icon: string; className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "relative flex items-center justify-center overflow-hidden rounded-xl border border-[var(--pos-border)] bg-[image:var(--pos-glyph)] shadow-[inset_0_1px_0_rgba(242,199,107,0.12),inset_0_-14px_24px_rgba(0,0,0,0.35)]",
        className,
      )}
    >
      {isDrinkIcon(icon) ? (
        <DrinkIcon name={icon} className="h-[62%] w-[62%] text-[var(--pos-gold-strong)] drop-shadow-[0_6px_12px_rgba(0,0,0,0.55)]" />
      ) : (
        <span className="text-[1.6em] drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]">{icon}</span>
      )}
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

/** KPI card of the reports screen: icon chip, label, serif value, sub line. */
export function PosMetricCard({
  icon,
  label,
  value,
  sub,
  accent,
}: {
  icon: string;
  label: string;
  value: string;
  sub?: string;
  accent?: boolean;
}) {
  return (
    <PosCard glow={accent} className="p-4">
      <p className="flex items-center gap-2.5 text-[12px] font-medium text-[var(--pos-text-dim)]">
        <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--pos-border)] bg-[var(--pos-gold-softer)] text-[var(--pos-gold)]">
          <PosIcon name={icon} className="h-[18px] w-[18px]" />
        </span>
        {label}
      </p>
      <p className={cn("bar-pos-serif mt-2.5 text-3xl tabular-nums", accent ? "text-[var(--pos-gold-strong)]" : "text-[var(--pos-text)]")}>{value}</p>
      {sub ? <p className="mt-1 text-[11px] text-[var(--pos-text-faint)]">{sub}</p> : null}
    </PosCard>
  );
}

export function PosToast({ kind, text }: { kind: "ok" | "err"; text: string }) {
  return (
    <div
      role="status"
      className={cn(
        "pointer-events-none fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 rounded-xl border px-5 py-3 text-sm font-semibold shadow-[var(--pos-shadow)]",
        kind === "ok"
          ? "border-[rgba(57,182,122,0.5)] bg-[#0c2417] text-[#7fe0ac]"
          : "border-[rgba(224,119,106,0.5)] bg-[#2a100c] text-[#f0a196]",
      )}
    >
      {text}
    </div>
  );
}
