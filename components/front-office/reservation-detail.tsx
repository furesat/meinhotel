/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  addReservationGuest,
  assignReservationRoom,
  changeReservationStatus,
  deleteReservation,
  removeReservationGuest,
} from "@/server/actions/reservations";
import { createInvoiceFromReservation } from "@/server/actions/invoices";
import { recordPayment } from "@/server/actions/payments";
import { postFolioCharge, postFolioCorrection } from "@/server/actions/folio";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { fiscalSettings } from "@/lib/fiscalization";
import { buildFolio } from "@/lib/payments/folio";
import { FolioCard } from "@/components/payments/folio-card";
import { formatMoneyCents } from "@/lib/invoices/money";
import { PaymentForm } from "@/components/payments/payment-form";
import type { AppLanguage } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { createGuestFromReservationAction } from "@/server/actions/guests";
import { ReservationForm } from "@/components/front-office/reservation-form";
import {
  StatusBadge,
  formatGuestName,
  nights,
} from "@/components/front-office-utils";
import type {
  FrontOfficeGuest,
  FrontOfficeReservation,
} from "@/lib/front-office/metrics";
import type { Dictionary } from "@/lib/i18n";
import type { FolioEntry } from "@/lib/payments/folio";
import type { Invoice, Payment, ReservationStatus } from "@/types/domain";

type RoomOption = { id: string; number: string; housekeeping_status: string };
type DefinitionOption = { id: string; code?: string | null; name: string };
const transitions: Record<ReservationStatus, ReservationStatus[]> = {
  inquiry: ["confirmed", "cancelled"],
  confirmed: ["checked_in", "cancelled", "no_show"],
  checked_in: ["checked_out"],
  checked_out: [],
  cancelled: [],
  no_show: [],
};

