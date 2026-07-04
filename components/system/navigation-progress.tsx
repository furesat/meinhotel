"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Site-wide "loading" indicator: a thin iPhone/YouTube-style bar that fills
 * across the top whenever the app is busy — a page navigation OR a form / Server
 * Action submit — so a press never feels like a dead click. It also guards
 * against double submits: a second submit of the same form while the first is
 * still in flight is blocked, so tapping twice can't fire the action twice.
 *
 * Mounted once in the root layout, so it works everywhere including /login.
 */
export function NavigationProgress() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [progress, setProgress] = useState(0);
  const [visible, setVisible] = useState(false);
  const trickle = useRef<ReturnType<typeof setInterval> | null>(null);
  const safety = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fade = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Forms mid-submit → timestamp until which a re-submit is blocked.
  const busy = useRef<Map<HTMLFormElement, number>>(new Map());

  const clearTimers = useCallback(() => {
    if (trickle.current) { clearInterval(trickle.current); trickle.current = null; }
    if (safety.current) { clearTimeout(safety.current); safety.current = null; }
  }, []);

  const done = useCallback(() => {
    clearTimers();
    busy.current.clear();
    if (fade.current) clearTimeout(fade.current);
    setProgress(100);
    fade.current = setTimeout(() => { setVisible(false); setProgress(0); }, 280);
  }, [clearTimers]);

  const start = useCallback(() => {
    clearTimers();
    if (fade.current) { clearTimeout(fade.current); fade.current = null; }
    setVisible(true);
    setProgress((p) => (p > 0 && p < 92 ? p : 10));
    trickle.current = setInterval(() => {
      setProgress((p) => (p >= 92 ? p : p + Math.max(0.5, (92 - p) * 0.09)));
    }, 180);
    // Safety net so the bar never sticks if nothing finishes it (in-place action).
    safety.current = setTimeout(() => done(), 10000);
  }, [clearTimers, done]);

  // A navigation committed (pathname or query changed) → finish the bar.
  useEffect(() => {
    done();
  }, [pathname, searchParams, done]);

  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = (event.target as Element | null)?.closest?.("a");
      if (!anchor) return;
      const href = anchor.getAttribute("href");
      if (!href || href.startsWith("#") || (anchor.getAttribute("target") && anchor.getAttribute("target") !== "_self") || anchor.hasAttribute("download")) return;
      try {
        const url = new URL(href, window.location.href);
        if (url.origin !== window.location.origin) return;
        if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      } catch {
        return;
      }
      start();
    };

    const onSubmit = (event: SubmitEvent) => {
      const form = event.target;
      if (!(form instanceof HTMLFormElement)) return;
      const now = Date.now();
      const until = busy.current.get(form);
      if (until && now < until) {
        // Duplicate submit while the previous one is still in flight — block it.
        event.preventDefault();
        return;
      }
      busy.current.set(form, now + 8000);
      start();
    };

    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      clearTimers();
      if (fade.current) clearTimeout(fade.current);
    };
  }, [start, clearTimers]);

  if (!visible) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-x-0 top-0 z-[9999] h-[3px]">
      <div
        className="h-full rounded-r-full transition-[width,opacity] duration-200 ease-out"
        style={{
          width: `${progress}%`,
          opacity: progress >= 100 ? 0 : 1,
          background: "linear-gradient(90deg,#1e3a8a,#2563eb,#3b82f6,#60a5fa)",
          boxShadow: "0 0 10px rgba(59,130,246,0.75), 0 0 4px rgba(59,130,246,0.9)",
        }}
      />
    </div>
  );
}
