"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Locks body scroll and closes the modal on Escape (navigates to closeHref). */
export function ModalBehaviors({ closeHref }: { closeHref: string }) {
  const router = useRouter();
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") router.push(closeHref);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", onKey);
    };
  }, [closeHref, router]);
  return null;
}
