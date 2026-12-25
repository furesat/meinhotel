"use client";

// The direct booking engine.
//
// It owns the STEP FLOW and nothing else: availability, prices, extras totals,
// payment split and the reservation itself all come from server actions that
// recompute everything against the PMS. The component never adds up money on its
// own, so what the guest sees in the summary is exactly what is booked.
//
// Safety properties visible here:
//   * every server call carries the tenant ROUTING KEY, never a hotel id
//   * the confirm call carries a stable idempotency key → a double submit,
//     a retry or a back-button re-post can never create a second booking
//   * a sold-out answer sends the guest back to a fresh availability search

import { formatHotelDateRange } from "@/lib/dates/format";
import { localizeHotelTerm } from "@/lib/website/marketing-terms";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type {
  WebsiteBookingResult,
  WebsiteExtraOption,
  WebsiteQuoteResult,
  WebsiteRoomOption,
  WebsiteSearchResult,
} from "@/server/actions/website-booking";
import type { BookingQuote } from "@/lib/website/quote";
import type { WebsiteDictionary } from "@/lib/website/i18n";
import { formatText } from "@/lib/website/i18n";
import { websiteIntlTag, type WebsiteLocale } from "@/lib/website/locale";
import { formatMoneyCents } from "@/lib/invoices/money";
import { addDays, nightsBetween, type WebsiteStay } from "@/lib/website/stay";
import { describeBookingError, describeBookingIssue } from "@/lib/website/messages";
import { trackWebsiteEvent } from "@/lib/website/analytics";
import type { PaymentMode } from "@/lib/website/payment";
import { BookingSummary } from "@/components/website/booking-summary";
import {
  ExtrasPicker,
  FIELD,
  GuestForm,
  LABEL,
  OptionSkeletons,
  RoomOptionCard,
  StepNav,
  type GuestFields,
} from "@/components/website/booking-parts";
import type { BookingBarLimits } from "@/components/website/booking-bar";

type Step = "stay" | "room" | "extras" | "guest" | "review";
type BookingRoomPreview = {
  roomTypeId: string;
  name: string;
  sizeSqm: number | null;
  viewLabel: string | null;
  images: string[];
};

/**
 * The three server actions the engine talks to, injected by the page.
 *
 * They are PROPS rather than imports so the flow can be driven in tests without
 * a database — and so this component states exactly what it is allowed to call.
 * The contracts stay typed: every action revalidates its own input server-side.
 */
export type BookingSearchAction = (input: unknown) => Promise<WebsiteSearchResult>;
export type BookingQuoteAction = (input: unknown) => Promise<WebsiteQuoteResult>;
export type BookingConfirmAction = (input: unknown) => Promise<WebsiteBookingResult>;

const EMPTY_GUEST: GuestFields = {
  first_name: "",
  last_name: "",
  email: "",
  phone: "",
  country: "",
  address: "",
  special_requests: "",
};

