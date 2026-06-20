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
type ReservationWorkspaceTab =
  | "info"
  | "guest"
  | "folio"
  | "pricing"
  | "invoices"
  | "payments"
  | "notes"
  | "history";

const workspaceTabs: { id: ReservationWorkspaceTab; label: string }[] = [
  { id: "info", label: "Reservation Info" },
  { id: "guest", label: "Guest Info" },
  { id: "folio", label: "Folio" },
  { id: "pricing", label: "Pricing" },
  { id: "invoices", label: "Invoices" },
  { id: "payments", label: "Payments" },
  { id: "notes", label: "Notes" },
  { id: "history", label: "History" },
];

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
  activeTab,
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
  activeTab?: string;
}) {
  const ps = getPaymentStrings(language);
  const fs = fiscalSettings(cashSettings);
  const methods = (["cash", "card", "bank_transfer", "online"] as const).filter(
    (m) => m !== "cash" || fs.cash_handling_enabled,
  );
  const tab = normalizeWorkspaceTab(activeTab);
  const folio = buildFolio({
    invoices,
    payments,
    folioEntries,
    currency: hotelCurrency,
  });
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
            {!reservation.room_id ? (
              <Badge danger>Zimmer zuweisen / Oda ata</Badge>
            ) : null}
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
            <StatusActions
              reservation={reservation}
              t={t}
              folioBalanceCents={folio.openBalanceCents}
            />
          </div>
          <div className="flex flex-wrap gap-2 rounded-2xl border bg-white p-3">
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=info`}
            >
              Zimmer zuweisen / Oda ata
            </Button>
            <form action={changeReservationStatus}>
              <input type="hidden" name="id" value={reservation.id} />
              <input type="hidden" name="status" value="checked_in" />
              <Button
                type="submit"
                size="sm"
                disabled={
                  reservation.status !== "confirmed" || !reservation.room_id
                }
              >
                Einchecken / Check-in yap
              </Button>
            </form>
            <form action={changeReservationStatus}>
              <input type="hidden" name="id" value={reservation.id} />
              <input type="hidden" name="status" value="checked_out" />
              <input type="hidden" name="confirm_open_balance" value="yes" />
              <Button
                type="submit"
                size="sm"
                variant="secondary"
                disabled={reservation.status !== "checked_in"}
              >
                Auschecken / Check-out yap
              </Button>
            </form>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=folio`}
            >
              {ps.folio}
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=folio#add-charge`}
            >
              Leistung buchen / Harcama gir
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=payments#payment-form`}
            >
              Zahlung erfassen / Ödeme al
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
              Bestätigungsformular
            </Button>
            <Button
              asChild
              size="sm"
              variant="ghost"
              href={`/reservations/${reservation.id}/registration`}
            >
              Meldeformular
            </Button>
            <Button
              asChild
              size="sm"
              variant="ghost"
              href={`/reservations/${reservation.id}/folio`}
            >
              Folio-Ausdruck
            </Button>
          </div>
          <ReservationWorkspaceTabs
            activeTab={tab}
            reservation={reservation}
            rooms={rooms}
            guests={guests}
            t={t}
            folio={folio}
            ps={ps}
            invoices={invoices}
            payments={payments}
            methods={methods}
            fiscalWarning={fs.cash_handling_enabled}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            agencies={agencies}
          />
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

function normalizeWorkspaceTab(
  tab: string | undefined,
): ReservationWorkspaceTab {
  return workspaceTabs.some((item) => item.id === tab)
    ? (tab as ReservationWorkspaceTab)
    : "info";
}

