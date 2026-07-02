"use client";

// Oda Hesabı screen: guest/room search + room list on the left, guest card,
// process steps, posting category, history and folio note in the middle, and
// the order being transferred (open check or current cart) on the right.
// The transfer posts real folio entries via the existing settle logic.

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";
import type { BarPosReservation } from "@/lib/pos/bar-types";
import { checkTotalsOf, type BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosDot, PosRow, PosSectionTitle, ProductGlyph } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";

function nightsBetween(checkIn: string, checkOut: string): number {
  const ms = new Date(`${checkOut}T00:00:00Z`).getTime() - new Date(`${checkIn}T00:00:00Z`).getTime();
  return Math.max(0, Math.round(ms / 86400000));
}

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toLocaleUpperCase("tr"))
    .join("");
}

export function RoomChargeScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money } = ctrl;
  const [roomQuery, setRoomQuery] = useState("");
  const [nameQuery, setNameQuery] = useState("");
  const [category, setCategory] = useState<"bar" | "minibar" | "other">("bar");
  const [signatureTaken, setSignatureTaken] = useState(false);
  const [folioNote, setFolioNote] = useState("");

  const reservations = ctrl.data.reservations;
  const filtered = useMemo(() => {
    const room = roomQuery.trim().toLocaleLowerCase("tr");
    const name = nameQuery.trim().toLocaleLowerCase("tr");
    return reservations.filter((reservation) => {
      if (room && !(reservation.roomNumber ?? "").toLocaleLowerCase("tr").includes(room)) return false;
      if (name && !reservation.guestName.toLocaleLowerCase("tr").includes(name)) return false;
      return true;
    });
  }, [reservations, roomQuery, nameQuery]);

  const guest: BarPosReservation | null = reservations.find((reservation) => reservation.id === ctrl.selectedReservationId) ?? null;

  // Source order: an explicitly selected open check wins; otherwise the cart.
  const sourceCheck = ctrl.checks.find((check) => check.id === ctrl.payCheckId) ?? null;
  const useCart = !sourceCheck && ctrl.cart.length > 0;
  const sourceTotals = sourceCheck
    ? { itemsGrossCents: checkTotalsOf(sourceCheck).grossCents, serviceCents: 0, discountCents: 0, vatCents: checkTotalsOf(sourceCheck).vatCents, totalCents: checkTotalsOf(sourceCheck).grossCents }
    : ctrl.cartTotals;
  const hasOrder = Boolean(sourceCheck) || useCart;

  const roomTransfers = ctrl.data.daily.recent.filter((entry) => entry.method === "room");

  async function transfer() {
    if (!guest) {
      ctrl.toastErr(s.roomCharge.selectGuestFirst);
      return;
    }
    if (sourceCheck) {
      const ok = await ctrl.settleCheck(sourceCheck.id, "room", { reservationId: guest.id });
      if (ok) ctrl.toastOk(s.roomCharge.transferred);
      return;
    }
    if (useCart) {
      await ctrl.sendOrderToRoom();
      return;
    }
    ctrl.toastErr(s.roomCharge.selectOrderFirst);
  }

  const stepStates = [Boolean(guest), Boolean(guest && !guest.folioLocked), signatureTaken, false];
  const stepLabels: [string, string][] = [
    [s.roomCharge.step1, s.roomCharge.step1Hint],
    [s.roomCharge.step2, s.roomCharge.step2Hint],
    [s.roomCharge.step3, s.roomCharge.step3Hint],
    [s.roomCharge.step4, s.roomCharge.step4Hint],
  ];

  return (
    <div className="grid h-full min-h-0 gap-3 lg:grid-cols-[minmax(240px,290px)_1fr_minmax(300px,350px)]">
      {/* Column 1: search + room list + policy */}
      <div className="flex min-h-0 flex-col gap-3 overflow-auto">
        <PosCard className="p-4">
          <PosSectionTitle>{s.roomCharge.searchTitle}</PosSectionTitle>
          <label className="mb-2 block text-xs text-[var(--pos-text-dim)]">
            {s.roomCharge.roomNumber}
            <input
              value={roomQuery}
              onChange={(event) => setRoomQuery(event.target.value)}
              inputMode="numeric"
              placeholder="312"
              className="mt-1 h-11 w-full rounded-xl border px-3 text-sm outline-none focus:border-[var(--pos-border-active)]"
            />
          </label>
          <label className="block text-xs text-[var(--pos-text-dim)]">
            {s.roomCharge.guestName}
            <input
              value={nameQuery}
              onChange={(event) => setNameQuery(event.target.value)}
              placeholder={s.roomCharge.guestNamePlaceholder}
              className="mt-1 h-11 w-full rounded-xl border px-3 text-sm outline-none focus:border-[var(--pos-border-active)]"
            />
          </label>
        </PosCard>

        <PosCard className="min-h-0 flex-1 p-4">
          <PosSectionTitle>{s.roomCharge.roomList}</PosSectionTitle>
          {filtered.length === 0 ? (
            <p className="text-sm text-[var(--pos-text-dim)]">{s.roomCharge.noGuests}</p>
          ) : (
            <ul className="space-y-1.5">
              {filtered.slice(0, 30).map((reservation) => {
                const active = ctrl.selectedReservationId === reservation.id;
                return (
                  <li key={reservation.id}>
                    <button
                      type="button"
                      onClick={() => ctrl.setSelectedReservationId(reservation.id)}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition",
                        active
                          ? "border-[var(--pos-border-active)] bg-[image:var(--pos-active-bg)] shadow-[var(--pos-active-shadow)]"
                          : "border-[var(--pos-border)] bg-[var(--pos-card)]/50 hover:border-[var(--pos-border-strong)]",
                      )}
                    >
                      <PosIcon name="bed" className="h-5 w-5 shrink-0 text-[var(--pos-accent)]" />
                      <span className="min-w-0 flex-1">
                        <span className={cn("block truncate text-sm font-semibold", active ? "text-[var(--pos-accent-text)]" : "text-[var(--pos-text)]")}>
                          {reservation.roomNumber ? `${s.roomCharge.room} ${reservation.roomNumber}` : reservation.guestName}
                        </span>
                        <span className="block truncate text-[11px] text-[var(--pos-text-dim)]">
                          {reservation.roomCategory ?? reservation.guestName}
                        </span>
                      </span>
                      <span className={cn("shrink-0 text-[11px] font-semibold", reservation.status === "checked_in" ? "text-[var(--pos-red)]" : "text-[var(--pos-green)]")}>
                        {reservation.status === "checked_in" ? s.roomCharge.occupied : s.roomCharge.available}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </PosCard>

        <PosCard className="p-4">
          <PosSectionTitle>{s.roomCharge.policyTitle}</PosSectionTitle>
          <ul className="space-y-1.5 text-[12px] leading-relaxed text-[var(--pos-text-dim)]">
            {[s.roomCharge.policy1, s.roomCharge.policy2, s.roomCharge.policy3, s.roomCharge.policy4, s.roomCharge.policy5].map((line) => (
              <li key={line} className="flex gap-2">
                <span aria-hidden className="text-[var(--pos-accent)]">✦</span>
                {line}
              </li>
            ))}
          </ul>
        </PosCard>
      </div>

      {/* Column 2: guest info + steps + category + history + note */}
      <div className="flex min-h-0 flex-col gap-3 overflow-auto">
        <PosCard glow className="p-4">
          <PosSectionTitle>{s.roomCharge.guestInfo}</PosSectionTitle>
          {!guest ? (
            <p className="py-4 text-sm text-[var(--pos-text-dim)]">{s.roomCharge.selectGuestFirst}</p>
          ) : (
            <div>
              <div className="flex items-start gap-3">
                <span className="bar-pos-serif flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-[var(--pos-border-strong)] bg-[var(--pos-accent-bg)] text-xl text-[var(--pos-accent-text)]">
                  {initials(guest.guestName)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-lg font-semibold text-[var(--pos-text)]">{guest.guestName}</p>
                  <p className="truncate text-xs text-[var(--pos-text-dim)]">{[guest.phone, guest.email].filter(Boolean).join(" · ") || "—"}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                    {guest.vip ? <PosBadge tone="gold">{s.roomCharge.vip}</PosBadge> : null}
                    <PosBadge tone="dim">
                      {guest.adults} {s.roomCharge.adults}
                    </PosBadge>
                    {guest.folioLocked ? <PosBadge tone="red">{s.roomCharge.folioLocked}</PosBadge> : null}
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-[11px] text-[var(--pos-text-dim)]">{s.roomCharge.room}</p>
                  <p className="bar-pos-serif text-2xl text-[var(--pos-accent-text)]">{guest.roomNumber ?? "—"}</p>
                  <p className="text-[11px] text-[var(--pos-text-dim)]">{guest.roomCategory ?? ""}</p>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-3 gap-2 border-t border-[var(--pos-border)] pt-3 text-sm">
                <div>
                  <p className="text-[11px] text-[var(--pos-text-dim)]">{s.roomCharge.checkIn}</p>
                  <p className="font-medium tabular-nums">{ctrl.formatDate(guest.checkIn)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--pos-text-dim)]">{s.roomCharge.checkOut}</p>
                  <p className="font-medium tabular-nums">{ctrl.formatDate(guest.checkOut)}</p>
                </div>
                <div>
                  <p className="text-[11px] text-[var(--pos-text-dim)]">{s.roomCharge.nights}</p>
                  <p className="font-medium tabular-nums">{nightsBetween(guest.checkIn, guest.checkOut)}</p>
                </div>
              </div>

              <div className="mt-3 space-y-2 border-t border-[var(--pos-border)] pt-3">
                <PosRow
                  label={s.roomCharge.paymentGuarantee}
                  value={
                    guest.status === "checked_in" ? (
                      <span className="flex items-center gap-1.5 text-[var(--pos-green)]">
                        <PosDot tone="green" /> {s.roomCharge.approved}
                      </span>
                    ) : (
                      s.roomCharge.notOnFile
                    )
                  }
                />
                <PosRow label={s.roomCharge.folioBalance} value={money(guest.balanceCents)} tone="gold" strong />
                <PosRow label={s.roomCharge.authorizedBy} value={s.roomCharge.reception} />
              </div>
            </div>
          )}
        </PosCard>

        <PosCard className="p-4">
          <PosSectionTitle>{s.roomCharge.steps}</PosSectionTitle>
          <div className="grid grid-cols-2 gap-2 xl:grid-cols-4">
            {stepLabels.map(([label, hint], index) => {
              const done = stepStates[index];
              const isSignature = index === 2;
              return (
                <button
                  key={label}
                  type="button"
                  disabled={!isSignature}
                  onClick={isSignature ? () => setSignatureTaken((value) => !value) : undefined}
                  className={cn(
                    "rounded-xl border p-3 text-left transition",
                    done ? "border-[rgba(79,206,141,0.4)] bg-[rgba(79,206,141,0.07)]" : "border-[var(--pos-border)] bg-[var(--pos-card)]/50",
                    isSignature && "cursor-pointer hover:border-[var(--pos-border-active)]",
                  )}
                >
                  <span
                    className={cn(
                      "mb-1.5 flex h-7 w-7 items-center justify-center rounded-full border text-xs font-bold",
                      done
                        ? "border-[var(--pos-green)] bg-[var(--pos-green-soft)] text-[var(--pos-green)]"
                        : "border-[var(--pos-border-strong)] text-[var(--pos-accent-text)]",
                    )}
                  >
                    {done ? "✓" : index + 1}
                  </span>
                  <p className="text-[13px] font-semibold text-[var(--pos-text)]">{label}</p>
                  <p className="mt-0.5 text-[11px] leading-snug text-[var(--pos-text-dim)]">{hint}</p>
                </button>
              );
            })}
          </div>
        </PosCard>

        <div className="grid gap-3 xl:grid-cols-2">
          <PosCard className="p-4">
            <PosSectionTitle>{s.roomCharge.postingCategory}</PosSectionTitle>
            <div className="space-y-1.5">
              {(
                [
                  ["bar", s.roomCharge.barCharge],
                  ["minibar", s.roomCharge.minibar],
                  ["other", s.roomCharge.otherCharge],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className={cn(
                    "flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 text-sm transition",
                    category === key
                      ? "border-[var(--pos-border-active)] bg-[image:var(--pos-active-bg)] text-[var(--pos-accent-text)]"
                      : "border-[var(--pos-border)] text-[var(--pos-text-dim)] hover:border-[var(--pos-border-strong)]",
                  )}
                >
                  <input
                    type="radio"
                    name="posting-category"
                    checked={category === key}
                    onChange={() => setCategory(key)}
                    className="sr-only"
                  />
                  <span
                    aria-hidden
                    className={cn(
                      "flex h-4 w-4 items-center justify-center rounded-full border",
                      category === key ? "border-[var(--pos-border-active)]" : "border-[var(--pos-border-strong)]",
                    )}
                  >
                    {category === key ? <span className="h-2 w-2 rounded-full bg-[var(--pos-accent)]" /> : null}
                  </span>
                  {label}
                </label>
              ))}
            </div>
          </PosCard>

          <PosCard className="p-4">
            <PosSectionTitle>{s.roomCharge.history}</PosSectionTitle>
            {roomTransfers.length === 0 ? (
              <p className="text-sm text-[var(--pos-text-dim)]">—</p>
            ) : (
              <ul className="space-y-1.5 text-sm">
                {roomTransfers.slice(0, 4).map((entry) => (
                  <li key={entry.id} className="flex items-center justify-between gap-2 rounded-lg border border-[var(--pos-border)] px-3 py-2">
                    <span className="tabular-nums text-[var(--pos-text-dim)]">
                      {ctrl.formatDate(entry.settledAt)} {ctrl.formatTime(entry.settledAt)}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--pos-text)]">{money(entry.totalCents)}</span>
                  </li>
                ))}
              </ul>
            )}
            <button
              type="button"
              onClick={() => ctrl.goto("reports")}
              className="mt-2 w-full rounded-xl border border-[var(--pos-border)] py-2 text-xs font-semibold text-[var(--pos-text-dim)] transition hover:border-[var(--pos-border-active)] hover:text-[var(--pos-accent-text)]"
            >
              {s.roomCharge.allHistory}
            </button>
          </PosCard>
        </div>

        <PosCard className="p-4">
          <PosSectionTitle>{s.roomCharge.folioNote}</PosSectionTitle>
          <textarea
            value={folioNote}
            onChange={(event) => setFolioNote(event.target.value)}
            rows={2}
            maxLength={150}
            placeholder={s.roomCharge.folioNotePlaceholder}
            className="w-full rounded-xl border p-2.5 text-sm outline-none focus:border-[var(--pos-border-active)]"
          />
          <p className="mt-0.5 text-right text-[10px] tabular-nums text-[var(--pos-text-faint)]">{folioNote.length}/150</p>
        </PosCard>
      </div>

      {/* Column 3: order to transfer */}
      <div className="flex min-h-0 flex-col gap-3 overflow-auto">
        <PosCard glow className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-[var(--pos-border)] px-4 py-3.5">
            <h2 className="text-base font-semibold text-[var(--pos-text)]">{s.roomCharge.orderToTransfer}</h2>
            <p className="mt-0.5 text-xs text-[var(--pos-text-dim)]">
              {s.roomCharge.source}:{" "}
              <span className="font-semibold text-[var(--pos-accent-text)]">
                {sourceCheck ? sourceCheck.tableLabel ?? s.payments.openChecks : useCart ? s.order.activeOrder : "—"}
              </span>
            </p>
          </div>

          <div className="min-h-0 flex-1 overflow-auto px-4 py-3">
            {!hasOrder ? (
              <div>
                <p className="text-sm text-[var(--pos-text-dim)]">{s.roomCharge.noOrder}</p>
                {ctrl.checks.length > 0 ? (
                  <div className="mt-3">
                    <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">
                      {s.roomCharge.openOrders}
                    </p>
                    <ul className="space-y-1.5">
                      {ctrl.checks.map((check) => (
                        <li key={check.id}>
                          <button
                            type="button"
                            onClick={() => ctrl.setPayCheckId(check.id)}
                            className="flex w-full items-center justify-between gap-2 rounded-xl border border-[var(--pos-border)] px-3 py-2.5 text-sm transition hover:border-[var(--pos-border-active)]"
                          >
                            <span className="truncate font-medium text-[var(--pos-text)]">{check.tableLabel ?? "—"}</span>
                            <span className="shrink-0 tabular-nums text-[var(--pos-accent-text)]">{money(checkTotalsOf(check).grossCents)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ) : (
              <ul className="space-y-2">
                {(sourceCheck
                  ? sourceCheck.items.map((item) => ({
                      key: item.id,
                      icon: ctrl.iconFor(item.description),
                      name: item.description,
                      quantity: item.quantity,
                      totalCents: item.lineGrossCents,
                    }))
                  : ctrl.cart.map((line) => ({
                      key: line.key,
                      icon: line.product.icon,
                      name: line.product.name,
                      quantity: line.quantity,
                      totalCents: Math.round(line.unitPriceCents * line.quantity),
                    }))
                ).map((row) => (
                  <li key={row.key} className="flex items-center gap-2.5">
                    <ProductGlyph icon={row.icon} className="h-10 w-10 shrink-0 text-lg" />
                    <span className="min-w-0 flex-1 truncate text-sm text-[var(--pos-text)]">{row.name}</span>
                    <span className="shrink-0 text-xs tabular-nums text-[var(--pos-text-dim)]">× {row.quantity}</span>
                    <span className="shrink-0 text-sm font-semibold tabular-nums">{money(row.totalCents)}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="space-y-1.5 border-t border-[var(--pos-border)] px-4 py-3">
            <p className="mb-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-[var(--pos-text-dim)]">{s.roomCharge.orderSummary}</p>
            <PosRow label={s.payments.subtotal} value={money(sourceTotals.itemsGrossCents)} />
            {sourceTotals.serviceCents > 0 ? (
              <PosRow label={`${s.payments.serviceCharge} (%${ctrl.serviceRatePercent})`} value={money(sourceTotals.serviceCents)} />
            ) : null}
            {sourceTotals.discountCents > 0 ? (
              <PosRow label={s.payments.discount} value={`−${money(sourceTotals.discountCents)}`} tone="red" />
            ) : null}
            <PosRow label={s.payments.vat} value={money(sourceTotals.vatCents)} />
            <div className="flex items-center justify-between border-t border-[var(--pos-border)] pt-2">
              <span className="text-sm font-bold tracking-wide">{s.roomCharge.grandTotal}</span>
              <span className="bar-pos-serif text-2xl font-semibold tabular-nums text-[var(--pos-accent-text)]">
                {money(sourceTotals.totalCents)}
              </span>
            </div>
          </div>

          <div className="border-t border-[var(--pos-border)] px-4 py-3.5">
            <PosButton
              variant="gold"
              className="min-h-13 w-full text-base"
              disabled={!guest || !hasOrder || ctrl.busy || Boolean(guest?.folioLocked)}
              onClick={() => void transfer()}
            >
              <PosIcon name="bell" /> {ctrl.busy ? s.roomCharge.transferring : s.roomCharge.transfer}
            </PosButton>
          </div>
        </PosCard>
      </div>
    </div>
  );
}
