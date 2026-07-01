"use client";

import { useState } from "react";

export type WorkspaceTabDef = { id: string; label: string };

/**
 * Client-side tab switcher for the reservation workspace. All tab panels are
 * server-rendered once and passed in as slots; switching tabs only toggles
 * visibility, so it is instant instead of costing a full page round-trip per
 * click (the previous tabs were <Link>s that re-rendered /reservations).
 * The ?tab= query param is kept in sync via replaceState so deep links and
 * refreshes still land on the right tab.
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

  function select(id: string) {
    setActive(id);
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("tab", id);
      url.hash = "";
      window.history.replaceState(null, "", url);
    }
  }

  return (
    <div className="rounded-2xl border bg-white">
      <nav
        className="-mx-px flex gap-1 overflow-x-auto border-b px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="tablist"
        aria-label="Reservation workspace tabs"
      >
        {tabs.map((tab) => {
          const isActive = active === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => select(tab.id)}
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
  );
}
