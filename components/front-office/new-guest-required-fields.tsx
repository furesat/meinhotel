"use client";

import { useEffect, useRef, useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { GuestRequiredFields } from "@/components/front-office/guest-required-fields";
import type { GuestRequirements } from "@/lib/front-office/guest-requirements";

// The server-rendered ReservationForm has an uncontrolled primary_guest_id
// select. The required guest inputs must disappear when an EXISTING guest is
// picked there — otherwise their `required` attributes block the submit even
// though the server correctly skips enforcement for an explicit guest. This
// thin client wrapper watches that select inside the same <form>.
export function NewGuestRequiredFields({ req }: { req: GuestRequirements }) {
  const ref = useRef<HTMLDivElement>(null);
  const language = useAppLanguage();
  const [hasExistingGuest, setHasExistingGuest] = useState(false);
  useEffect(() => {
    const select = ref.current
      ?.closest("form")
      ?.querySelector<HTMLSelectElement>('select[name="primary_guest_id"]');
    if (!select) return;
    const update = () => setHasExistingGuest(Boolean(select.value));
    update();
    select.addEventListener("change", update);
    return () => select.removeEventListener("change", update);
  }, []);
  return (
    <div ref={ref}>
      <GuestRequiredFields req={req} language={language} show={!hasExistingGuest} />
    </div>
  );
}
