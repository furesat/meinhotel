"use client";

// The booking bar: the website's primary conversion element.
//
// Whatever the visitor picks here is carried into the booking engine as query
// parameters, so the dates and party are NEVER asked twice. Availability is not
// queried here — that happens in the engine, against live PMS data.

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import type { WebsiteLocale } from "@/lib/website/locale";
import { addDays, type WebsiteStay } from "@/lib/website/stay";
import { trackWebsiteEvent } from "@/lib/website/analytics";

export type BookingBarLimits = {
  maxAdults: number | null;
  maxChildren: number | null;
  couplesOnly: boolean;
  maxRooms: number;
};

// Editorial, not Booking.com: no rounded pills, no coloured chrome — a thin
// cream panel that belongs to the photograph it sits on, with the fields
// separated by hairlines instead of boxes.
const FIELD =
  "block h-11 w-full min-w-0 max-w-full rounded-[2px] border border-[var(--w-hairline)] bg-white px-3 text-base text-[var(--w-ink)] outline-none transition focus:border-[var(--w-accent)]";
const LABEL = "text-[0.625rem] font-semibold uppercase tracking-[0.16em] text-[var(--w-ink)]/75";

export function BookingBar({
  bookHref,
  dict,
  locale,
  hotelId,
  today,
  initial,
  limits,
  variant = "inline",
}: {
  bookHref: string;
  dict: WebsiteDictionary;
  locale: WebsiteLocale;
  hotelId: string;
  today: string;
  initial: WebsiteStay;
  limits: BookingBarLimits;
  variant?: "inline" | "hero";
}) {
  const router = useRouter();
  const [checkIn, setCheckIn] = useState(initial.checkIn);
  const [checkOut, setCheckOut] = useState(initial.checkOut);
  const [adults, setAdults] = useState(initial.adults);
  const [childAges, setChildAges] = useState<number[]>(initial.childAges);
  const [rooms, setRooms] = useState(initial.rooms);

  const maxAdults = limits.maxAdults && limits.maxAdults > 0 ? limits.maxAdults : 6;
  const maxChildren = limits.couplesOnly ? 0 : limits.maxChildren != null && limits.maxChildren >= 0 ? limits.maxChildren : 4;

  const minCheckOut = useMemo(() => addDays(checkIn || today, 1), [checkIn, today]);

  function onCheckInChange(value: string) {
    setCheckIn(value);
    if (value && checkOut <= value) setCheckOut(addDays(value, 1));
  }

  function setChildCount(count: number) {
    setChildAges((current) => {
      const next = current.slice(0, count);
      while (next.length < count) next.push(8);
      return next;
    });
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    const [path, existingQuery = ""] = bookHref.split("?", 2);
    const params = new URLSearchParams(existingQuery);
    params.set("check_in", checkIn);
    params.set("check_out", checkOut);
    params.set("adults", String(adults));
    if (childAges.length) params.set("children", childAges.join(","));
    else params.delete("children");
    if (rooms > 1) params.set("rooms", String(rooms));
    else params.delete("rooms");
    trackWebsiteEvent("booking_search", {
      hotelId,
      locale,
      checkIn,
      checkOut,
      adults,
      children: childAges.length,
      rooms,
    });
    router.push(`${path}?${params.toString()}`);
  }

  return (
    <form
      onSubmit={submit}
      className={`w-full min-w-0 max-w-full bg-[var(--w-surface)] p-4 text-[var(--w-ink)] shadow-[0_14px_50px_rgba(0,0,0,0.18)] sm:p-7 ${
        variant === "hero" ? "" : "border border-[var(--w-hairline)]"
      }`}
    >
      {variant === "hero" ? (
        <p className="w-eyebrow mb-5 text-[var(--w-accent)]">{dict.bookingBar.title}</p>
      ) : null}
      <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto_auto_auto_auto]">
        <label className="block min-w-0">
          <span className={LABEL}>{dict.bookingBar.checkIn}</span>
          <input
            type="date"
            required
            min={today}
            value={checkIn}
            onChange={(event) => onCheckInChange(event.target.value)}
            className={`${FIELD} mt-1`}
          />
        </label>
        <label className="block min-w-0">
          <span className={LABEL}>{dict.bookingBar.checkOut}</span>
          <input
            type="date"
            required
            min={minCheckOut}
            value={checkOut}
            onChange={(event) => setCheckOut(event.target.value)}
            className={`${FIELD} mt-1`}
          />
        </label>
        <label className="block min-w-0">
          <span className={LABEL}>{dict.common.adults}</span>
          <select value={adults} onChange={(event) => setAdults(Number(event.target.value))} className={`${FIELD} mt-1 lg:w-24`}>
            {Array.from({ length: maxAdults }, (_, index) => index + 1).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        {maxChildren > 0 ? (
          <label className="block min-w-0">
            <span className={LABEL}>{dict.common.children}</span>
            <select
              value={childAges.length}
              onChange={(event) => setChildCount(Number(event.target.value))}
              className={`${FIELD} mt-1 lg:w-24`}
            >
              {Array.from({ length: maxChildren + 1 }, (_, index) => index).map((value) => (
                <option key={value} value={value}>
                  {value}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className="block min-w-0">
          <span className={LABEL}>{dict.bookingBar.rooms}</span>
          <select value={rooms} onChange={(event) => setRooms(Number(event.target.value))} className={`${FIELD} mt-1 lg:w-24`}>
            {Array.from({ length: limits.maxRooms }, (_, index) => index + 1).map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          className="mt-[1.375rem] inline-flex h-11 items-center justify-center rounded-[2px] bg-[var(--w-primary)] px-7 text-[0.6875rem] uppercase tracking-[0.18em] text-[var(--w-surface)] transition duration-300 hover:bg-[var(--w-forest)]"
        >
          {dict.bookingBar.search}
        </button>
      </div>

      {childAges.length ? (
        <div className="mt-5 flex flex-wrap items-end gap-3 border-t border-[var(--w-hairline)] pt-5">
          <span className={LABEL}>{dict.bookingBar.childrenAges}</span>
          {childAges.map((age, index) => (
            <label key={index} className="block">
              <span className="sr-only">{`${dict.common.child} ${index + 1}`}</span>
              <select
                value={age}
                onChange={(event) =>
                  setChildAges((current) => current.map((value, position) => (position === index ? Number(event.target.value) : value)))
                }
                className="h-10 rounded-[2px] border border-[var(--w-hairline)] bg-transparent px-2 text-sm"
              >
                {Array.from({ length: 18 }, (_, value) => value).map((value) => (
                  <option key={value} value={value}>
                    {value}
                  </option>
                ))}
              </select>
            </label>
          ))}
        </div>
      ) : null}
      {variant === "hero" ? (
        <p className="mt-5 text-[0.6875rem] uppercase tracking-[0.16em] text-[var(--w-faint)]">{dict.bookingBar.directNote}</p>
      ) : null}
    </form>
  );
}
