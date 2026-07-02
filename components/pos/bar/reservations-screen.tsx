"use client";

// Rezervasyon screen: read-only list of active PMS reservations (in-house and
// confirmed) with folio balances — the source list for room charges.

import type { BarPosController } from "@/components/pos/bar/bar-pos-app";
import { PosBadge, PosButton, PosCard, PosSectionTitle } from "@/components/pos/bar/primitives";
import { PosIcon } from "@/components/pos/bar/icons";

export function ReservationsScreen({ ctrl }: { ctrl: BarPosController }) {
  const { s, money } = ctrl;
  const query = ctrl.searchQuery.trim().toLocaleLowerCase("tr");
  const rows = ctrl.data.reservations.filter((reservation) => {
    if (!query) return true;
    return `${reservation.roomNumber ?? ""} ${reservation.guestName}`.toLocaleLowerCase("tr").includes(query);
  });

  return (
    <PosCard className="min-h-0 overflow-auto p-3">
      <PosSectionTitle>{s.reservations.title}</PosSectionTitle>
      <p className="-mt-2 mb-3 text-xs text-[var(--pos-text-dim)]">{s.reservations.subtitle}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--pos-text-dim)]">{s.reservations.empty}</p>
      ) : (
        <table className="w-full min-w-[720px] border-separate border-spacing-y-1 text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-[var(--pos-text-faint)]">
              <th className="pb-2 font-medium">{s.reservations.roomCol}</th>
              <th className="pb-2 font-medium">{s.reservations.guestCol}</th>
              <th className="pb-2 font-medium">{s.reservations.checkInCol}</th>
              <th className="pb-2 font-medium">{s.reservations.checkOutCol}</th>
              <th className="pb-2 text-right font-medium">{s.reservations.guestsCol}</th>
              <th className="pb-2 text-right font-medium">{s.reservations.balanceCol}</th>
              <th className="pb-2 pl-3 font-medium">{s.reservations.statusCol}</th>
              <th className="pb-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((reservation) => (
              <tr key={reservation.id} className="rounded-xl bg-[var(--pos-card)]/35 shadow-[inset_0_0_0_1px_var(--pos-border)]">
                <td className="rounded-l-xl py-2 pl-3">
                  <span className="bar-pos-serif text-base text-[var(--pos-accent-text)]">{reservation.roomNumber ?? "—"}</span>
                  {reservation.roomCategory ? (
                    <span className="ml-2 text-[11px] text-[var(--pos-text-dim)]">{reservation.roomCategory}</span>
                  ) : null}
                </td>
                <td className="max-w-0 truncate py-2 text-[var(--pos-text)]">
                  {reservation.guestName}
                  {reservation.vip ? (
                    <PosBadge tone="gold" className="ml-2">
                      {s.roomCharge.vip}
                    </PosBadge>
                  ) : null}
                </td>
                <td className="py-2 tabular-nums text-[var(--pos-text-dim)]">{ctrl.formatDate(reservation.checkIn)}</td>
                <td className="py-2 tabular-nums text-[var(--pos-text-dim)]">{ctrl.formatDate(reservation.checkOut)}</td>
                <td className="py-2 text-right tabular-nums">{reservation.adults + reservation.children}</td>
                <td className="py-2 text-right font-semibold tabular-nums">{money(reservation.balanceCents)}</td>
                <td className="py-2 pl-3">
                  <PosBadge tone={reservation.status === "checked_in" ? "green" : "dim"}>
                    {reservation.status === "checked_in" ? s.reservations.checkedIn : s.reservations.confirmed}
                  </PosBadge>
                </td>
                <td className="rounded-r-xl py-2 pl-2 pr-2 text-right">
                  <PosButton
                    variant="gold" className="min-h-9 px-3 text-xs"
                    onClick={() => {
                      ctrl.setSelectedReservationId(reservation.id);
                      ctrl.goto("roomCharge");
                    }}
                  >
                    <PosIcon name="bell" /> {s.reservations.chargeThis}
                  </PosButton>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </PosCard>
  );
}
