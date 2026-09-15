/* eslint-disable @next/next/no-img-element */
"use client";

// Presentational pieces of the booking engine. They own no data flow: the
// wizard passes in server-computed values and receives callbacks, so the money
// on screen is always the money the server calculated.

import type { WebsiteDictionary } from "@/lib/website/i18n";
import { formatText } from "@/lib/website/i18n";
import type { WebsiteRoomOption, WebsiteExtraOption } from "@/server/actions/website-booking";

export const FIELD =
  "h-12 w-full rounded-xl border border-slate-200 bg-white px-3 text-[15px] text-slate-900 outline-none transition focus:border-[var(--w-primary)] focus:ring-2 focus:ring-[var(--w-primary)]/15";
export const LABEL = "text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500";

export type Money = (cents: number) => string;

export function StepNav({
  steps,
  current,
  onSelect,
}: {
  steps: { key: string; label: string; done: boolean; reachable: boolean }[];
  current: string;
  onSelect: (key: string) => void;
}) {
  return (
    <ol className="flex flex-wrap items-center gap-x-2 gap-y-2 text-xs font-medium">
      {steps.map((step, index) => {
        const active = step.key === current;
        return (
          <li key={step.key} className="flex items-center gap-2">
            <button
              type="button"
              disabled={!step.reachable}
              onClick={() => onSelect(step.key)}
              className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 transition ${
                active
                  ? "bg-[var(--w-primary)] text-white"
                  : step.reachable
                    ? "bg-slate-100 text-slate-700 hover:bg-slate-200"
                    : "bg-slate-50 text-slate-400"
              }`}
            >
              <span
                className={`inline-flex h-5 w-5 items-center justify-center rounded-full text-[10px] ${
                  active ? "bg-white/20" : step.done ? "bg-[var(--w-accent)] text-[#1b1b1b]" : "bg-white"
                }`}
              >
                {step.done && !active ? "✓" : index + 1}
              </span>
              {step.label}
            </button>
            {index < steps.length - 1 ? <span className="text-slate-300">—</span> : null}
          </li>
        );
      })}
    </ol>
  );
}

export function RoomOptionCard({
  option,
  dict,
  money,
  selected,
  onSelect,
}: {
  option: WebsiteRoomOption;
  dict: WebsiteDictionary;
  money: Money;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-white transition ${
        selected ? "border-[var(--w-primary)] ring-2 ring-[var(--w-primary)]/15" : "border-slate-200"
      }`}
    >
      <div className="grid sm:grid-cols-[minmax(0,240px)_1fr]">
        <div className="relative h-44 bg-[var(--w-primary)]/10 sm:h-full">
          {option.imageUrl ? (
            <img src={option.imageUrl} alt={option.roomName} loading="lazy" decoding="async" className="h-full w-full object-cover" />
          ) : (
            <div aria-hidden className="h-full w-full bg-[linear-gradient(135deg,var(--w-primary)_0%,var(--w-accent)_120%)] opacity-90" />
          )}
        </div>
        <div className="flex flex-col gap-3 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="website-heading text-xl">{option.roomName}</h3>
              <p className="mt-1 text-sm text-slate-600">
                {option.rateName}
                {option.boardLabel ? ` · ${option.boardLabel}` : ""}
              </p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-semibold text-[var(--w-primary)]">{money(option.totalCents)}</p>
              <p className="text-xs text-slate-500">{dict.common.taxesIncluded}</p>
              <p className="text-xs text-slate-500">
                {money(option.perNightCents)} {dict.common.perNight}
              </p>
            </div>
          </div>

          {option.description ? <p className="line-clamp-2 text-sm text-slate-600">{option.description}</p> : null}

          <ul className="flex flex-wrap gap-2 text-xs text-slate-600">
            <li className="rounded-full bg-slate-100 px-2.5 py-1">
              {formatText(dict.rooms.upToGuests, { count: option.maxTotal })}
            </li>
            <li className={`rounded-full px-2.5 py-1 ${option.refundable ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"}`}>
              {option.refundable ? dict.booking.refundable : dict.booking.nonRefundable}
            </li>
            {option.availableRooms <= 3 ? (
              <li className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">
                {formatText(dict.booking.roomsLeft, { count: option.availableRooms })}
              </li>
            ) : null}
            {option.amenities.slice(0, 3).map((amenity) => (
              <li key={amenity} className="rounded-full bg-slate-100 px-2.5 py-1">
                {amenity}
              </li>
            ))}
          </ul>

          {option.cancellationPolicy ? (
            <p className="text-xs leading-relaxed text-slate-500">{option.cancellationPolicy}</p>
          ) : null}

          <button
            type="button"
            onClick={onSelect}
            className={`mt-auto inline-flex h-12 items-center justify-center rounded-xl px-6 text-sm font-semibold uppercase tracking-[0.12em] transition ${
              selected ? "bg-[var(--w-accent)] text-[#1b1b1b]" : "bg-[var(--w-primary)] text-white hover:opacity-90"
            }`}
          >
            {selected ? dict.booking.selected : dict.booking.select}
          </button>
        </div>
      </div>
    </article>
  );
}

export function ExtrasPicker({
  extras,
  selection,
  onChange,
  dict,
  money,
}: {
  extras: WebsiteExtraOption[];
  selection: Record<string, number>;
  onChange: (extraId: string, quantity: number) => void;
  dict: WebsiteDictionary;
  money: Money;
}) {
  if (!extras.length) {
    return <p className="rounded-2xl border border-dashed border-slate-300 p-6 text-sm text-slate-500">{dict.booking.extrasEmpty}</p>;
  }
  return (
    <ul className="grid gap-3">
      {extras.map((extra) => {
        const quantity = selection[extra.id] ?? 0;
        const active = quantity > 0;
        return (
          <li
            key={extra.id}
            className={`flex flex-wrap items-center justify-between gap-4 rounded-2xl border p-4 transition ${
              active ? "border-[var(--w-primary)] bg-[var(--w-primary)]/5" : "border-slate-200 bg-white"
            }`}
          >
            <div className="min-w-[12rem] flex-1">
              <p className="font-medium text-slate-900">{extra.name}</p>
              {extra.description ? <p className="mt-1 text-sm text-slate-600">{extra.description}</p> : null}
              <p className="mt-1 text-sm font-semibold text-[var(--w-primary)]">{money(extra.priceCents)}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="-"
                onClick={() => onChange(extra.id, Math.max(0, quantity - 1))}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-lg"
              >
                −
              </button>
              <span className="w-8 text-center text-sm font-semibold">{quantity}</span>
              <button
                type="button"
                aria-label="+"
                onClick={() => onChange(extra.id, Math.min(extra.maxQuantity, quantity + 1))}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-lg"
              >
                +
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

export type GuestFields = {
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  country: string;
  address: string;
  special_requests: string;
};

export function GuestForm({
  value,
  onChange,
  dict,
  askAddress,
  errors,
}: {
  value: GuestFields;
  onChange: (next: GuestFields) => void;
  dict: WebsiteDictionary;
  askAddress: boolean;
  errors: Partial<Record<keyof GuestFields, string>>;
}) {
  const set = (key: keyof GuestFields) => (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    onChange({ ...value, [key]: event.target.value });

  const field = (key: keyof GuestFields, label: string, type = "text", required = false) => (
    <label className="block">
      <span className={LABEL}>
        {label} {required ? "*" : <span className="normal-case tracking-normal text-slate-400">({dict.common.optional})</span>}
      </span>
      <input
        type={type}
        required={required}
        value={value[key]}
        onChange={set(key)}
        autoComplete={
          key === "first_name" ? "given-name" : key === "last_name" ? "family-name" : key === "email" ? "email" : key === "phone" ? "tel" : "off"
        }
        aria-invalid={errors[key] ? "true" : undefined}
        className={`${FIELD} mt-1 ${errors[key] ? "border-rose-400" : ""}`}
      />
      {errors[key] ? <span className="mt-1 block text-xs text-rose-600">{errors[key]}</span> : null}
    </label>
  );

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {field("first_name", dict.booking.firstName, "text", true)}
      {field("last_name", dict.booking.lastName, "text", true)}
      {field("email", dict.booking.email, "email", true)}
      {field("phone", dict.booking.phone, "tel", true)}
      {field("country", dict.booking.country)}
      {askAddress ? field("address", dict.booking.address) : null}
      <label className="block sm:col-span-2">
        <span className={LABEL}>{dict.booking.specialRequests}</span>
        <textarea
          rows={3}
          value={value.special_requests}
          onChange={set("special_requests")}
          className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-[15px] outline-none focus:border-[var(--w-primary)] focus:ring-2 focus:ring-[var(--w-primary)]/15"
        />
        <span className="mt-1 block text-xs text-slate-500">{dict.booking.specialRequestsHint}</span>
      </label>
    </div>
  );
}

export function OptionSkeletons({ count = 3 }: { count?: number }) {
  return (
    <div className="grid gap-4" aria-hidden>
      {Array.from({ length: count }, (_, index) => (
        <div key={index} className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
          <div className="grid sm:grid-cols-[minmax(0,240px)_1fr]">
            <div className="h-44 animate-pulse bg-slate-200/70 sm:h-full" />
            <div className="space-y-3 p-5">
              <div className="h-5 w-2/5 animate-pulse rounded bg-slate-200/70" />
              <div className="h-4 w-3/5 animate-pulse rounded bg-slate-200/60" />
              <div className="h-4 w-4/5 animate-pulse rounded bg-slate-200/50" />
              <div className="h-12 w-40 animate-pulse rounded-xl bg-slate-200/60" />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
