import Link from "next/link";
import { ModalBehaviors } from "@/components/ui/modal-behaviors";

const sizes = {
  md: "sm:max-w-lg",
  lg: "sm:max-w-3xl",
  xl: "sm:max-w-5xl",
  workspace: "sm:max-w-[min(96vw,96rem)]",
} as const;

/**
 * URL-driven modal window (professional PMS popup). Present while a query param
 * is set; the backdrop, header ✕ and Escape all navigate to `closeHref`. The
 * window is full-screen on mobile and a centered floating window on larger
 * screens, with a sticky header and a scrollable body.
 */
export function Modal({
  title,
  subtitle,
  closeHref,
  closeLabel,
  size = "lg",
  headerExtra,
  children,
}: {
  title: string;
  subtitle?: string;
  closeHref: string;
  closeLabel: string;
  size?: keyof typeof sizes;
  headerExtra?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40">
      <ModalBehaviors closeHref={closeHref} />
      <Link
        href={closeHref}
        aria-label={closeLabel}
        className="absolute inset-0 bg-slate-900/50 backdrop-blur-sm"
      />
      <div className="absolute inset-0 flex items-stretch justify-center overflow-y-auto overscroll-contain sm:items-start sm:p-4">
        <div
          className={`relative z-10 flex min-h-full w-full flex-col bg-white shadow-2xl sm:my-2 sm:min-h-0 sm:max-h-[calc(100dvh-1rem)] sm:rounded-2xl ${sizes[size]} sm:resize sm:overflow-auto`}
        >
          <header className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b bg-white px-4 py-3 pt-[max(0.75rem,env(safe-area-inset-top))] sm:rounded-t-2xl sm:px-5">
            <div className="min-w-0">
              <h2 className="truncate text-lg font-bold">{title}</h2>
              {subtitle ? (
                <p className="truncate text-sm text-muted-foreground">
                  {subtitle}
                </p>
              ) : null}
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {headerExtra}
              <Link
                href={closeHref}
                aria-label={closeLabel}
                className="rounded-xl border px-3 py-1.5 text-sm font-medium hover:bg-muted"
              >
                ✕
              </Link>
            </div>
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-5">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
