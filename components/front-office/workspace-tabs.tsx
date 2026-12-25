"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAppLanguage } from "@/components/i18n/language-context";

export type WorkspaceTabDef = { id: string; label: string };

const TABS_LABEL = { de: "Bereiche der Reservierung", en: "Reservation sections", tr: "Rezervasyon bölümleri" };

type TabsContextValue = {
  setTab: (id: string, scrollTo?: string) => void;
};

const WorkspaceTabsContext = createContext<TabsContextValue | null>(null);

/**
 * Client-side tab switcher for the reservation workspace. All tab panels are
 * server-rendered once and passed in as slots; switching tabs only toggles
 * visibility, so it is instant instead of costing a full page round-trip per
 * click (the previous tabs were <Link>s that re-rendered /reservations).
 * The ?tab= query param is kept in sync via replaceState so deep links and
 * refreshes still land on the right tab, and URL-driven tab changes (e.g. a
 * button elsewhere navigating to ?tab=payments) are picked up too.
 */
export function WorkspaceTabs({
  tabs,
  initialTab,
  panels,
}: {
  tabs: WorkspaceTabDef[];
  initialTab: string;
  panels: Record<string, React.ReactNode>;
}) {
  const [active, setActive] = useState(initialTab);
  const searchParams = useSearchParams();
  const urlTab = searchParams.get("tab");

  // Follow tab changes that arrive through the URL (links from outside the
  // panels, back/forward navigation). Without this the local state would keep
  // showing the old tab and such links would look dead.
  useEffect(() => {
    if (urlTab && urlTab !== active && tabs.some((tab) => tab.id === urlTab)) {
      setActive(urlTab);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlTab]);

  const setTab = useCallback(
    (id: string, scrollTo?: string) => {
      if (!tabs.some((tab) => tab.id === id)) return;
      setActive(id);
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        url.searchParams.set("tab", id);
        url.hash = "";
        window.history.replaceState(null, "", url);
        if (scrollTo) {
          // Wait a frame so the target panel is visible before scrolling.
          window.setTimeout(() => {
            document.getElementById(scrollTo)?.scrollIntoView({ behavior: "smooth", block: "start" });
          }, 40);
        }
      }
    },
    [tabs],
  );

  return (
    <WorkspaceTabsContext.Provider value={{ setTab }}>
      <div className="rounded-2xl border bg-white">
        <nav
          className="-mx-px flex gap-1 overflow-x-auto border-b px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          role="tablist"
          aria-label={TABS_LABEL[useAppLanguage()]}
        >
          {tabs.map((tab) => {
            const isActive = active === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setTab(tab.id)}
                className={`relative whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition ${
                  isActive
                    ? "border-blue-600 text-blue-700"
                    : "border-transparent text-slate-500 hover:text-slate-800"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </nav>
        <div className="p-3 sm:p-4">
          {tabs.map((tab) => (
            <div key={tab.id} role="tabpanel" hidden={active !== tab.id}>
              {panels[tab.id]}
            </div>
          ))}
        </div>
      </div>
    </WorkspaceTabsContext.Provider>
  );
}

/**
 * Button rendered inside a tab panel that jumps to another tab instantly
 * (client-side), optionally scrolling to an element in the target panel.
 * Used for flows like folio → "take payment", which must open the payment
 * form immediately instead of relying on a URL round-trip.
 */
export function WorkspaceTabButton({
  tab,
  scrollTo,
  className,
  children,
}: {
  tab: string;
  scrollTo?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const context = useContext(WorkspaceTabsContext);
  if (!context) return null;
  return (
    <button type="button" onClick={() => context.setTab(tab, scrollTo)} className={className}>
      {children}
    </button>
  );
}