export function ReservationDetail({
  reservation,
  rooms,
  guests,
  t,
  payments = [],
  invoices = [],
  folioEntries = [],
  language,
  hotelCurrency,
  cashSettings,
  boardTypes = [],
  rateTypes = [],
  agencies = [],
}: {
  reservation: FrontOfficeReservation;
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  t: Dictionary;
  payments?: Payment[];
  folioEntries?: FolioEntry[];
  invoices?: Pick<
    Invoice,
    | "id"
    | "invoice_number"
    | "type"
    | "status"
    | "total_gross_cents"
    | "currency"
    | "issued_at"
    | "created_at"
  >[];
  language: AppLanguage;
  hotelCurrency: string;
  cashSettings: unknown;
  boardTypes?: DefinitionOption[];
  rateTypes?: DefinitionOption[];
  agencies?: DefinitionOption[];
}) {
  const ps = getPaymentStrings(language);
  const fs = fiscalSettings(cashSettings);
  const methods = (["cash", "card", "bank_transfer", "online"] as const).filter(
    (m) => m !== "cash" || fs.cash_handling_enabled,
  );
  const folio = buildFolio({ invoices, payments, folioEntries, currency: hotelCurrency });
  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <aside className="rounded-2xl border bg-slate-50 p-4 text-sm">
          <h3 className="font-semibold">{t.workspace.quickSummary}</h3>
          <dl className="mt-3 grid gap-2">
            <Info label="Reservation" value={reservation.id.slice(0, 8)} />
            <Info
              label={t.workspace.fields.guest}
              value={formatGuestName(reservation.guests)}
            />
            <Info
              label={t.workspace.fields.room}
              value={reservation.rooms?.number ?? "—"}
            />
            <Info
              label={t.workspace.fields.arrival}
              value={reservation.check_in}
            />
            <Info
              label={t.workspace.fields.departure}
              value={reservation.check_out}
            />
            <Info
              label={t.reservations.headers.nights}
              value={String(
                nights(reservation.check_in, reservation.check_out),
              )}
            />
            <Info
              label={t.reservations.headers.adults}
              value={String(reservation.adults)}
            />
            <Info
              label={t.reservations.headers.children}
              value={String(reservation.children)}
            />
            <Info
              label={ps.balance}
              value={formatMoneyCents(folio.openBalanceCents, folio.currency)}
            />
            <Info label={ps.status} value={ps.statuses[folio.status]} />
            {reservation.notes ? (
              <Info
                label={t.workspace.fields.description}
                value={reservation.notes}
              />
            ) : null}
          </dl>
        </aside>
        <section className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={reservation.status} />
            {!reservation.room_id ? <Badge danger>Zimmer zuweisen / Oda ata</Badge> : null}
            {reservation.guests?.vip ? (
              <Badge>{t.guests.vipGuest}</Badge>
            ) : null}
            {reservation.guests?.blacklist ||
            reservation.guests?.internal_warning ? (
              <Badge danger>{t.guests.warning}</Badge>
            ) : null}
            {reservation.guests &&
            reservationTouchesBirthday(
              reservation,
              reservation.guests.date_of_birth,
            ) ? (
              <Badge>{t.guests.birthdayDuringStay}</Badge>
            ) : null}
            <StatusActions reservation={reservation} t={t} folioBalanceCents={folio.openBalanceCents} />
          </div>
          <div className="flex flex-wrap gap-2 rounded-2xl border bg-white p-3">
            <Button asChild size="sm" variant="secondary" href={`/reservations?selected=${reservation.id}&workspace=rooms`}>
              Zimmer zuweisen / Oda ata
            </Button>
            <form action={changeReservationStatus}>
              <input type="hidden" name="id" value={reservation.id} />
              <input type="hidden" name="status" value="checked_in" />
              <Button type="submit" size="sm" disabled={reservation.status !== "confirmed" || !reservation.room_id}>
                Einchecken / Check-in yap
              </Button>
            </form>
            <form action={changeReservationStatus}>
              <input type="hidden" name="id" value={reservation.id} />
              <input type="hidden" name="status" value="checked_out" />
              <input type="hidden" name="confirm_open_balance" value="yes" />
              <Button type="submit" size="sm" variant="secondary" disabled={reservation.status !== "checked_in"}>
                Auschecken / Check-out yap
              </Button>
            </form>
            <Button asChild size="sm" variant="secondary" href={`/reservations?selected=${reservation.id}&workspace=folio`}>
              {ps.folio}
            </Button>
            <Button asChild size="sm" variant="secondary" href={`/reservations?selected=${reservation.id}&workspace=article`}>
              Leistung buchen / Harcama gir
            </Button>
            <Button asChild size="sm" variant="secondary" href="#payment-form">
              Zahlung erfassen / Ödeme al
            </Button>
            <form action={createInvoiceFromReservation}>
              <input type="hidden" name="reservation_id" value={reservation.id} />
              <Button type="submit" size="sm" variant="secondary">
                {ps.createInvoice}
              </Button>
            </form>
            <Button type="button" size="sm" variant="ghost">Bestätigungsformular</Button>
            <Button asChild size="sm" variant="ghost" href={`/reservations/${reservation.id}/registration`}>Meldeformular</Button>
            <Button asChild size="sm" variant="ghost" href={`/reservations/${reservation.id}/folio`}>Folio-Ausdruck</Button>
          </div>
          <ReservationCardTabs reservation={reservation} folioBalance={folio.openBalanceCents} currency={hotelCurrency} />
          {!reservation.room_id ? <AvailableRooms rooms={rooms} reservation={reservation} /> : null}
          <ReservationLines reservation={reservation} t={t} />
          <ReservationForm
            compact
            id={`reservation-form-${reservation.id}`}
            rooms={rooms}
            guests={guests}
            reservation={reservation}
            submitLabel={t.reservations.save}
            t={t}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            agencies={agencies}
          />
          <AdditionalGuests reservation={reservation} guests={guests} t={t} />
          <div className="space-y-3">
            <FolioActions reservationId={reservation.id} today={reservation.check_in} />
            <FolioCard
              folio={folio}
              strings={ps}
              pdfHref={`/reservations/${reservation.id}/folio`}
            />
            {fs.cash_handling_enabled ? (
              <details className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <summary className="cursor-pointer font-semibold">
                  {ps.fiscalWarningTitle}
                </summary>
                <p className="mt-1">
                  {ps.notOfficial} {ps.fiscalDetails}
                </p>
              </details>
            ) : null}
            <div id="payment-form" className="rounded-xl border p-3">
              <h3 className="font-semibold">
                {ps.recordDeposit} / {ps.recordRefund}
              </h3>
              <PaymentForm
                action={recordPayment}
                strings={ps}
                currency={hotelCurrency}
                methods={methods}
                returnTo={`/reservations?selected=${reservation.id}`}
                defaultReservationId={reservation.id}
                compact
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Button
                asChild
                variant="secondary"
                href={`/reservations?selected=${reservation.id}&workspace=folio`}
              >
                {ps.folio}
              </Button>
              <Button
                asChild
                variant="secondary"
                href={`/reservations?selected=${reservation.id}&workspace=article`}
              >
                {ps.record}
              </Button>
            </div>
            <div className="grid gap-2">
              {invoices.map((invoice) => (
                <Button
                  key={invoice.id}
                  asChild
                  variant="ghost"
                  size="sm"
                  href={`/invoices/${invoice.id}`}
                >
                  {ps.openInvoice}:{" "}
                  {invoice.invoice_number ?? invoice.id.slice(0, 8)}
                </Button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between rounded-xl border bg-slate-50 p-3 text-xs text-muted-foreground">
            <span>
              {t.reservations.detailsBody(reservation.id.slice(0, 8))}
            </span>
            <form action={deleteReservation}>
              <input type="hidden" name="id" value={reservation.id} />
              <ConfirmSubmit
                size="sm"
                variant="ghost"
                message={t.reservations.deleteConfirm}
              >
                {t.common.delete}
              </ConfirmSubmit>
            </form>
          </div>
        </section>
      </div>
    </div>
  );
}

function ReservationCardTabs({ reservation, folioBalance, currency }: { reservation: FrontOfficeReservation; folioBalance: number; currency: string }) {
  const tabs = ["Guests", "Pricing", "Folio", "Other"];
  const days = Array.from({ length: Math.max(1, nights(reservation.check_in, reservation.check_out)) }, (_, i) => addDaysLocal(reservation.check_in, i));
  return <div className="space-y-3 rounded-2xl border bg-white p-3">
    <div className="flex gap-2 overflow-x-auto rounded-xl bg-slate-50 p-2">{tabs.map((tab, index) => <button key={tab} type="button" className={`shrink-0 rounded-xl px-3 py-2 text-sm font-semibold ${index === 0 ? "bg-white shadow-sm" : "text-muted-foreground hover:bg-white"}`}>{tab}</button>)}</div>
    <section className="grid gap-3 lg:grid-cols-2">
      <div className="rounded-xl border p-3"><h3 className="font-semibold">Reservierungskarte / Rezervasyon Kartı</h3><dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2"><Info label="Agency / Acente" value={(reservation as any).agencies?.name ?? "—"}/><Info label="Voucher no" value="TODO"/><Info label="Board type" value={(reservation as any).board_types?.name ?? "—"}/><Info label="Nationality" value={reservation.guests?.nationality ?? "—"}/><Info label="Room type" value={reservation.rooms?.room_categories?.name ?? "—"}/><Info label="Assigned room type" value={reservation.rooms?.room_categories?.code ?? "—"}/><Info label="Room count" value="1"/><Info label="Adults / children" value={`${reservation.adults} / ${reservation.children}`}/><Info label="Contract / rate code" value={(reservation as any).rate_types?.code ?? "—"}/><Info label="Rate type" value={(reservation as any).rate_types?.name ?? "—"}/><Info label="Availability icon" value={reservation.room_id ? "✓" : "⚠"}/><Info label="Occupancy icon" value="👤"/><Info label="Guest special requests" value={reservation.notes ?? "—"}/></dl></div>
      <div className="rounded-xl border p-3"><h3 className="font-semibold">Guests</h3><div className="mt-2 flex flex-wrap gap-2"><Button type="button" size="sm" variant="secondary">Select repeat guest</Button><Button type="button" size="sm" variant="secondary">Quick create guest</Button><Button asChild size="sm" variant="secondary" href={`/guests?selected=${reservation.primary_guest_id}`}>Open guest card</Button><Button type="button" size="sm" variant="ghost">Print confirmation</Button><Button asChild size="sm" variant="ghost" href={`/reservations/${reservation.id}/registration`}>Print registration form</Button><Button type="button" size="sm" variant="ghost">Payment link TODO</Button></div><p className="mt-2 text-xs text-muted-foreground">Simple/detailed guest table view is persisted by the client grid; credit-card guarantees remain TODO and no card data is stored.</p></div>
    </section>
    <section className="rounded-xl border p-3"><h3 className="font-semibold">Preisberechnung / Fiyatlandır</h3><div className="mt-2 flex flex-wrap gap-2"><Button type="button" size="sm">Tagespreise berechnen / Günlük fiyatları hesapla</Button><Button type="button" size="sm" variant="secondary">Manueller Preis / Manuel fiyat</Button><Button type="button" size="sm" variant="secondary">Rabatt / İndirim</Button><Button type="button" size="sm" variant="secondary">Fiyat sabitle / Preis fixieren</Button><Button asChild size="sm" variant="secondary" href={`/reservations?selected=${reservation.id}&workspace=article`}>Post full room price to folio</Button><Button asChild size="sm" variant="secondary" href="#payment-form">Take payment immediately</Button></div><div className="mt-3 overflow-x-auto"><table className="w-full min-w-[760px] text-sm"><thead><tr className="border-b text-left text-xs uppercase text-muted-foreground"><th className="p-2">Date</th><th className="p-2">Room type</th><th className="p-2">Board</th><th className="p-2 text-right">Gross</th><th className="p-2 text-right">Discount</th><th className="p-2">Fixed</th><th className="p-2 text-right">Total</th></tr></thead><tbody>{days.map((day) => <tr key={day} className="border-b"><td className="p-2">{day}</td><td className="p-2">{reservation.rooms?.room_categories?.code ?? "—"}</td><td className="p-2">—</td><td className="p-2 text-right">—</td><td className="p-2 text-right">—</td><td className="p-2">Unlocked foundation</td><td className="p-2 text-right">—</td></tr>)}</tbody></table></div><p className="mt-2 text-xs text-muted-foreground">Locked online/channel prices are shown as non-editable in future; channel sync is not implemented.</p></section>
    <section className="rounded-xl border p-3"><h3 className="font-semibold">Folio</h3><div className="grid gap-2 text-sm sm:grid-cols-3"><Info label="Guest/person window" value="Main"/><Info label="Agency window" value="TODO"/><Info label="Folyo Bakiyesi / Folio-Saldo" value={formatMoneyCents(folioBalance, currency)}/></div><div className="mt-2 flex flex-wrap gap-2"><Button asChild size="sm" href={`/reservations?selected=${reservation.id}&workspace=article`}>Add charge</Button><Button asChild size="sm" variant="secondary" href="#payment-form">Record payment</Button><Button type="button" size="sm" variant="secondary">Create invoice</Button><Button asChild size="sm" variant="secondary" href={`/reservations/${reservation.id}/folio`}>Folio drucken / Folyo yazdır</Button><Button type="button" size="sm" variant="ghost">Refund</Button><Button type="button" size="sm" variant="ghost">Discount</Button><Button type="button" size="sm" variant="ghost">Transfer</Button><Button type="button" size="sm" variant="ghost">Split</Button></div></section>
    <section className="rounded-xl border p-3 text-sm text-muted-foreground"><h3 className="font-semibold text-foreground">Other</h3>Credit-card guarantee, channel locks, KBS and e-invoice integrations remain intentionally TODO.</section>
  </div>;
}

function addDaysLocal(date: string, days: number) { const d = new Date(`${date}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); }

function ReservationLines({
  reservation,
  t,
}: {
  reservation: FrontOfficeReservation;
  t: Dictionary;
}) {
  return (
    <div className="overflow-x-auto rounded-2xl border">
      <table className="w-full min-w-[920px] text-sm">
        <thead>
          <tr className="bg-slate-50 text-left text-xs uppercase text-muted-foreground">
            <th className="p-2">Room</th>
            <th className="p-2">Room type</th>
            <th className="p-2">Status</th>
            <th className="p-2">Persons</th>
            <th className="p-2">Stay period</th>
            <th className="p-2 text-right">Rate</th>
            <th className="p-2 text-right">Price / person</th>
            <th className="p-2 text-right">Price / night</th>
            <th className="p-2 text-right">Total</th>
            <th className="p-2">Taxes / city tax</th>
            <th className="p-2">Discounts</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t">
            <td className="p-2 font-semibold">
              {reservation.rooms?.number ?? "—"}
            </td>
            <td className="p-2">—</td>
            <td className="p-2">{t.status[reservation.status]}</td>
            <td className="p-2">{reservation.adults + reservation.children}</td>
            <td className="p-2">
              {reservation.check_in} → {reservation.check_out}
            </td>
            <td className="p-2 text-right">Standard</td>
            <td className="p-2 text-right">—</td>
            <td className="p-2 text-right">—</td>
            <td className="p-2 text-right">—</td>
            <td className="p-2">—</td>
            <td className="p-2">—</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}

function Info({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase text-muted-foreground">
        {label}
      </dt>
      <dd className="break-words font-medium">{value}</dd>
    </div>
  );
}

export function CreateDrawer({
  rooms,
  guests,
  t,
  defaultGuestId,
  hotelId,
  boardTypes = [],
  rateTypes = [],
  agencies = [],
}: {
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  t: Dictionary;
  defaultGuestId?: string;
  hotelId: string;
  boardTypes?: DefinitionOption[];
  rateTypes?: DefinitionOption[];
  agencies?: DefinitionOption[];
}) {
  return (
    <div className="space-y-3">
      <ReservationForm
        compact
        rooms={rooms}
        guests={guests}
        defaults={{ primary_guest_id: defaultGuestId }}
        submitLabel={t.reservations.create}
        redirectTo="/reservations"
        t={t}
        boardTypes={boardTypes}
        rateTypes={rateTypes}
        agencies={agencies}
      />
      <details className="rounded-xl border p-3">
        <summary className="cursor-pointer text-sm font-semibold">
          {t.reservationForm.quickCreateGuest}
        </summary>
        <form
          action={createGuestFromReservationAction}
          className="mt-3 grid gap-2"
        >
          <input type="hidden" name="hotel_id" value={hotelId} />
          <input
            type="hidden"
            name="redirect_to"
            value="/reservations?selected=new"
          />
          <input
            name="first_name"
            placeholder={t.guests.firstName}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="last_name"
            required
            placeholder={t.guests.lastName}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="email"
            type="email"
            placeholder={t.guests.email}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="phone"
            placeholder={t.guests.phone}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <Button type="submit" size="sm">
            {t.guests.create}
          </Button>
        </form>
      </details>
    </div>
  );
}

function StatusActions({
  reservation,
  t,
  folioBalanceCents,
}: {
  reservation: FrontOfficeReservation;
  t: Dictionary;
  folioBalanceCents: number;
}) {
  const allowed = transitions[reservation.status];
  if (!allowed.length)
    return (
      <span className="rounded-xl bg-muted px-3 py-1.5 text-xs text-muted-foreground">
        {t.reservations.final}
      </span>
    );
  return (
    <>
      {allowed.map((status) => (
        <form key={status} action={changeReservationStatus}>
          <input type="hidden" name="id" value={reservation.id} />
          <input type="hidden" name="status" value={status} />
          <Button
            type="submit"
            size="sm"
            variant={
              status === "cancelled" || status === "no_show"
                ? "secondary"
                : "default"
            }
          >
            {status === "checked_in" && !reservation.room_id ? "Zimmer fehlt" : t.reservations.actions[status]}
          </Button>
          {status === "checked_out" && folioBalanceCents > 0 ? (
            <input type="hidden" name="confirm_open_balance" value="yes" />
          ) : null}
        </form>
      ))}
    </>
  );
}


function AvailableRooms({ rooms, reservation }: { rooms: RoomOption[]; reservation: FrontOfficeReservation }) {
  return (
    <details open className="rounded-2xl border border-blue-200 bg-blue-50 p-3">
      <summary className="cursor-pointer font-semibold">Freie Zimmer / Boş odalar</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rooms.map((room) => (
          <form key={room.id} action={assignReservationRoom} className="rounded-xl border bg-white p-3">
            <input type="hidden" name="id" value={reservation.id} />
            <input type="hidden" name="room_id" value={room.id} />
            <input type="hidden" name="return_to" value={`/reservations?selected=${reservation.id}`} />
            <p className="text-lg font-bold">{room.number}</p>
            <p className="text-xs text-muted-foreground">Etage/Kategorie nach Zimmerstamm · {room.housekeeping_status}</p>
            {reservation.adults + reservation.children > 2 ? <p className="mt-1 text-xs text-amber-700">Belegungswarnung prüfen</p> : null}
            <Button className="mt-2 w-full" size="sm" type="submit">Zimmer zuweisen / Oda ata</Button>
          </form>
        ))}
      </div>
    </details>
  );
}

function FolioActions({ reservationId, today }: { reservationId: string; today: string }) {
  return (
    <div className="grid gap-3 rounded-xl border p-3 md:grid-cols-2">
      <form action={postFolioCharge} className="grid gap-2">
        <input type="hidden" name="reservation_id" value={reservationId} />
        <input type="hidden" name="return_to" value={`/reservations?selected=${reservationId}`} />
        <h3 className="font-semibold">Leistung buchen / Harcama gir</h3>
        <input name="description" required placeholder="Beschreibung / Açıklama" className="h-10 rounded-xl border px-3 text-sm" />
        <div className="grid grid-cols-3 gap-2">
          <input name="quantity" type="number" step="0.01" defaultValue="1" className="h-10 rounded-xl border px-3 text-sm" />
          <input name="unit_price_display" placeholder="150,00 €" className="h-10 rounded-xl border px-3 text-sm" />
          <input name="tax_rate_percent" type="number" step="0.01" defaultValue="10" className="h-10 rounded-xl border px-3 text-sm" />
        </div>
        <input name="posting_date" type="date" defaultValue={today} className="h-10 rounded-xl border px-3 text-sm" />
        <input name="target_window" defaultValue="main" className="h-10 rounded-xl border px-3 text-sm" />
        <Button type="submit" size="sm">Harcama gir</Button>
      </form>
      <form action={postFolioCorrection} className="grid gap-2">
        <input type="hidden" name="reservation_id" value={reservationId} />
        <input type="hidden" name="return_to" value={`/reservations?selected=${reservationId}`} />
        <h3 className="font-semibold">Korrektur / Düzeltme</h3>
        <select name="entry_type" className="h-10 rounded-xl border px-3 text-sm" defaultValue="refund">
          <option value="refund">Rückerstattung / İade</option>
          <option value="discount">Rabatt / İndirim</option>
          <option value="transfer">Transfer</option>
          <option value="split">Teilen / Böl</option>
        </select>
        <input name="description" required placeholder="Audit note" className="h-10 rounded-xl border px-3 text-sm" />
        <input name="amount_display" placeholder="25,00 €" className="h-10 rounded-xl border px-3 text-sm" />
        <input name="posting_date" type="date" defaultValue={today} className="h-10 rounded-xl border px-3 text-sm" />
        <Button type="submit" size="sm" variant="secondary">Append-only buchen</Button>
      </form>
    </div>
  );
}

function AdditionalGuests({
  reservation,
  guests,
  t,
}: {
  reservation: FrontOfficeReservation;
  guests: FrontOfficeGuest[];
  t: Dictionary;
}) {
  const assigned = new Set([
    reservation.primary_guest_id,
    ...(reservation.reservation_guests ?? []).map((guest) => guest.guest_id),
  ]);
  return (
    <div className="rounded-xl border p-3">
      <h3 className="font-semibold">{t.additionalGuests.title}</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        {reservation.reservation_guests?.length ? (
          reservation.reservation_guests.map((entry) => (
            <form
              key={entry.guest_id}
              action={removeReservationGuest}
              className="flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-sm"
            >
              <input
                type="hidden"
                name="reservation_id"
                value={reservation.id}
              />
              <input type="hidden" name="guest_id" value={entry.guest_id} />
              <span>{formatGuestName(entry.guests)}</span>
              <button
                className="font-semibold"
                type="submit"
                aria-label={t.additionalGuests.remove(
                  formatGuestName(entry.guests),
                )}
              >
                ×
              </button>
            </form>
          ))
        ) : (
          <p className="text-sm text-muted-foreground">
            {t.additionalGuests.none}
          </p>
        )}
      </div>
      <form action={addReservationGuest} className="mt-3 flex flex-col gap-2">
        <input type="hidden" name="reservation_id" value={reservation.id} />
        <select
          name="guest_id"
          required
          aria-label={t.additionalGuests.add}
          className="h-10 rounded-xl border bg-white px-3 text-sm"
        >
          <option value="">{t.additionalGuests.addPlaceholder}</option>
          {guests
            .filter((guest) => !assigned.has(guest.id))
            .map((guest) => (
              <option key={guest.id} value={guest.id}>
                {formatGuestName(guest)}
              </option>
            ))}
        </select>
        <Button type="submit" variant="secondary">
          {t.additionalGuests.add}
        </Button>
      </form>
    </div>
  );
}

function Badge({
  children,
  danger = false,
}: {
  children: React.ReactNode;
  danger?: boolean;
}) {
  return (
    <span
      className={`rounded-full px-2.5 py-1 text-xs font-semibold ${danger ? "bg-red-50 text-red-700" : "bg-amber-50 text-amber-700"}`}
    >
      {children}
    </span>
  );
}

function reservationTouchesBirthday(
  reservation: FrontOfficeReservation,
  date?: string | null,
) {
  if (!date) return false;
  const startYear = Number(reservation.check_in.slice(0, 4));
  const endYear = Number(reservation.check_out.slice(0, 4));
  for (let year = startYear; year <= endYear; year += 1) {
    const birthday = `${year}-${date.slice(5)}`;
    if (birthday >= reservation.check_in && birthday < reservation.check_out)
      return true;
  }
  return false;
}
