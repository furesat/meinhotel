import {
  addReservationGuest,
  changeReservationStatus,
  deleteReservation,
  removeReservationGuest,
} from "@/server/actions/reservations";
import { createInvoiceFromReservation } from "@/server/actions/invoices";
import { recordPayment } from "@/server/actions/payments";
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
  const folio = buildFolio({ invoices, payments, currency: hotelCurrency });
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
            <StatusActions reservation={reservation} t={t} />
          </div>
          <div className="flex flex-wrap gap-2 rounded-2xl border bg-white p-3">
            <Button type="button" size="sm">
              {t.reservations.save}
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&workspace=folio`}
            >
              {ps.folio}
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&workspace=article`}
            >
              Add charge
            </Button>
            <form action={createInvoiceFromReservation}>
              <input
                type="hidden"
                name="reservation_id"
                value={reservation.id}
              />
              <Button type="submit" size="sm" variant="secondary">
                {ps.createInvoice}
              </Button>
            </form>
            <Button type="button" size="sm" variant="ghost">
              Print
            </Button>
            <Button type="button" size="sm" variant="ghost">
              Email
            </Button>
            <Button type="button" size="sm" variant="ghost">
              Duplicate
            </Button>
            <Button type="button" size="sm" variant="ghost">
              Move room
            </Button>
            <Button type="button" size="sm" variant="ghost">
              Change dates
            </Button>
          </div>
          <WorkspaceTabs />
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

function WorkspaceTabs() {
  const tabs = [
    "Overview",
    "Guest",
    "Rooms / Stay",
    "Prices",
    "Folio",
    "Notes",
    "History",
  ];
  return (
    <div className="flex gap-2 overflow-x-auto rounded-2xl border bg-slate-50 p-2">
      {tabs.map((tab, index) => (
        <button
          key={tab}
          type="button"
          className={`shrink-0 rounded-xl px-3 py-2 text-sm font-semibold ${index === 0 ? "bg-white shadow-sm" : "text-muted-foreground hover:bg-white"}`}
        >
          {tab}
        </button>
      ))}
    </div>
  );
}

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
}: {
  reservation: FrontOfficeReservation;
  t: Dictionary;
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
            {t.reservations.actions[status]}
          </Button>
        </form>
      ))}
    </>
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
