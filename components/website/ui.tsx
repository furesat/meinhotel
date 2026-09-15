/* eslint-disable @next/next/no-img-element */
// Shared presentational building blocks for the tenant websites.
//
// Plain <img> instead of next/image on purpose: hotel photos live on
// tenant-controlled hosts (Supabase storage, a CDN, their old website) that are
// unknown at build time, so the Image optimizer's allow-list cannot cover them.
// Lazy loading, async decoding and explicit aspect ratios keep it fast.

import Link from "next/link";
import type { ReactNode } from "react";
import { pickLocalized, type LocalizedText, type WebsiteLocale } from "@/lib/website/locale";
import type { WebsiteImage } from "@/lib/website/config";

export function Section({
  id,
  eyebrow,
  title,
  subtitle,
  children,
  tone = "light",
  className = "",
}: {
  id?: string;
  eyebrow?: string;
  title?: string;
  subtitle?: string;
  children?: ReactNode;
  tone?: "light" | "surface" | "dark";
  className?: string;
}) {
  const tones = {
    light: "bg-white text-slate-900",
    surface: "bg-[var(--w-surface)] text-slate-900",
    dark: "bg-[var(--w-primary)] text-white",
  } as const;
  return (
    <section id={id} className={`${tones[tone]} px-5 py-16 sm:px-8 sm:py-24 ${className}`}>
      <div className="mx-auto w-full max-w-6xl">
        {(eyebrow || title || subtitle) && (
          <header className="mb-10 max-w-2xl">
            {eyebrow ? (
              <p className="text-xs font-semibold uppercase tracking-[0.25em] text-[var(--w-accent)]">{eyebrow}</p>
            ) : null}
            {title ? <h2 className="website-heading mt-3 text-3xl sm:text-4xl">{title}</h2> : null}
            {subtitle ? (
              <p className={`mt-4 text-base leading-relaxed ${tone === "dark" ? "text-white/80" : "text-slate-600"}`}>
                {subtitle}
              </p>
            ) : null}
          </header>
        )}
        {children}
      </div>
    </section>
  );
}

export function SiteImage({
  image,
  locale,
  defaultLocale,
  className = "",
  ratio = "4/3",
  priority = false,
  fallbackLabel,
}: {
  image?: WebsiteImage | null;
  locale: WebsiteLocale;
  defaultLocale: WebsiteLocale;
  className?: string;
  ratio?: string;
  priority?: boolean;
  fallbackLabel?: string;
}) {
  const alt = image ? pickLocalized(image.alt as LocalizedText, locale, { defaultLocale, fallback: fallbackLabel ?? "" }) : "";
  return (
    <div className={`relative overflow-hidden bg-[var(--w-primary)]/10 ${className}`} style={{ aspectRatio: ratio }}>
      {image?.url ? (
        <img
          src={image.url}
          alt={alt}
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "auto"}
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-700 hover:scale-[1.03]"
        />
      ) : (
        <div
          aria-hidden
          className="h-full w-full bg-[linear-gradient(135deg,var(--w-primary)_0%,var(--w-accent)_120%)] opacity-90"
        />
      )}
    </div>
  );
}

export function BookButton({
  href,
  label,
  variant = "solid",
  className = "",
}: {
  href: string;
  label: string;
  variant?: "solid" | "outline" | "accent";
  className?: string;
}) {
  const styles = {
    solid: "bg-[var(--w-primary)] text-white hover:opacity-90",
    accent: "bg-[var(--w-accent)] text-[#1b1b1b] hover:opacity-90",
    outline: "border border-current text-current hover:bg-current/10",
  } as const;
  return (
    <Link
      href={href}
      className={`inline-flex h-12 items-center justify-center rounded-full px-7 text-sm font-semibold uppercase tracking-[0.12em] transition ${styles[variant]} ${className}`}
    >
      {label}
    </Link>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return (
    <span className="inline-flex items-center rounded-full bg-[var(--w-primary)]/8 px-3 py-1 text-xs font-medium text-[var(--w-primary)]">
      {children}
    </span>
  );
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-300 bg-white/60 p-10 text-center">
      <p className="text-sm font-semibold text-slate-700">{title}</p>
      {hint ? <p className="mt-2 text-sm text-slate-500">{hint}</p> : null}
    </div>
  );
}

/** Structured data — rendered as a script tag Google can read. */
export function JsonLd({ data }: { data: Record<string, unknown> | Record<string, unknown>[] }) {
  return (
    <script
      type="application/ld+json"
      // Values come from the tenant's own configuration; JSON.stringify escapes
      // the payload and "<" is neutralised so it can never break out of the tag.
      dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }}
    />
  );
}
