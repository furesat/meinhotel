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
    <PosCard className="min-h-0 overflow-auto p-4">
      <PosSectionTitle>{s.reservations.title}</PosSectionTitle>
      <p className="-mt-2 mb-3 text-xs text-[var(--pos-text-dim)]">{s.reservations.subtitle}</p>
      {rows.length === 0 ? (
        <p className="text-sm text-[var(--pos-text-dim)]">{s.reservations.empty}</p>
      ) : (
        <table className="w-full min-w-[720px] text-sm">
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
          <tbody className="divide-y divide-[var(--pos-border)]">
            {rows.map((reservation) => (
              <tr key={reservation.id}>
                <td className="py-2.5">
                  <span className="bar-pos-serif text-base text-[var(--pos-gold-strong)]">{reservation.roomNumber ?? "—"}</span>
                  {reservation.roomCategory ? (
                    <span className="ml-2 text-[11px] text-[var(--pos-text-dim)]">{reservation.roomCategory}</span>
                  ) : null}
                </td>
                <td className="max-w-0 truncate py-2.5 text-[var(--pos-text)]">
                  {reservation.guestName}
                  {reservation.vip ? (
                    <PosBadge tone="gold" className="ml-2">
                      {s.roomCharge.vip}
                    </PosBadge>
                  ) : null}
                </td>
                <td className="py-2.5 tabular-nums text-[var(--pos-text-dim)]">{ctrl.formatDate(reservation.checkIn)}</td>
                <td className="py-2.5 tabular-nums text-[var(--pos-text-dim)]">{ctrl.formatDate(reservation.checkOut)}</td>
                <td className="py-2.5 text-right tabular-nums">{reservation.adults + reservation.children}</td>
                <td className="py-2.5 text-right font-semibold tabular-nums">{money(reservation.balanceCents)}</td>
                <td className="py-2.5 pl-3">
                  <PosBadge tone={reservation.status === "checked_in" ? "green" : "dim"}>
                    {reservation.status === "checked_in" ? s.reservations.checkedIn : s.reservations.confirmed}
                  </PosBadge>
                </td>
                <td className="py-2.5 pl-2 text-right">
                  <PosButton
                    className="min-h-9 px-3 text-xs"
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
