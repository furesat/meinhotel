import Link from "next/link";
import { hideSetupChecklistAction } from "@/server/actions/onboarding";
import type { AppLanguage } from "@/lib/i18n";
import { setupProgress, type SetupStep } from "@/lib/onboarding/checklist";
import { setupStrings } from "@/lib/onboarding/i18n";

/** What is still missing before the first real guest; gone once everything is done. */
export function SetupChecklist({ language, steps }: { language: AppLanguage; steps: SetupStep[] }) {
  const t = setupStrings[language];
  const { done, total } = setupProgress(steps);
  return (
    <section aria-labelledby="setup-title" className="rounded-[15px] border border-[var(--pms-border)] bg-[var(--pms-card)] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 id="setup-title" className="text-base font-semibold">{t.title}</h2>
        <span className="text-sm text-[var(--pms-text-dim)]">{t.progress(done, total)}</span>
      </div>
      <ul className="grid gap-2 md:grid-cols-2">
        {steps.map((step) => (
          <li key={step.key}>
            {step.done ? (
              <div className="flex h-full items-center gap-3 rounded-xl border border-[var(--pms-border)] px-3 py-2.5 text-sm text-[var(--pms-text-dim)]">
                <span aria-hidden="true" className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[var(--pms-green-soft)] text-[var(--pms-green)]">✓</span>
                <span>{t.steps[step.key].title}<span className="sr-only"> – {t.done}</span></span>
              </div>
            ) : (
              <Link href={step.href} className="flex h-full items-center gap-3 rounded-xl border border-[var(--pms-border-strong)] bg-[var(--pms-card2)] px-3 py-2.5 text-sm transition hover:border-[var(--pms-accent)]">
                <span aria-hidden="true" className="h-6 w-6 shrink-0 rounded-full border-2 border-[var(--pms-accent)]" />
                <span className="min-w-0">
                  <span className="block font-semibold">{t.steps[step.key].title}</span>
                  <span className="block text-xs text-[var(--pms-text-dim)]">{t.steps[step.key].text}</span>
                </span>
                <span aria-hidden="true" className="ml-auto text-[var(--pms-accent)]">→</span>
              </Link>
            )}
          </li>
        ))}
      </ul>
      <form action={hideSetupChecklistAction} className="mt-3">
        <button className="text-xs text-[var(--pms-text-dim)] underline">{t.hide}</button>
      </form>
    </section>
  );
}
