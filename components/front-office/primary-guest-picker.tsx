"use client";

// The PRIMARY occupant (Adult 1) built on the SAME reusable GuestPicker as every
// accompanying slot — the convergence the task asks for. A thin wrapper adds what
// only the primary needs:
//   * the canonical `primary_guest_id` submission contract (hidden input);
//   * a nationality ISO picker shown EARLY (beside Adult 1), stay context that
//     prefills from the profile and never rewrites it (`primary_nationality`);
//   * an OPTIONAL contact block ("+ contact") — telephone/e-mail as reservation
//     context (`primary_phone`/`primary_email`).
// Guest requirements, duplicate safeguards, search/create/edit and the imperative
// focus / open-create handle all come from GuestPicker unchanged.
//
// SELECTION-AWARE stay context (no leakage between guests): stay nationality and
// contact are tied to the guest they were prefilled from (`prefilledFrom`).
// Selecting a DIFFERENT guest RESETS them to the new guest's profile — one
// guest's contact is never carried into another guest's reservation. Clearing the
// primary clears all stay context. Contact is submitted ONLY when the user
// explicitly enabled the section; a never‑opened (or removed) contact submits
// empty — it never rewrites either guest profile (it is reservation context).

import { forwardRef, useEffect, useMemo, useState } from "react";
import { useAppLanguage } from "@/components/i18n/language-context";
import { referenceStrings } from "@/lib/reference-management/i18n";
import { getCountryOptions } from "@/lib/countries";
import {
  GuestPicker,
  type GuestPickerAdapters,
  type GuestPickerHandle,
} from "@/components/front-office/guest-picker";
import type { GuestRequirements } from "@/lib/front-office/guest-requirements";
import type { GuestSearchRow, SelectedGuest } from "@/lib/front-office/guest-selection";

const FIELD =
  "h-11 w-full rounded-xl border border-[var(--pms-border)] bg-[var(--pms-card2)] px-3 text-sm text-[var(--pms-text)] outline-none focus:border-[var(--pms-accent)]";

export const PrimaryGuestPicker = forwardRef<
  GuestPickerHandle,
  {
    hotelId: string;
    initialGuests: GuestSearchRow[];
    value: SelectedGuest | null;
    onChange: (guest: SelectedGuest | null) => void;
    adapters: GuestPickerAdapters;
    guestReq: GuestRequirements;
    error?: string | null;
    onCommitted?: () => void;
    fullCardHref?: (id: string) => string;
    /** Seed the primary's STAY context when EDITING an existing reservation
     *  (may differ from the guest profile). Tied to `value` on first render. */
    initialNationality?: string | null;
    initialPhone?: string | null;
    initialEmail?: string | null;
    initialContactEnabled?: boolean;
    /** Lift the stay nationality so the parent can price with the SAME value
     *  the form submits (preview↔commit parity). */
    onNationalityChange?: (nationality: string | null) => void;
  }
>(function PrimaryGuestPicker(
  { hotelId, initialGuests, value, onChange, adapters, guestReq, error, onCommitted, fullCardHref,
    initialNationality, initialPhone, initialEmail, initialContactEnabled, onNationalityChange },
  ref,
) {
  const lang = useAppLanguage();
  const strings = referenceStrings(lang).occupants;
  const countryOptions = useMemo(() => getCountryOptions(lang), [lang]);
  const [nationality, setNationality] = useState(initialNationality ?? "");
  const [contactEnabled, setContactEnabled] = useState(initialContactEnabled ?? false);
  const [phone, setPhone] = useState(initialPhone ?? "");
  const [email, setEmail] = useState(initialEmail ?? "");
  // The guest id whose profile seeded the stay context. Initialized to the given
  // guest so the seeded EDIT context is not immediately overwritten by the
  // profile prefill; a later selection CHANGE still resets — never carrying
  // Guest A's values to B.
  const [prefilledFrom, setPrefilledFrom] = useState<string | null>(value?.id ?? null);

  useEffect(() => {
    const id = value?.id ?? null;
    if (id === prefilledFrom) return; // same guest → keep the operator's edits
    setNationality(value?.nationality ?? "");
    setPhone(value?.phone ?? "");
    setEmail(value?.email ?? "");
    if (!value) setContactEnabled(false); // clearing the primary clears context
    setPrefilledFrom(id);
  }, [value, prefilledFrom]);

  // Mirror the submitted nationality out to the parent so a live price preview
  // uses exactly the value `primary_nationality` will carry on submit.
  useEffect(() => {
    onNationalityChange?.(nationality.trim() || null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nationality]);

  // Contact is reservation context, submitted ONLY when the section is enabled.
  const submittedPhone = contactEnabled ? phone : "";
  const submittedEmail = contactEnabled ? email : "";

  function removeContact() {
    // Disabling clears the SUBMITTED context (and the local values).
    setContactEnabled(false);
    setPhone("");
    setEmail("");
  }

  return (
    <div className="grid gap-2">
      {/* Canonical identity: the ONLY guest field the server reads for the primary. */}
      <input type="hidden" name="primary_guest_id" value={value?.id ?? ""} />
      <input type="hidden" name="primary_nationality" value={nationality} />
      <input type="hidden" name="primary_phone" value={submittedPhone} />
      <input type="hidden" name="primary_email" value={submittedEmail} />

      <GuestPicker
        hotelId={hotelId}
        value={value}
        onChange={onChange}
        adapters={adapters}
        initialGuests={initialGuests}
        context={{ kind: "primary" }}
        requiredFields={guestReq}
        onCommitted={onCommitted}
        handleRef={ref}
        fullCardHref={fullCardHref}
        placeholder="Misafir ara: ad, soyad, e-posta, telefon…"
        testId="primary"
      />
      {error ? <p className="text-xs text-[var(--pms-red)]">{error}</p> : null}

      {/* Nationality visible EARLY (stay context). */}
      <label className="text-xs text-[var(--pms-text-dim)]">
        <span className="mb-1 block">{strings.nationality}</span>
        <select
          value={nationality}
          onChange={(event) => setNationality(event.target.value)}
          className={FIELD}
          data-testid="primary-nationality"
        >
          <option value="">—</option>
          {countryOptions.map(([code, name]) => (
            <option key={code} value={code}>{name}</option>
          ))}
        </select>
      </label>

      {/* Optional contact (reservation context), OFF until explicitly enabled. */}
      {contactEnabled ? (
        <div className="grid gap-2 rounded-xl border border-[var(--pms-border)] p-2" data-testid="primary-contact">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-[var(--pms-text-dim)]">{strings.contactHeading}</span>
            <button
              type="button"
              onClick={removeContact}
              className="rounded-lg border border-[var(--pms-border)] px-2 py-1 text-[11px]"
              data-testid="primary-contact-remove"
            >
              {strings.clearContact}
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              placeholder={strings.contactPhone}
              className={FIELD}
              data-testid="primary-contact-phone"
            />
            <input
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              type="email"
              placeholder={strings.contactEmail}
              className={FIELD}
              data-testid="primary-contact-email"
            />
          </div>
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setContactEnabled(true)}
          className="justify-self-start text-xs font-semibold text-[var(--pms-accent)]"
          data-testid="primary-contact-add"
        >
          {strings.addContact}
        </button>
      )}
    </div>
  );
});