function ReservationWorkspaceTabs({
  activeTab,
  reservation,
  rooms,
  guests,
  t,
  folio,
  ps,
  invoices,
  payments,
  methods,
  fiscalWarning,
  boardTypes,
  rateTypes,
  agencies,
}: {
  activeTab: ReservationWorkspaceTab;
  reservation: FrontOfficeReservation;
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  t: Dictionary;
  folio: ReturnType<typeof buildFolio>;
  ps: ReturnType<typeof getPaymentStrings>;
  invoices: Pick<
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
  payments: Payment[];
  methods: ("cash" | "card" | "bank_transfer" | "online")[];
  fiscalWarning: boolean;
  boardTypes: DefinitionOption[];
  rateTypes: DefinitionOption[];
  agencies: DefinitionOption[];
}) {
  return (
    <div className="rounded-2xl border bg-white">
      <nav
        className="flex gap-2 overflow-x-auto border-b bg-slate-50 p-2"
        aria-label="Reservation workspace tabs"
      >
        {workspaceTabs.map((tab) => (
          <Button
            key={tab.id}
            asChild
            size="sm"
            variant={activeTab === tab.id ? "default" : "ghost"}
            href={`/reservations?selected=${reservation.id}&tab=${tab.id}`}
          >
            {tab.label}
          </Button>
        ))}
      </nav>
      <div className="p-3 sm:p-4">
        {activeTab === "info" ? (
          <ReservationInfoTab
            reservation={reservation}
            rooms={rooms}
            guests={guests}
            t={t}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            agencies={agencies}
          />
        ) : null}
        {activeTab === "guest" ? (
          <GuestInfoTab reservation={reservation} guests={guests} t={t} />
        ) : null}
        {activeTab === "folio" ? (
          <FolioTab reservation={reservation} folio={folio} ps={ps} />
        ) : null}
        {activeTab === "pricing" ? (
          <PricingTab reservation={reservation} />
        ) : null}
        {activeTab === "invoices" ? (
          <InvoicesTab
            reservation={reservation}
            invoices={invoices}
            ps={ps}
            currency={folio.currency}
          />
        ) : null}
        {activeTab === "payments" ? (
          <PaymentsTab
            reservation={reservation}
            payments={payments}
            ps={ps}
            currency={folio.currency}
            methods={methods}
          />
        ) : null}
        {activeTab === "notes" ? <NotesTab reservation={reservation} /> : null}
        {activeTab === "history" ? (
          <HistoryTab reservation={reservation} t={t} />
        ) : null}
        {fiscalWarning && activeTab === "payments" ? (
          <details className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            <summary className="cursor-pointer font-semibold">
              {ps.fiscalWarningTitle}
            </summary>
            <p className="mt-1">
              {ps.notOfficial} {ps.fiscalDetails}
            </p>
          </details>
        ) : null}
      </div>
    </div>
  );
}

