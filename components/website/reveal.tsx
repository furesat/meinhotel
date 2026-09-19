"use client";

import { useEffect } from "react";

/**
 * One IntersectionObserver for the whole page.
 *
 * Any element — in a Server Component, a Client Component, anywhere — can opt
 * into the scroll reveal by carrying `data-reveal`; this observer flips it to
 * `data-revealed="true"` when it comes into view and then stops watching it.
 * Doing it centrally means no section has to become a Client Component just to
 * animate, and it is a single observer instead of one per element.
 *
 * The CSS keeps the content visible when JS never runs or motion is reduced, so
 * the effect is decoration and never a precondition for reading the page.
 */
export function RevealObserver() {
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const reduced =
      typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

    const reveal = (element: Element) => element.setAttribute("data-revealed", "true");
    if (reduced) {
      document.querySelectorAll("[data-reveal]").forEach(reveal);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          reveal(entry.target);
          observer.unobserve(entry.target);
        }
      },
      // Fire slightly before the element is fully on screen so the motion has
      // finished by the time the guest is actually looking at it.
      { rootMargin: "0px 0px -8% 0px", threshold: 0.08 },
    );

    const observeAll = () => {
      document.querySelectorAll("[data-reveal]:not([data-revealed])").forEach((element) => {
        // Anything already in view on load appears immediately: animating the
        // hero area after the page has painted looks like a glitch, not polish.
        if (element.getBoundingClientRect().top < window.innerHeight * 0.9) reveal(element);
        else observer.observe(element);
      });
    };

    observeAll();
    const mutations = new MutationObserver(observeAll);
    mutations.observe(document.body, { childList: true, subtree: true });

    return () => {
      mutations.disconnect();
      observer.disconnect();
    };
  }, []);

  return null;
}