export function BookingWizard({
  searchAction,
  quoteAction,
  confirmAction,
  tenantKey,
  locale,
  hotelId,
  dict,
  today,
  currency,
  brandName,
  heroImageUrl,
  roomPreviews,
  initialStay,
  legalHref,
  fallbackStay,
  limits,
  confirmationBase,
  preselect,
  askAddress,
  cancellationPolicy,
}: {
  searchAction: BookingSearchAction;
  quoteAction: BookingQuoteAction;
  confirmAction: BookingConfirmAction;
  tenantKey: string;
  locale: WebsiteLocale;
  hotelId: string;
  dict: WebsiteDictionary;
  today: string;
  currency: string;
  brandName: string;
  heroImageUrl: string | null;
  roomPreviews: BookingRoomPreview[];
  initialStay: WebsiteStay | null;
  /** Legal notice and privacy page, linked next to the booking button. */
  legalHref?: string;
  fallbackStay: WebsiteStay;
  limits: BookingBarLimits;
  confirmationBase: string;
  preselect: { roomTypeId: string | null; ratePlanId: string | null };
  askAddress: boolean;
  cancellationPolicy: string | null;
}) {
  const router = useRouter();
  const idempotencyKey = useRef<string>("");
  if (!idempotencyKey.current) {
    idempotencyKey.current =
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `k-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  }

  const [step, setStep] = useState<Step>(initialStay ? "room" : "stay");
  const [stay, setStay] = useState<WebsiteStay>(initialStay ?? fallbackStay);
  const [draft, setDraft] = useState<WebsiteStay>(initialStay ?? fallbackStay);
  const [options, setOptions] = useState<WebsiteRoomOption[]>([]);
  const [extras, setExtras] = useState<WebsiteExtraOption[]>([]);
  const [paymentModes, setPaymentModes] = useState<PaymentMode[]>(["pay_at_hotel"]);
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("pay_at_hotel");
  const [selection, setSelection] = useState<{ roomTypeId: string; ratePlanId: string } | null>(null);
  const [extraQuantities, setExtraQuantities] = useState<Record<string, number>>({});
  const [guest, setGuest] = useState<GuestFields>(EMPTY_GUEST);
  const [guestErrors, setGuestErrors] = useState<Partial<Record<keyof GuestFields, string>>>({});
  const [quote, setQuote] = useState<BookingQuote | null>(null);
  const [searching, setSearching] = useState(false);
  const [booking, setBooking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchedOnce, setSearchedOnce] = useState(false);

  const money = useMemo(() => {
    const tag = websiteIntlTag(locale);
    return (cents: number) => formatMoneyCents(cents, quote?.currency ?? currency, tag);
  }, [currency, locale, quote?.currency]);

  const stayPayload = useCallback(
    (value: WebsiteStay) => ({
      tenant: tenantKey,
      locale,
      check_in: value.checkIn,
      check_out: value.checkOut,
      adults: value.adults,
      child_ages: value.childAges,
      rooms: value.rooms,
    }),
    [locale, tenantKey],
  );

  const runSearch = useCallback(
    async (value: WebsiteStay, options: { keepError?: boolean } = {}) => {
      setSearching(true);
      // A re-search triggered by a sold-out answer KEEPS that explanation on
      // screen — otherwise the guest is bounced back to the room list with no
      // idea why their booking did not go through.
      if (!options.keepError) setError(null);
      setQuote(null);
      try {
        const result = await searchAction(stayPayload(value));
        setSearchedOnce(true);
        if (!result.ok) {
          setOptions([]);
          setError(result.issue ? describeBookingIssue(result.issue, dict) : describeBookingError(result.error, dict));
          setStep("stay");
          return;
        }
        setOptions(result.options);
        setExtras(result.extras);
        // Arriving from a room page or an offer: pre-select the matching option
        // (cheapest first, as returned by the server) so the guest lands on the
        // step that still needs a decision instead of re-picking the room.
        setSelection((current) => {
          if (current) return current;
          if (!preselect.roomTypeId && !preselect.ratePlanId) return current;
          const match = result.options.find(
            (option) =>
              (!preselect.roomTypeId || option.roomTypeId === preselect.roomTypeId) &&
              (!preselect.ratePlanId || option.ratePlanId === preselect.ratePlanId),
          );
          return match ? { roomTypeId: match.roomTypeId, ratePlanId: match.ratePlanId } : current;
        });
        const modes = result.paymentModes as PaymentMode[];
        setPaymentModes(modes.length ? modes : ["pay_at_hotel"]);
        setPaymentMode((current) => (modes.includes(current) ? current : (modes[0] ?? "pay_at_hotel")));
        setStep("room");
        trackWebsiteEvent("booking_search", {
          hotelId,
          locale,
          checkIn: value.checkIn,
          checkOut: value.checkOut,
          nights: nightsBetween(value.checkIn, value.checkOut),
          adults: value.adults,
          children: value.childAges.length,
          rooms: value.rooms,
        });
      } catch {
        setError(dict.errors.generic);
      } finally {
        setSearching(false);
      }
    },
    [dict, hotelId, locale, preselect.ratePlanId, preselect.roomTypeId, searchAction, stayPayload],
  );

  // Initial search when the visitor arrived with dates from the website's
  // booking bar — the engine never asks for the same dates twice.
  useEffect(() => {
    if (initialStay) void runSearch(initialStay);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the quote authoritative: any change to the selection, the extras or the
  // payment mode is re-priced by the server before it can reach the summary.
  useEffect(() => {
    if (!selection) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      const result = await quoteAction({
        ...stayPayload(stay),
        room_type_id: selection.roomTypeId,
        rate_plan_id: selection.ratePlanId,
        payment_mode: paymentMode,
        extras: Object.entries(extraQuantities)
          .filter(([, quantity]) => quantity > 0)
          .map(([extra_id, quantity]) => ({ extra_id, quantity })),
      });
      if (cancelled) return;
      if (!result.ok) {
        setQuote(null);
        setError(result.issue ? describeBookingIssue(result.issue, dict) : describeBookingError(result.error, dict));
        if (result.error === "sold_out") {
          setSelection(null);
          setStep("room");
          void runSearch(stay, { keepError: true });
        }
        return;
      }
      setError(null);
      setQuote(result.quote);
    })();
    return () => {
      cancelled = true;
    };
  }, [dict, extraQuantities, paymentMode, quoteAction, runSearch, selection, stay, stayPayload]);

  // Funnel completeness: a started-but-unfinished booking is reported once, when
  // the guest leaves the engine. `completed` flips as soon as we redirect, so a
  // successful booking is never counted as an abandonment.
  const completed = useRef(false);
  const funnelState = useRef({ started: false, hotelId, locale, step });
  funnelState.current = { started: Boolean(selection), hotelId, locale, step };
  useEffect(() => {
    const report = () => {
      if (completed.current || !funnelState.current.started) return;
      completed.current = true;
      trackWebsiteEvent("booking_abandoned", {
        hotelId: funnelState.current.hotelId,
        locale: funnelState.current.locale,
        step: funnelState.current.step,
      });
    };
    window.addEventListener("pagehide", report);
    return () => {
      window.removeEventListener("pagehide", report);
      report();
    };
  }, []);

  const selectedOption = useMemo(
    () =>
      options.find(
        (option) => selection && option.roomTypeId === selection.roomTypeId && option.ratePlanId === selection.ratePlanId,
      ) ?? null,
    [options, selection],
  );

  function validateGuest(): boolean {
    const errors: Partial<Record<keyof GuestFields, string>> = {};
    if (!guest.first_name.trim()) errors.first_name = dict.common.required;
    if (!guest.last_name.trim()) errors.last_name = dict.common.required;
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(guest.email.trim())) errors.email = dict.common.required;
    if (guest.phone.trim().length < 5) errors.phone = dict.common.required;
    setGuestErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function confirm() {
    if (!selection || !quote) return;
    if (!validateGuest()) {
      setStep("guest");
      return;
    }
    setBooking(true);
    setError(null);
    try {
      const result = await confirmAction({
        ...stayPayload(stay),
        room_type_id: selection.roomTypeId,
        rate_plan_id: selection.ratePlanId,
        payment_mode: paymentMode,
        extras: Object.entries(extraQuantities)
          .filter(([, quantity]) => quantity > 0)
          .map(([extra_id, quantity]) => ({ extra_id, quantity })),
        first_name: guest.first_name,
        last_name: guest.last_name,
        email: guest.email,
        phone: guest.phone,
        country: guest.country,
        address: guest.address,
        special_requests: guest.special_requests,
        idempotency_key: idempotencyKey.current,
      });
      if (!result.ok) {
        setError(result.issue ? describeBookingIssue(result.issue, dict) : describeBookingError(result.error, dict));
        if (result.error === "sold_out") {
          setSelection(null);
          setStep("room");
          void runSearch(stay, { keepError: true });
        }
        return;
      }
      trackWebsiteEvent("booking_completed", {
        hotelId,
        locale,
        reference: result.reference,
        valueCents: quote.totalCents,
        currency: quote.currency,
        roomTypeId: selection.roomTypeId,
        ratePlanId: selection.ratePlanId,
        rooms: stay.rooms,
        nights: quote.nights,
      });
      completed.current = true;
      router.push(`${confirmationBase}/${result.token}${result.mailSent ? "?mail=sent" : ""}`);
    } catch {
      setError(dict.errors.generic);
    } finally {
      setBooking(false);
    }
  }

  const steps = [
    { key: "stay", label: dict.booking.steps.stay, done: searchedOnce, reachable: true },
    { key: "room", label: dict.booking.steps.room, done: Boolean(selection), reachable: options.length > 0 },
    { key: "extras", label: dict.booking.steps.extras, done: Object.values(extraQuantities).some((q) => q > 0), reachable: Boolean(selection) },
    { key: "guest", label: dict.booking.steps.guest, done: Boolean(guest.email && guest.last_name), reachable: Boolean(selection) },
    { key: "review", label: dict.booking.steps.review, done: false, reachable: Boolean(selection && quote) },
  ];

  const summaryStay = {
    checkIn: stay.checkIn,
    checkOut: stay.checkOut,
    adults: stay.adults,
    children: stay.childAges.length,
    rooms: stay.rooms,
    nights: nightsBetween(stay.checkIn, stay.checkOut),
  };

  const maxAdults = limits.maxAdults && limits.maxAdults > 0 ? limits.maxAdults : 6;
  const maxChildren = limits.couplesOnly ? 0 : limits.maxChildren != null && limits.maxChildren >= 0 ? limits.maxChildren : 4;

  const primaryAction =
    step === "review"
      ? { label: dict.booking.confirm, onClick: () => void confirm(), disabled: !quote, busy: booking }
      : step === "guest"
        ? {
            label: dict.common.continue,
            onClick: () => {
              if (validateGuest()) setStep("review");
            },
            disabled: !quote,
          }
        : step === "extras"
          ? { label: dict.common.continue, onClick: () => setStep("guest"), disabled: !quote }
          : undefined;

  return (
    <div className="mx-auto w-full min-w-0 max-w-7xl overflow-x-clip px-4 pb-28 pt-5 sm:px-8 sm:pt-8 lg:pb-16">
      <header className="relative mb-7 flex w-full min-w-0 min-h-[230px] flex-col justify-end overflow-hidden rounded-[24px] bg-[var(--w-primary)] px-6 py-8 text-white shadow-[0_18px_50px_rgba(18,25,22,0.12)] sm:min-h-[290px] sm:px-12 sm:py-12">
        {heroImageUrl ? <img src={heroImageUrl} alt="" className="absolute inset-0 h-full w-full object-cover" fetchPriority="high" /> : null}
        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/40 to-black/10" aria-hidden />
        <div className="relative z-10">
          <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-white/75">{brandName} · {locale === "de" ? "Direktbuchung" : locale === "tr" ? "Doğrudan rezervasyon" : "Direct booking"}</p>
          <h1 className="website-heading mt-3 max-w-2xl text-4xl sm:text-5xl">{dict.booking.title}</h1>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-white/90 sm:text-base">{dict.booking.subtitle}</p>
        </div>
      </header>

      <div className="mb-6 w-full min-w-0 max-w-full overflow-x-hidden">
        <StepNav steps={steps} current={step} onSelect={(key) => setStep(key as Step)} />
      </div>

      {error ? (
        <p role="alert" className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}
        </p>
      ) : null}

      <div className="grid w-full min-w-0 max-w-full grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="w-full min-w-0 max-w-full">
          {step === "stay" ? (
            <section className="w-full min-w-0 max-w-full rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_16px_50px_rgba(18,25,22,0.05)] sm:p-7">
              <h2 className="website-heading text-xl">{dict.booking.searchTitle}</h2>
              <div className="mt-4 grid min-w-0 grid-cols-1 gap-4 sm:grid-cols-2">
                <label className="block min-w-0">
                  <span className={LABEL}>{dict.bookingBar.checkIn}</span>
                  <input
                    type="date"
                    min={today}
                    value={draft.checkIn}
                    onChange={(event) => {
                      const checkIn = event.target.value;
                      setDraft((current) => ({
                        ...current,
                        checkIn,
                        checkOut: current.checkOut <= checkIn ? addDays(checkIn, 1) : current.checkOut,
                      }));
                    }}
                    className={`${FIELD} mt-1`}
                  />
                </label>
                <label className="block">
                  <span className={LABEL}>{dict.bookingBar.checkOut}</span>
                  <input
                    type="date"
                    min={addDays(draft.checkIn, 1)}
                    value={draft.checkOut}
                    onChange={(event) => setDraft((current) => ({ ...current, checkOut: event.target.value }))}
                    className={`${FIELD} mt-1`}
                  />
                </label>
                <label className="block">
                  <span className={LABEL}>{dict.common.adults}</span>
                  <select
                    value={draft.adults}
                    onChange={(event) => setDraft((current) => ({ ...current, adults: Number(event.target.value) }))}
                    className={`${FIELD} mt-1`}
                  >
                    {Array.from({ length: maxAdults }, (_, index) => index + 1).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className={LABEL}>{dict.bookingBar.rooms}</span>
                  <select
                    value={draft.rooms}
                    onChange={(event) => setDraft((current) => ({ ...current, rooms: Number(event.target.value) }))}
                    className={`${FIELD} mt-1`}
                  >
                    {Array.from({ length: limits.maxRooms }, (_, index) => index + 1).map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                {maxChildren > 0 ? (
                  <label className="block min-w-0 sm:col-span-2">
                    <span className={LABEL}>{dict.common.children}</span>
                    <select
                      value={draft.childAges.length}
                      onChange={(event) => {
                        const count = Number(event.target.value);
                        setDraft((current) => {
                          const ages = current.childAges.slice(0, count);
                          while (ages.length < count) ages.push(8);
                          return { ...current, childAges: ages };
                        });
                      }}
                      className={`${FIELD} mt-1`}
                    >
                      {Array.from({ length: maxChildren + 1 }, (_, index) => index).map((value) => (
                        <option key={value} value={value}>
                          {value}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {draft.childAges.length ? (
                  <div className="min-w-0 sm:col-span-2">
                    <span className={LABEL}>{dict.bookingBar.childrenAges}</span>
                    <div className="mt-1 flex flex-wrap gap-2">
                      {draft.childAges.map((age, index) => (
                        <select
                          key={index}
                          value={age}
                          onChange={(event) =>
                            setDraft((current) => ({
                              ...current,
                              childAges: current.childAges.map((value, position) =>
                                position === index ? Number(event.target.value) : value,
                              ),
                            }))
                          }
                          className="h-11 rounded-lg border border-slate-200 bg-white px-2 text-sm"
                        >
                          {Array.from({ length: 18 }, (_, value) => value).map((value) => (
                            <option key={value} value={value}>
                              {value}
                            </option>
                          ))}
                        </select>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => {
                  setStay(draft);
                  void runSearch(draft);
                }}
                className="mt-5 inline-flex min-h-12 max-w-full items-center justify-center rounded-xl bg-[var(--w-primary)] px-5 text-sm font-semibold uppercase tracking-[0.12em] text-white"
              >
                {dict.bookingBar.search}
              </button>
              {roomPreviews.some((room) => room.images.length > 0) ? (
                <div className="mt-9 border-t border-slate-100 pt-7">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[var(--w-accent)]">
                    {locale === "de" ? "Ein Vorgeschmack auf Ihren Aufenthalt" : locale === "tr" ? "Konaklamanızdan bir ön izleme" : "A glimpse of your stay"}
                  </p>
                  <p className="mt-2 text-sm leading-relaxed text-slate-600">
                    {locale === "de" ? "Entdecken Sie unsere Zimmer. Verfügbarkeit und Preise prüfen wir für Ihre Reisedaten." : locale === "tr" ? "Odalarımızı keşfedin. Müsaitlik ve fiyatlar seçtiğiniz tarihlere göre kontrol edilir." : "Explore the rooms. Availability and prices are checked for your dates."}
                  </p>
                  <div className="mt-5 grid w-full min-w-0 grid-cols-2 gap-3 sm:grid-cols-3">
                    {roomPreviews.filter((room) => room.images.length > 0).slice(0, 3).map((room) => (
                      <div key={room.roomTypeId} className="min-w-0 overflow-hidden rounded-xl bg-[var(--w-surface)]">
                        <img src={room.images[0]} alt={room.name} loading="lazy" className="aspect-[4/3] w-full object-cover" />
                        <div className="p-3">
                          <p className="website-heading text-base leading-tight">{room.name}</p>
                          {room.sizeSqm ? <p className="mt-1 text-xs text-slate-600">{room.sizeSqm} m²</p> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </section>
          ) : null}

          {step === "room" ? (
            <section>
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-3">
                <h2 className="website-heading text-xl">{dict.booking.resultsTitle}</h2>
                <button type="button" onClick={() => setStep("stay")} className="text-sm font-medium text-[var(--w-primary)] underline-offset-4 hover:underline">
                  {dict.booking.modifySearch}
                </button>
              </div>
              <p className="mb-4 text-sm text-slate-600">
                {formatText(dict.booking.resultsHint, { nights: summaryStay.nights, rooms: stay.rooms })}
              </p>
              {searching ? (
                <>
                  <p className="mb-3 text-sm text-slate-500">{dict.booking.searching}</p>
                  <OptionSkeletons />
                </>
              ) : options.length ? (
                <div className="grid gap-4">
                  {options.map((option) => (
                    <RoomOptionCard
                      key={`${option.roomTypeId}-${option.ratePlanId}`}
                      option={option}
                      preview={roomPreviews.find((room) => room.roomTypeId === option.roomTypeId)}
                      dict={dict}
                      money={money}
                      selected={
                        selection?.roomTypeId === option.roomTypeId && selection?.ratePlanId === option.ratePlanId
                      }
                      onSelect={() => {
                        setSelection({ roomTypeId: option.roomTypeId, ratePlanId: option.ratePlanId });
                        trackWebsiteEvent("rate_selected", {
                          hotelId,
                          locale,
                          roomTypeId: option.roomTypeId,
                          roomName: option.roomName,
                          ratePlanId: option.ratePlanId,
                          valueCents: option.totalCents,
                          currency: option.currency,
                        });
                        setStep(extras.length ? "extras" : "guest");
                      }}
                    />
                  ))}
                </div>
              ) : searchedOnce ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center">
                  <p className="text-sm text-slate-600">{dict.booking.noOptions}</p>
                  <button
                    type="button"
                    onClick={() => setStep("stay")}
                    className="mt-4 inline-flex h-11 items-center justify-center rounded-xl bg-[var(--w-primary)] px-6 text-sm font-semibold text-white"
                  >
                    {dict.booking.modifySearch}
                  </button>
                </div>
              ) : (
                <OptionSkeletons />
              )}
            </section>
          ) : null}

          {step === "extras" ? (
            <section>
              <h2 className="website-heading text-xl">{dict.booking.extrasTitle}</h2>
              <p className="mb-4 mt-1 text-sm text-slate-600">{dict.booking.extrasHint}</p>
              <ExtrasPicker
                extras={extras}
                selection={extraQuantities}
                dict={dict}
                money={money}
                onChange={(extraId, quantity) => {
                  setExtraQuantities((current) => {
                    const next = { ...current };
                    if (quantity <= 0) delete next[extraId];
                    else next[extraId] = quantity;
                    return next;
                  });
                  trackWebsiteEvent("extras_selected", { hotelId, locale, extras: [extraId] });
                }}
              />
              <div className="mt-6 flex flex-wrap gap-3">
                <button type="button" onClick={() => setStep("room")} className="h-12 rounded-xl border border-slate-200 px-6 text-sm font-semibold">
                  {dict.common.back}
                </button>
                <button
                  type="button"
                  onClick={() => setStep("guest")}
                  className="h-12 rounded-xl bg-[var(--w-primary)] px-7 text-sm font-semibold uppercase tracking-[0.12em] text-white"
                >
                  {dict.common.continue}
                </button>
              </div>
            </section>
          ) : null}

          {step === "guest" ? (
            <section>
              <h2 className="website-heading text-xl">{dict.booking.guestTitle}</h2>
              <div className="mt-4">
                <GuestForm value={guest} onChange={setGuest} dict={dict} askAddress={askAddress} errors={guestErrors} />
              </div>
              <div className="mt-6 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setStep(extras.length ? "extras" : "room")}
                  className="h-12 rounded-xl border border-slate-200 px-6 text-sm font-semibold"
                >
                  {dict.common.back}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (validateGuest()) {
                      setStep("review");
                      trackWebsiteEvent("booking_started", { hotelId, locale, step: "review" });
                    }
                  }}
                  className="h-12 rounded-xl bg-[var(--w-primary)] px-7 text-sm font-semibold uppercase tracking-[0.12em] text-white"
                >
                  {dict.common.continue}
                </button>
              </div>
            </section>
          ) : null}

          {step === "review" ? (
            <section className="space-y-5">
              <h2 className="website-heading text-xl">{dict.booking.steps.review}</h2>
              {selectedOption ? (
                <div className="rounded-2xl border border-slate-200 bg-white p-5">
                  <p className="font-medium text-slate-900">{selectedOption.roomName}</p>
                  <p className="text-sm text-slate-600">
                    {localizeHotelTerm(selectedOption.rateName, locale)}
                    {selectedOption.boardLabel ? ` · ${localizeHotelTerm(selectedOption.boardLabel, locale)}` : ""}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    {formatHotelDateRange(stay.checkIn, stay.checkOut, locale)} · {summaryStay.nights}{" "}
                    {summaryStay.nights === 1 ? dict.common.night : dict.common.nights} · {stay.rooms} {dict.common.rooms}
                  </p>
                </div>
              ) : null}
              <div className="rounded-2xl border border-slate-200 bg-white p-5 text-sm">
                <p className="font-medium text-slate-900">
                  {guest.first_name} {guest.last_name}
                </p>
                <p className="text-slate-600">{guest.email}</p>
                <p className="text-slate-600">{guest.phone}</p>
                {guest.special_requests ? <p className="mt-2 text-slate-600">{guest.special_requests}</p> : null}
                <button
                  type="button"
                  onClick={() => setStep("guest")}
                  className="mt-3 text-sm font-medium text-[var(--w-primary)] underline-offset-4 hover:underline"
                >
                  {dict.booking.change}
                </button>
              </div>
              <p className="text-xs leading-relaxed text-slate-600">
                {dict.booking.agree}
                {legalHref ? (
                  <>
                    {" "}
                    <a href={legalHref} target="_blank" rel="noopener" className="font-medium text-[var(--w-primary)] underline underline-offset-4">{dict.footer.legal}</a>
                  </>
                ) : null}
              </p>
              <button
                type="button"
                onClick={() => void confirm()}
                disabled={!quote || booking}
                className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-[var(--w-accent)] px-7 text-sm font-semibold uppercase tracking-[0.12em] text-[#1b1b1b] disabled:opacity-60 sm:w-auto"
              >
                {booking ? dict.booking.confirming : dict.booking.confirm}
              </button>
            </section>
          ) : null}
        </div>

        <BookingSummary
          quote={quote}
          stay={searchedOnce ? summaryStay : null}
          dict={dict}
          locale={locale}
          money={money}
          paymentModes={paymentModes}
          paymentMode={paymentMode}
          onPaymentMode={setPaymentMode}
          cancellationPolicy={selectedOption?.cancellationPolicy ?? cancellationPolicy}
          action={primaryAction}
        />
      </div>
    </div>
  );
}