function ReservationInfoTab({
  reservation,
  rooms,
  guests,
  t,
  boardTypes,
  rateTypes,
  agencies,
}: {
  reservation: FrontOfficeReservation;
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  t: Dictionary;
  boardTypes: DefinitionOption[];
  rateTypes: DefinitionOption[];
  agencies: DefinitionOption[];
}) {
  return (
    <div className="space-y-4">
      <section className="grid gap-3 lg:grid-cols-2">
        <div className="rounded-xl border p-3">
          <h3 className="font-semibold">Reservation Info</h3>
          <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
            <Info label="Arrival" value={reservation.check_in} />
            <Info label="Departure" value={reservation.check_out} />
            <Info label="Room" value={reservation.rooms?.number ?? "—"} />
            <Info label="Status" value={reservation.status} />
            <Info
              label="Adults / children"
              value={`${reservation.adults} / ${reservation.children}`}
            />
            <Info
              label="Agency"
              value={definitionName(agencies, (reservation as any).agency_id)}
            />
            <Info
              label="Board type"
              value={definitionName(
                boardTypes,
                (reservation as any).board_type_id,
              )}
            />
            <Info
              label="Rate type"
              value={definitionName(
                rateTypes,
                (reservation as any).rate_type_id,
              )}
            />
          </dl>
        </div>
        <div className="rounded-xl border p-3">
          <h3 className="font-semibold">Quick actions</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=folio#add-charge`}
            >
              Add charge
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=payments#payment-form`}
            >
              Record payment
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=invoices`}
            >
              Create invoice
            </Button>
            <Button
              asChild
              size="sm"
              variant="ghost"
              href={`/reservations/${reservation.id}/registration`}
            >
              Registration form
            </Button>
          </div>
        </div>
      </section>
      {!reservation.room_id ? (
        <AvailableRooms rooms={rooms} reservation={reservation} />
      ) : null}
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
    </div>
  );
}

function GuestInfoTab({
  reservation,
  guests,
  t,
}: {
  reservation: FrontOfficeReservation;
  guests: FrontOfficeGuest[];
  t: Dictionary;
}) {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border p-3">
        <h3 className="font-semibold">Guest Info</h3>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          <Info label="Guest" value={formatGuestName(reservation.guests)} />
          <Info label="Email" value={reservation.guests?.email ?? "—"} />
          <Info label="Phone" value={reservation.guests?.phone ?? "—"} />
          <Info
            label="Nationality"
            value={reservation.guests?.nationality ?? "—"}
          />
          <Info
            label="Company"
            value={reservation.guests?.company_name ?? "—"}
          />
          <Info
            label="Document"
            value={reservation.guests?.document_number ?? "—"}
          />
        </dl>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            asChild
            size="sm"
            variant="secondary"
            href={`/guests?selected=${reservation.primary_guest_id}`}
          >
            Open guest card
          </Button>
          <Button
            asChild
            size="sm"
            variant="ghost"
            href={`/reservations/${reservation.id}/registration`}
          >
            Print registration form
          </Button>
        </div>
      </div>
      <AdditionalGuests reservation={reservation} guests={guests} t={t} />
    </div>
  );
}

function FolioTab({
  reservation,
  folio,
  ps,
}: {
  reservation: FrontOfficeReservation;
  folio: ReturnType<typeof buildFolio>;
  ps: ReturnType<typeof getPaymentStrings>;
}) {
  return (
    <div className="space-y-3">
      <div className="grid gap-2 text-sm sm:grid-cols-4">
        <Info
          label="Charges"
          value={formatMoneyCents(folio.totalChargesCents, folio.currency)}
        />
        <Info
          label="Payments"
          value={formatMoneyCents(folio.totalPaymentsCents, folio.currency)}
        />
        <Info
          label="Balance"
          value={formatMoneyCents(folio.openBalanceCents, folio.currency)}
        />
        <Info label={ps.status} value={ps.statuses[folio.status]} />
      </div>
      <div id="add-charge">
        <FolioActions
          reservationId={reservation.id}
          today={reservation.check_in}
        />
      </div>
      <FolioCard
        folio={folio}
        strings={ps}
        pdfHref={`/reservations/${reservation.id}/folio`}
        variant="ledger"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          asChild
          size="sm"
          variant="secondary"
          href={`/reservations?selected=${reservation.id}&tab=payments#payment-form`}
        >
          Record payment
        </Button>
        <form action={createInvoiceFromReservation}>
          <input type="hidden" name="reservation_id" value={reservation.id} />
          <Button type="submit" size="sm" variant="secondary">
            {ps.createInvoice}
          </Button>
        </form>
      </div>
    </div>
  );
}

