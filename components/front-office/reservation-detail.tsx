import { addReservationGuest, changeReservationStatus, deleteReservation, removeReservationGuest } from "@/server/actions/reservations";
import { createInvoiceFromReservation } from "@/server/actions/invoices";
import { recordPayment } from "@/server/actions/payments";
import { netPaidCents } from "@/lib/payments/balances";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { formatMoneyCents } from "@/lib/invoices/money";
import { fiscalSettings } from "@/lib/fiscalization";
import type { AppLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { createGuestFromReservationAction } from "@/server/actions/guests";
import { ReservationForm } from "@/components/front-office/reservation-form";
import { StatusBadge, formatGuestName } from "@/components/front-office-utils";
import type { FrontOfficeGuest, FrontOfficeReservation } from "@/lib/front-office/metrics";
import type { Dictionary } from "@/lib/i18n";
import type { Invoice, Payment, ReservationStatus } from "@/types/domain";

type RoomOption = { id: string; number: string; housekeeping_status: string };
const transitions: Record<ReservationStatus, ReservationStatus[]> = { inquiry: ["confirmed", "cancelled"], confirmed: ["checked_in", "cancelled", "no_show"], checked_in: ["checked_out"], checked_out: [], cancelled: [], no_show: [] };

export function ReservationDetail({ reservation, rooms, guests, closeHref, t, payments = [], invoices = [], language, hotelCurrency, cashSettings }: { reservation: FrontOfficeReservation; rooms: RoomOption[]; guests: FrontOfficeGuest[]; closeHref: string; t: Dictionary; payments?: Payment[]; invoices?: Pick<Invoice, "id" | "invoice_number" | "total_gross_cents" | "currency" | "status">[]; language: AppLanguage; hotelCurrency: string; cashSettings: unknown }) {
  const ps = getPaymentStrings(language);
  const fs = fiscalSettings(cashSettings);
  const methods = (["cash","card","bank_transfer","online"] as const).filter((m) => m !== "cash" || fs.cash_handling_enabled);
  const paid = netPaidCents(payments);
  const invoiceTotal = invoices.reduce((sum, inv) => sum + Number(inv.total_gross_cents ?? 0), 0);
  const open = invoiceTotal ? invoiceTotal - paid : -paid;
  return <aside className="sticky top-20 h-fit space-y-4 rounded-2xl border bg-white p-5 shadow-soft">
    <div className="flex items-start justify-between gap-3"><div><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t.reservations.workspace}</p><h2 className="text-xl font-bold">{formatGuestName(reservation.guests)}</h2><p className="text-sm text-muted-foreground">{t.reservationForm.room} {reservation.rooms?.number ?? "—"} · {reservation.check_in} → {reservation.check_out}</p></div><Button asChild variant="ghost" size="sm" href={closeHref}>{t.common.close}</Button></div>
    <div className="flex flex-wrap items-center gap-2"><StatusBadge status={reservation.status} />{reservation.guests?.vip ? <Badge>{t.guests.vipGuest}</Badge> : null}{(reservation.guests?.blacklist || reservation.guests?.internal_warning) ? <Badge danger>{t.guests.warning}</Badge> : null}{reservation.guests && reservationTouchesBirthday(reservation, reservation.guests.date_of_birth) ? <Badge>{t.guests.birthdayDuringStay}</Badge> : null}<StatusActions reservation={reservation} t={t} /></div>
    <ReservationForm compact id={`reservation-form-${reservation.id}`} rooms={rooms} guests={guests} reservation={reservation} submitLabel={t.reservations.save} t={t} />
    <AdditionalGuests reservation={reservation} guests={guests} t={t} />
    <div className="rounded-xl border p-3 text-sm"><h3 className="font-semibold">{ps.history}</h3><p className="mt-1 text-muted-foreground">{ps.paid}: {formatMoneyCents(paid, hotelCurrency)} · {ps.balance}: {formatMoneyCents(open, hotelCurrency)}</p><p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs text-amber-900">{ps.notOfficial}</p><form action={recordPayment} className="mt-3 grid gap-2"><input type="hidden" name="reservation_id" value={reservation.id}/><input type="hidden" name="currency" value={hotelCurrency}/><input type="hidden" name="return_to" value={`/reservations?selected=${reservation.id}`}/><select name="type" className="h-10 rounded-xl border bg-white px-2"><option value="charge">{ps.deposit}</option><option value="refund">{ps.refund}</option></select><select name="method" className="h-10 rounded-xl border bg-white px-2">{methods.map((m)=><option key={m} value={m}>{ps.methods[m]}</option>)}</select><input name="amount_cents" type="number" placeholder={ps.amount} className="h-10 rounded-xl border px-3"/><input name="reference" placeholder={ps.reference} className="h-10 rounded-xl border px-3"/><Button type="submit" variant="secondary">{ps.record}</Button></form><div className="mt-3 space-y-1">{payments.slice(0,5).map((p)=><div key={p.id} className="flex justify-between gap-2 text-xs"><span>{String(p.paid_at).slice(0,10)} · {ps.methods[p.method as 'cash']}</span><span>{p.type === 'refund' ? '−' : ''}{formatMoneyCents(p.amount_cents, p.currency)}</span></div>)}{!payments.length ? <p className="text-xs text-muted-foreground">{ps.noPayments}</p> : null}</div></div>
    <form action={createInvoiceFromReservation}><input type="hidden" name="reservation_id" value={reservation.id} /><Button type="submit" variant="secondary" className="w-full">{t.reservations.createInvoice}</Button></form>
    <div className="flex items-center justify-between rounded-xl border bg-slate-50 p-3 text-xs text-muted-foreground"><span>{t.reservations.detailsBody(reservation.id.slice(0, 8))}</span><form action={deleteReservation}><input type="hidden" name="id" value={reservation.id} /><ConfirmSubmit size="sm" variant="ghost" message={t.reservations.deleteConfirm}>{t.common.delete}</ConfirmSubmit></form></div>
  </aside>;
}

