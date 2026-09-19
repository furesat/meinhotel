"use client";

// Newsletter sign-up.
//
// The server action is injected as a prop (same pattern as the booking engine):
// this component stays a pure client component with no server import, which is
// what makes it testable in jsdom.
//
// It says what actually happened. The address is recorded; it does not claim a
// confirmation mail was sent, because none is.

import { useState, useTransition } from "react";
import type { WebsiteDictionary } from "@/lib/website/i18n";

export type NewsletterAction = (input: unknown) => Promise<{ ok: boolean }>;

export function NewsletterSection({
  eyebrow,
  headline,
  body,
  dict,
  tenant,
  locale,
  action,
}: {
  eyebrow?: string;
  headline: string;
  body?: string;
  dict: WebsiteDictionary;
  tenant: string;
  locale: string;
  action: NewsletterAction;
}) {
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  const [pending, startTransition] = useTransition();

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!/^[^@\s]+@[^@\s.]+\.[^@\s]{2,}$/.test(email.trim())) {
      setState("error");
      return;
    }
    setState("idle");
    startTransition(async () => {
      const result = await action({ tenant, locale, email: email.trim(), company });
      if (result.ok) {
        setState("done");
        setEmail("");
      } else {
        setState("error");
      }
    });
  }

  return (
    <section className="bg-[var(--w-surface)] py-20 text-[var(--w-ink)] sm:py-28">
      <div className="mx-auto w-full max-w-[1280px] px-6 sm:px-10">
        <div data-reveal className="grid gap-10 border-y border-[var(--w-hairline)] py-16 lg:grid-cols-2 lg:items-center lg:gap-20">
          <div>
            {eyebrow ? <p className="w-eyebrow text-[var(--w-accent)]">{eyebrow}</p> : null}
            <h2 className="website-heading w-h2 mt-5 max-w-md">{headline}</h2>
            {body ? <p className="mt-5 max-w-md text-sm leading-relaxed text-[var(--w-muted)]">{body}</p> : null}
          </div>

          <form onSubmit={submit} noValidate className="w-full">
            <div className="flex flex-col gap-3 sm:flex-row">
              <label className="flex-1">
                <span className="sr-only">{dict.editorial.newsletterPlaceholder}</span>
                <input
                  type="email"
                  name="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder={dict.editorial.newsletterPlaceholder}
                  aria-invalid={state === "error"}
                  className="h-12 w-full rounded-[2px] border border-[var(--w-hairline)] bg-transparent px-4 text-sm outline-none transition focus:border-[var(--w-accent)]"
                />
              </label>
              {/* Honeypot — hidden from people, irresistible to bots. */}
              <input
                type="text"
                name="company"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                value={company}
                onChange={(event) => setCompany(event.target.value)}
                className="pointer-events-none absolute h-0 w-0 opacity-0"
              />
              <button
                type="submit"
                disabled={pending}
                className="inline-flex h-12 items-center justify-center rounded-[2px] bg-[var(--w-primary)] px-7 text-[0.6875rem] uppercase tracking-[0.18em] text-[var(--w-surface)] transition hover:bg-[var(--w-forest)] disabled:opacity-60"
              >
                {pending ? dict.common.loading : dict.editorial.newsletterCta}
              </button>
            </div>
            <p aria-live="polite" className="mt-4 min-h-[1.25rem] text-sm">
              {state === "done" ? (
                <span className="text-[var(--w-forest)]">{dict.editorial.newsletterThanks}</span>
              ) : state === "error" ? (
                <span className="text-[var(--w-accent)]">{dict.editorial.newsletterError}</span>
              ) : null}
            </p>
          </form>
        </div>
      </div>
    </section>
  );
}