function PricingTab({ reservation }: { reservation: FrontOfficeReservation }) {
  const days = Array.from(
    {
      length: Math.max(1, nights(reservation.check_in, reservation.check_out)),
    },
    (_, i) => addDaysLocal(reservation.check_in, i),
  );
  return (
    <section className="rounded-xl border p-3">
      <h3 className="font-semibold">Pricing</h3>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" size="sm">
          Daily prices
        </Button>
        <Button type="button" size="sm" variant="secondary">
          Manual price
        </Button>
        <Button type="button" size="sm" variant="secondary">
          Discount
        </Button>
        <Button type="button" size="sm" variant="secondary">
          Total
        </Button>
      </div>
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[760px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase text-muted-foreground">
              <th className="p-2">Date</th>
              <th className="p-2">Room type</th>
              <th className="p-2">Board</th>
              <th className="p-2 text-right">Gross</th>
              <th className="p-2 text-right">Discount</th>
              <th className="p-2">Manual</th>
              <th className="p-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day} className="border-b">
                <td className="p-2">{day}</td>
                <td className="p-2">{reservation.rooms?.number ?? "—"}</td>
                <td className="p-2">—</td>
                <td className="p-2 text-right">—</td>
                <td className="p-2 text-right">—</td>
                <td className="p-2">—</td>
                <td className="p-2 text-right">—</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

function InvoicesTab({
  reservation,
  invoices,
  ps,
  currency,
}: {
  reservation: FrontOfficeReservation;
  invoices: Pick<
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
  ps: ReturnType<typeof getPaymentStrings>;
  currency: string;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <form action={createInvoiceFromReservation}>
          <input type="hidden" name="reservation_id" value={reservation.id} />
          <Button type="submit" size="sm">
            {ps.createInvoice}
          </Button>
        </form>
        <Button
          asChild
          size="sm"
          variant="secondary"
          href={`/reservations/${reservation.id}/folio`}
        >
          Download PDF
        </Button>
        <Button type="button" size="sm" variant="ghost">
          Storno
        </Button>
      </div>
      <div className="grid gap-2">
        {invoices.map((invoice) => (
          <div
            key={invoice.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm"
          >
            <div>
              <p className="font-semibold">
                {invoice.invoice_number ?? invoice.id.slice(0, 8)}
              </p>
              <p className="text-xs text-muted-foreground">
                {invoice.type} · {invoice.status} ·{" "}
                {invoice.issued_at ?? invoice.created_at}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="font-semibold">
                {formatMoneyCents(
                  invoice.total_gross_cents,
                  invoice.currency ?? currency,
                )}
              </span>
              <Button
                asChild
                size="sm"
                variant="secondary"
                href={`/invoices/${invoice.id}`}
              >
                {ps.openInvoice}
              </Button>
            </div>
          </div>
        ))}
        {!invoices.length ? (
          <p className="rounded-xl border p-4 text-sm text-muted-foreground">
            No invoices yet.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function PaymentsTab({
  reservation,
  payments,
  ps,
  currency,
  methods,
}: {
  reservation: FrontOfficeReservation;
  payments: Payment[];
  ps: ReturnType<typeof getPaymentStrings>;
  currency: string;
  methods: ("cash" | "card" | "bank_transfer" | "online")[];
}) {
  const paid = payments.reduce((sum, payment) => sum + payment.amount_cents, 0);
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Info label="Payments" value={formatMoneyCents(paid, currency)} />
        <Info label="Deposits" value={formatMoneyCents(paid, currency)} />
        <Info label="Open balance" value="See Folio tab" />
      </div>
      <div id="payment-form" className="rounded-xl border p-3">
        <h3 className="font-semibold">
          {ps.recordDeposit} / {ps.recordRefund}
        </h3>
        <PaymentForm
          action={recordPayment}
          strings={ps}
          currency={currency}
          methods={methods}
          returnTo={`/reservations?selected=${reservation.id}&tab=payments`}
          defaultReservationId={reservation.id}
          compact
        />
      </div>
      <div className="grid gap-2">
        {payments.map((payment) => (
          <div key={payment.id} className="rounded-xl border p-3 text-sm">
            <p className="font-semibold">
              {formatMoneyCents(payment.amount_cents, payment.currency)}
            </p>
            <p className="text-xs text-muted-foreground">
              {payment.method} ·{" "}
              {String(payment.paid_at).slice(0, 16).replace("T", " ")}
            </p>
          </div>
        ))}
        {!payments.length ? (
          <p className="rounded-xl border p-4 text-sm text-muted-foreground">
            No payments yet.
          </p>
        ) : null}
      </div>
    </div>
  );
}

function NotesTab({ reservation }: { reservation: FrontOfficeReservation }) {
  return (
    <div className="rounded-xl border p-3">
      <h3 className="font-semibold">Notes</h3>
      <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
        {reservation.notes || "No reservation notes yet."}
      </p>
    </div>
  );
}

function HistoryTab({
  reservation,
  t,
}: {
  reservation: FrontOfficeReservation;
  t: Dictionary;
}) {
  return (
    <div className="space-y-3">
      <h3 className="font-semibold">History</h3>
      <ReservationLines reservation={reservation} t={t} />
      <p className="text-sm text-muted-foreground">
        Status and audit history will appear here when history storage is
        available.
      </p>
    </div>
  );
}

function definitionName(
  options: DefinitionOption[],
  id: string | null | undefined,
) {
  return options.find((option) => option.id === id)?.name ?? "—";
}

function addDaysLocal(date: string, days: number) {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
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
            {status === "checked_in" && !reservation.room_id
              ? "Zimmer fehlt"
              : t.reservations.actions[status]}
          </Button>
          {status === "checked_out" && folioBalanceCents > 0 ? (
            <input type="hidden" name="confirm_open_balance" value="yes" />
          ) : null}
        </form>
      ))}
    </>
  );
}

function AvailableRooms({
  rooms,
  reservation,
}: {
  rooms: RoomOption[];
  reservation: FrontOfficeReservation;
}) {
  return (
    <details open className="rounded-2xl border border-blue-200 bg-blue-50 p-3">
      <summary className="cursor-pointer font-semibold">
        Freie Zimmer / Boş odalar
      </summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rooms.map((room) => (
          <form
            key={room.id}
            action={assignReservationRoom}
            className="rounded-xl border bg-white p-3"
          >
            <input type="hidden" name="id" value={reservation.id} />
            <input type="hidden" name="room_id" value={room.id} />
            <input
              type="hidden"
              name="return_to"
              value={`/reservations?selected=${reservation.id}`}
            />
            <p className="text-lg font-bold">{room.number}</p>
            <p className="text-xs text-muted-foreground">
              Etage/Kategorie nach Zimmerstamm · {room.housekeeping_status}
            </p>
            {reservation.adults + reservation.children > 2 ? (
              <p className="mt-1 text-xs text-amber-700">
                Belegungswarnung prüfen
              </p>
            ) : null}
            <Button className="mt-2 w-full" size="sm" type="submit">
              Zimmer zuweisen / Oda ata
            </Button>
          </form>
        ))}
      </div>
    </details>
  );
}

function FolioActions({
  reservationId,
  today,
}: {
  reservationId: string;
  today: string;
}) {
  return (
    <div className="grid gap-3 rounded-xl border p-3 md:grid-cols-2">
      <form action={postFolioCharge} className="grid gap-2">
        <input type="hidden" name="reservation_id" value={reservationId} />
        <input
          type="hidden"
          name="return_to"
          value={`/reservations?selected=${reservationId}`}
        />
        <h3 className="font-semibold">Leistung buchen / Harcama gir</h3>
        <input
          name="description"
          required
          placeholder="Beschreibung / Açıklama"
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <div className="grid grid-cols-3 gap-2">
          <input
            name="quantity"
            type="number"
            step="0.01"
            defaultValue="1"
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="unit_price_display"
            placeholder="150,00 €"
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="tax_rate_percent"
            type="number"
            step="0.01"
            defaultValue="10"
            className="h-10 rounded-xl border px-3 text-sm"
          />
        </div>
        <input
          name="posting_date"
          type="date"
          defaultValue={today}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <input
          name="target_window"
          defaultValue="main"
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <Button type="submit" size="sm">
          Harcama gir
        </Button>
      </form>
      <form action={postFolioCorrection} className="grid gap-2">
        <input type="hidden" name="reservation_id" value={reservationId} />
        <input
          type="hidden"
          name="return_to"
          value={`/reservations?selected=${reservationId}`}
        />
        <h3 className="font-semibold">Korrektur / Düzeltme</h3>
        <select
          name="entry_type"
          className="h-10 rounded-xl border px-3 text-sm"
          defaultValue="refund"
        >
          <option value="refund">Rückerstattung / İade</option>
          <option value="discount">Rabatt / İndirim</option>
          <option value="transfer">Transfer</option>
          <option value="split">Teilen / Böl</option>
        </select>
        <input
          name="description"
          required
          placeholder="Audit note"
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <input
          name="amount_display"
          placeholder="25,00 €"
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <input
          name="posting_date"
          type="date"
          defaultValue={today}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <Button type="submit" size="sm" variant="secondary">
          Append-only buchen
        </Button>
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
