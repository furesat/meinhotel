"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Site-wide thin progress bar shown while a client navigation is in flight, so
 * a click never feels dead while the server renders the next screen. It starts
 * when a same-origin link is clicked and hides as soon as the URL committed.
 * Only navigations slower than a short threshold show the bar (no flicker).
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [visible, setVisible] = useState(false);
  const showTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const safetyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // URL changed → the navigation committed; hide the bar.
  useEffect(() => {
    if (showTimer.current) clearTimeout(showTimer.current);
    if (safetyTimer.current) clearTimeout(safetyTimer.current);
    showTimer.current = null;
    safetyTimer.current = null;
    setVisible(false);
  }, [pathname, searchParams]);

  useEffect(() => {
    function start() {
      if (showTimer.current) return;
      showTimer.current = setTimeout(() => {
        setVisible(true);
        showTimer.current = null;
      }, 120);
      if (safetyTimer.current) clearTimeout(safetyTimer.current);
      // If the navigation never commits (aborted, error page), hide anyway.
      safetyTimer.current = setTimeout(() => setVisible(false), 10000);
    }

    function onClick(event: MouseEvent) {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor) return;
      if (anchor.target && anchor.target !== "_self") return;
      if (anchor.hasAttribute("download")) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#")) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      start();
    }

    document.addEventListener("click", onClick);
    return () => {
      document.removeEventListener("click", onClick);
      if (showTimer.current) clearTimeout(showTimer.current);
      if (safetyTimer.current) clearTimeout(safetyTimer.current);
    };
  }, []);

  if (!visible) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[100] h-0.5">
      <div className="h-full origin-left animate-nav-progress rounded-r-full bg-blue-600 shadow-[0_0_8px_rgba(37,99,235,0.6)]" />
    </div>
  );
}
