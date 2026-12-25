"use client";

import { useAppLanguage } from "@/components/i18n/language-context";
import { getCountryOptions } from "@/lib/countries";
import { countryCodeFromValue } from "@/lib/geo/countries";

/**
 * Country or nationality, saved as an ISO code. An older "Austria" / "Austrian"
 * is recognised; any other stored text stays selectable so saving never loses it.
 */
export function CountrySelect({ id, name, label, defaultValue, placeholder, className }: {
  id?: string;
  name: string;
  /** Only where no visible <label> names the field. */
  label?: string;
  defaultValue?: string | null;
  placeholder: string;
  className: string;
}) {
  const options = getCountryOptions(useAppLanguage());
  const current = countryCodeFromValue(defaultValue) || (defaultValue ?? "");
  return (
    <select id={id} name={name} defaultValue={current} aria-label={label} className={className}>
      <option value="">{placeholder}</option>
      {current && !options.some(([value]) => value === current) ? <option value={current}>{current}</option> : null}
      {options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
  );
}
