"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  COUNTRIES,
  countryCodeFromValue,
  isPostalCountry,
} from "@/lib/geo/countries";

export type AddressLabels = {
  country: string;
  nationality: string;
  city: string;
  zip: string;
  province: string;
  district: string;
  select: string;
  search: string;
};

type PostalMatch = { zip: string; city: string; state: string };
type TrDistrict = { ilce: string; zip: string };

const selectClass =
  "flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200";

/**
 * Standardized address block: ISO country + nationality dropdowns and an
 * offline city ↔ postal-code autocomplete for Germany/Austria plus
 * province/district (il/ilçe) selectors with automatic PLZ for Türkiye.
 * All values submit through the surrounding <form> via named inputs.
 */
export function AddressFields({
  labels,
  defaults,
}: {
  labels: AddressLabels;
  defaults?: {
    country?: string;
    nationality?: string;
    city?: string;
    zip?: string;
  };
}) {
  const initialCode = countryCodeFromValue(defaults?.country);
  const [country, setCountry] = useState(
    defaults?.country
      ? COUNTRIES.find((c) => c.code === initialCode)?.name ?? defaults.country
      : "",
  );
  const [nationality, setNationality] = useState(defaults?.nationality ?? "");
  const [city, setCity] = useState(defaults?.city ?? "");
  const [zip, setZip] = useState(defaults?.zip ?? "");

  const code = countryCodeFromValue(country);

  return (
    <div className="md:col-span-2">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="country">{labels.country}</Label>
          <select
            id="country"
            name="country"
            className={selectClass}
            value={country}
            onChange={(event) => setCountry(event.target.value)}
          >
            <option value="">{labels.select}</option>
            {country && !COUNTRIES.some((c) => c.name === country) ? (
              <option value={country}>{country}</option>
            ) : null}
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.name}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label htmlFor="nationality">{labels.nationality}</Label>
          <select
            id="nationality"
            name="nationality"
            className={selectClass}
            value={nationality}
            onChange={(event) => setNationality(event.target.value)}
          >
            <option value="">{labels.select}</option>
            {nationality &&
            !COUNTRIES.some((c) => c.nationality === nationality) ? (
              <option value={nationality}>{nationality}</option>
            ) : null}
            {COUNTRIES.map((c) => (
              <option key={c.code} value={c.nationality}>
                {c.nationality}
              </option>
            ))}
          </select>
        </div>

        {code === "TR" ? (
          <TrPicker
            labels={labels}
            city={city}
            zip={zip}
            onCity={setCity}
            onZip={setZip}
          />
        ) : isPostalCountry(code) ? (
          <PostalAutocomplete
            code={code}
            labels={labels}
            city={city}
            zip={zip}
            onCity={setCity}
            onZip={setZip}
          />
        ) : (
          <>
            <div>
              <Label htmlFor="city">{labels.city}</Label>
              <Input
                id="city"
                name="city"
                value={city}
                onChange={(event) => setCity(event.target.value)}
              />
            </div>
            <div>
              <Label htmlFor="zip">{labels.zip}</Label>
              <Input
                id="zip"
                name="zip"
                value={zip}
                onChange={(event) => setZip(event.target.value)}
              />
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function PostalAutocomplete({
  code,
  labels,
  city,
  zip,
  onCity,
  onZip,
}: {
  code: string;
  labels: AddressLabels;
  city: string;
  zip: string;
  onCity: (v: string) => void;
  onZip: (v: string) => void;
}) {
  const [matches, setMatches] = useState<PostalMatch[]>([]);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) {
      setMatches([]);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/geo?country=${code}&q=${encodeURIComponent(term)}`, {
        signal: controller.signal,
      })
        .then((response) => response.json())
        .then((data) => setMatches(data.matches ?? []))
        .catch(() => undefined);
    }, 180);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [query, code]);

  useEffect(() => {
    const onClickAway = (event: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", onClickAway);
    return () => document.removeEventListener("mousedown", onClickAway);
  }, []);

  const pick = (match: PostalMatch) => {
    onCity(match.city);
    onZip(match.zip);
    setOpen(false);
  };

  return (
    <div className="relative sm:col-span-2" ref={boxRef}>
      <div className="grid gap-4 sm:grid-cols-[1fr_8rem]">
        <div>
          <Label htmlFor="city">{labels.city}</Label>
          <Input
            id="city"
            name="city"
            autoComplete="off"
            placeholder={labels.search}
            value={city}
            onChange={(event) => {
              onCity(event.target.value);
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
          />
        </div>
        <div>
          <Label htmlFor="zip">{labels.zip}</Label>
          <Input
            id="zip"
            name="zip"
            autoComplete="off"
            value={zip}
            onChange={(event) => {
              onZip(event.target.value);
              setQuery(event.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
          />
        </div>
      </div>
      {open && matches.length > 0 ? (
        <ul className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-xl border bg-white py-1 text-sm shadow-xl">
          {matches.map((match, index) => (
            <li key={`${match.zip}-${match.city}-${index}`}>
              <button
                type="button"
                className="flex w-full items-center gap-2 px-3 py-2 text-left hover:bg-blue-50"
                onClick={() => pick(match)}
              >
                <span className="tabular-nums text-muted-foreground">
                  {match.zip}
                </span>
                <span className="font-medium">{match.city}</span>
                {match.state ? (
                  <span className="ml-auto truncate text-xs text-muted-foreground">
                    {match.state}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function TrPicker({
  labels,
  city,
  zip,
  onCity,
  onZip,
}: {
  labels: AddressLabels;
  city: string;
  zip: string;
  onCity: (v: string) => void;
  onZip: (v: string) => void;
}) {
  const [provinces, setProvinces] = useState<string[]>([]);
  const [province, setProvince] = useState("");
  const [districts, setDistricts] = useState<TrDistrict[]>([]);

  useEffect(() => {
    let active = true;
    fetch(`/api/geo?country=TR`)
      .then((response) => response.json())
      .then((data) => {
        if (active) setProvinces(data.provinces ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!province) {
      setDistricts([]);
      return;
    }
    let active = true;
    fetch(`/api/geo?country=TR&province=${encodeURIComponent(province)}`)
      .then((response) => response.json())
      .then((data) => {
        if (active) setDistricts(data.districts ?? []);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [province]);

  const selectedDistrict = useMemo(
    () => districts.find((d) => d.ilce === city)?.ilce ?? "",
    [districts, city],
  );

  return (
    <>
      <div>
        <Label htmlFor="tr-province">{labels.province}</Label>
        <select
          id="tr-province"
          className={selectClass}
          value={province}
          onChange={(event) => {
            setProvince(event.target.value);
            onCity("");
            onZip("");
          }}
        >
          <option value="">{labels.select}</option>
          {provinces.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="tr-district">{labels.district}</Label>
        <select
          id="tr-district"
          name="city"
          className={selectClass}
          value={selectedDistrict}
          disabled={!province}
          onChange={(event) => {
            const district = districts.find((d) => d.ilce === event.target.value);
            onCity(event.target.value);
            onZip(district?.zip ?? "");
          }}
        >
          <option value="">{labels.select}</option>
          {districts.map((d) => (
            <option key={d.ilce} value={d.ilce}>
              {d.ilce}
            </option>
          ))}
        </select>
      </div>
      <div>
        <Label htmlFor="zip">{labels.zip}</Label>
        <Input
          id="zip"
          name="zip"
          value={zip}
          onChange={(event) => onZip(event.target.value)}
        />
      </div>
    </>
  );
}