export function CreateDrawer({ rooms, guests, closeHref, t, defaultGuestId, hotelId }: { rooms: RoomOption[]; guests: FrontOfficeGuest[]; closeHref: string; t: Dictionary; defaultGuestId?: string; hotelId: string }) {
  return <aside className="sticky top-20 h-fit space-y-3 rounded-2xl border bg-white p-5 shadow-soft"><div className="flex items-start justify-between gap-3"><h2 className="text-xl font-bold">{t.reservations.newReservation}</h2><Button asChild variant="ghost" size="sm" href={closeHref}>{t.common.close}</Button></div><ReservationForm compact rooms={rooms} guests={guests} defaults={{ primary_guest_id: defaultGuestId }} submitLabel={t.reservations.create} t={t} /><details className="rounded-xl border p-3"><summary className="cursor-pointer text-sm font-semibold">{t.reservationForm.quickCreateGuest}</summary><form action={createGuestFromReservationAction} className="mt-3 grid gap-2"><input type="hidden" name="hotel_id" value={hotelId} /><input type="hidden" name="redirect_to" value="/reservations?selected=new" /><input name="first_name" placeholder={t.guests.firstName} className="h-10 rounded-xl border px-3 text-sm" /><input name="last_name" required placeholder={t.guests.lastName} className="h-10 rounded-xl border px-3 text-sm" /><input name="email" type="email" placeholder={t.guests.email} className="h-10 rounded-xl border px-3 text-sm" /><input name="phone" placeholder={t.guests.phone} className="h-10 rounded-xl border px-3 text-sm" /><Button type="submit" size="sm">{t.guests.create}</Button></form></details></aside>;
}

function StatusActions({ reservation, t }: { reservation: FrontOfficeReservation; t: Dictionary }) {
  const allowed = transitions[reservation.status];
  if (!allowed.length) return <span className="rounded-xl bg-muted px-3 py-1.5 text-xs text-muted-foreground">{t.reservations.final}</span>;
  return <>{allowed.map((status) => <form key={status} action={changeReservationStatus}><input type="hidden" name="id" value={reservation.id} /><input type="hidden" name="status" value={status} /><Button type="submit" size="sm" variant={status === "cancelled" || status === "no_show" ? "secondary" : "default"}>{t.reservations.actions[status]}</Button></form>)}</>;
}

function AdditionalGuests({ reservation, guests, t }: { reservation: FrontOfficeReservation; guests: FrontOfficeGuest[]; t: Dictionary }) {
  const assigned = new Set([reservation.primary_guest_id, ...(reservation.reservation_guests ?? []).map((guest) => guest.guest_id)]);
  return <div className="rounded-xl border p-3"><h3 className="font-semibold">{t.additionalGuests.title}</h3><div className="mt-2 flex flex-wrap gap-2">{reservation.reservation_guests?.length ? reservation.reservation_guests.map((entry) => <form key={entry.guest_id} action={removeReservationGuest} className="flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm"><input type="hidden" name="reservation_id" value={reservation.id} /><input type="hidden" name="guest_id" value={entry.guest_id} /><span>{formatGuestName(entry.guests)}</span><button className="font-semibold" type="submit" aria-label={t.additionalGuests.remove(formatGuestName(entry.guests))}>×</button></form>) : <p className="text-sm text-muted-foreground">{t.additionalGuests.none}</p>}</div><form action={addReservationGuest} className="mt-3 flex flex-col gap-2"><input type="hidden" name="reservation_id" value={reservation.id} /><select name="guest_id" required aria-label={t.additionalGuests.add} className="h-10 rounded-xl border bg-white px-3 text-sm"><option value="">{t.additionalGuests.addPlaceholder}</option>{guests.filter((guest) => !assigned.has(guest.id)).map((guest) => <option key={guest.id} value={guest.id}>{formatGuestName(guest)}</option>)}</select><Button type="submit" variant="secondary">{t.additionalGuests.add}</Button></form></div>;
}

function Badge({ children, danger = false }: { children: React.ReactNode; danger?: boolean }) {
  return <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${danger ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}>{children}</span>;
}

function reservationTouchesBirthday(reservation: FrontOfficeReservation, date?: string | null) {
  if (!date) return false;
  const startYear = Number(reservation.check_in.slice(0, 4));
  const endYear = Number(reservation.check_out.slice(0, 4));
  for (let year = startYear; year <= endYear; year += 1) {
    const birthday = `${year}-${date.slice(5)}`;
    if (birthday >= reservation.check_in && birthday < reservation.check_out) return true;
  }
  return false;
}
