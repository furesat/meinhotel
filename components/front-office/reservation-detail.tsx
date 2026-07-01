/* eslint-disable @typescript-eslint/no-explicit-any */
import Link from "next/link";
import {
  addReservationGuest,
  assignReservationRoom,
  clearRoomAssignment,
  changeReservationStatus,
  deleteReservation,
  lockFolio,
  unlockFolio,
  removeReservationGuest,
} from "@/server/actions/reservations";
import { createInvoiceFromReservation } from "@/server/actions/invoices";
import { recordPayment } from "@/server/actions/payments";
import { postFolioCharge, postFolioCorrection } from "@/server/actions/folio";
import { ProductChargePicker } from "@/components/front-office/product-charge-picker";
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
import { ReservationActionsButton } from "@/components/front-office/reservation-actions";
import { AddressFields } from "@/components/geo/address-fields";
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
export type SaleProduct = { id: string; code?: string | null; name: string; price_gross_cents?: number | null; unit_price_gross_cents?: number | null; tax_rate_percent?: number | null };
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
  roomStays = [],
  products = [],
  today,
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
  roomStays?: any[];
  products?: SaleProduct[];
  today?: string;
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
  const source =
    definitionName(agencies, (reservation as any).agency_id) !== "—"
      ? definitionName(agencies, (reservation as any).agency_id)
      : "Direct Booking";
  return (
    <div className="space-y-4">
      {/* Mobile-only compact workspace summary (the desktop aside is hidden below lg). */}
      <MobileWorkspaceSummary
        reservation={reservation}
        folio={folio}
        ps={ps}
        source={source}
        t={t}
      />
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <aside className="hidden rounded-2xl border bg-slate-50 p-4 text-sm lg:block">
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
          <div className="hidden flex-wrap items-center gap-2 lg:flex">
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
          <div className="hidden flex-wrap items-center gap-2 rounded-2xl border bg-white p-3 lg:flex">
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
                {t.calendarMenu.checkIn}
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
                {t.calendarMenu.checkOut}
              </Button>
            </form>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`#reservation-form-${reservation.id}`}
            >
              {t.calendarMenu.edit}
            </Button>
            <Button
              asChild
              size="sm"
              variant="secondary"
              href={`/reservations?selected=${reservation.id}&tab=folio#add-charge`}
            >
              {ps.folio}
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
            <div className="ml-auto">
              <ReservationActionsButton
                reservationId={reservation.id}
                status={reservation.status}
                roomId={reservation.room_id}
                title={formatGuestName(reservation.guests)}
                folioLocked={reservation.folio_locked}
                labels={t.calendarMenu}
                triggerLabel={`${t.calendarMenu.actionsTitle} ▾`}
              />
            </div>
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
            roomStays={roomStays}
            products={products}
            today={today}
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
  roomStays,
  products = [],
  today,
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
  roomStays: any[];
  products?: SaleProduct[];
  today?: string;
}) {
  return (
    <div className="rounded-2xl border bg-white">
      <nav
        className="-mx-px flex gap-1 overflow-x-auto border-b px-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        aria-label="Reservation workspace tabs"
      >
        {workspaceTabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <Link
              key={tab.id}
              href={`/reservations?selected=${reservation.id}&tab=${tab.id}`}
              aria-current={active ? "page" : undefined}
              className={`relative whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium transition ${
                active
                  ? "border-blue-600 text-blue-700"
                  : "border-transparent text-slate-500 hover:text-slate-800"
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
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
          <GuestInfoTab reservation={reservation} guests={guests} t={t} roomStays={roomStays} />
        ) : null}
        {activeTab === "folio" ? (
          <FolioTab reservation={reservation} folio={folio} ps={ps} products={products} today={today} />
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
            openBalanceCents={folio.openBalanceCents}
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
  const source =
    definitionName(agencies, (reservation as any).agency_id) !== "—"
      ? definitionName(agencies, (reservation as any).agency_id)
      : "Direct Booking";
  return (
    <div className="space-y-4">
      {/* Mobile: list-style cards (Stay Details, Rate & Package, Quick Actions). */}
      <div className="space-y-4 lg:hidden">
        <ListSection title="Stay Details">
          <ListRow
            icon={<Icon name="calendar" />}
            label="Arrival"
            value={reservation.check_in}
          />
          <ListRow
            icon={<Icon name="calendar" />}
            label="Departure"
            value={reservation.check_out}
          />
          <ListRow
            icon={<Icon name="bed" />}
            label="Room"
            value={reservation.rooms?.number ?? "—"}
          />
          <ListRow
            icon={<Icon name="check" />}
            label="Status"
            value={<StatusBadge status={reservation.status} />}
          />
          <ListRow
            icon={<Icon name="users" />}
            label="Guests"
            value={`${reservation.adults} Adults, ${reservation.children} Children`}
          />
        </ListSection>
        <ListSection title="Rate & Package">
          <ListRow
            icon={<Icon name="tag" />}
            label="Board Type"
            value={definitionName(boardTypes, (reservation as any).board_type_id)}
          />
          <ListRow
            icon={<Icon name="tag" />}
            label="Rate Type"
            value={definitionName(rateTypes, (reservation as any).rate_type_id)}
          />
          <ListRow
            icon={<Icon name="briefcase" />}
            label="Agency / Source"
            value={source}
          />
        </ListSection>
        <section>
          <h3 className="px-1 pb-2 text-sm font-semibold text-slate-900">
            Quick Actions
          </h3>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            <ActionCard
              icon={<Icon name="edit" />}
              label="Edit Reservation"
              href={`#reservation-form-${reservation.id}`}
            />
            <ActionCard
              icon={<Icon name="bed" />}
              label="Move Room"
              href={`#reservation-form-${reservation.id}`}
            />
            <ActionCard
              icon={<Icon name="userPlus" />}
              label="Add Guest"
              href={`/reservations?selected=${reservation.id}&tab=guest`}
            />
            <ActionCard
              icon={<Icon name="plus" />}
              label="Add Service"
              href={`/reservations?selected=${reservation.id}&tab=folio#add-charge`}
            />
            <ActionCard
              icon={<Icon name="mail" />}
              label="Send Confirmation"
              href={`/reservations/${reservation.id}/registration`}
            />
            <ActionCard
              icon={<Icon name="note" />}
              label="Add Note"
              href={`/reservations?selected=${reservation.id}&tab=notes`}
            />
          </div>
        </section>
      </div>
      {/* Desktop: icon-rich Stay Details, Reservation Details and Quick Actions. */}
      <div className="hidden space-y-5 lg:block">
        <section>
          <SectionHeading icon="calendar" title="Stay Details" />
          <div className="grid grid-cols-4 gap-3">
            <StatCell
              icon={<Icon name="planeArrival" />}
              tone="blue"
              label="Arrival"
              value={reservation.check_in}
            />
            <StatCell
              icon={<Icon name="planeDeparture" />}
              tone="indigo"
              label="Departure"
              value={reservation.check_out}
            />
            <StatCell
              icon={<Icon name="moon" />}
              tone="amber"
              label="Nights"
              value={String(
                nights(reservation.check_in, reservation.check_out),
              )}
            />
            <StatCell
              icon={<Icon name="bed" />}
              tone="slate"
              label="Room"
              value={reservation.rooms?.number ?? "—"}
            />
            <StatCell
              icon={<Icon name="users" />}
              tone="slate"
              label="Adults"
              value={String(reservation.adults)}
            />
            <StatCell
              icon={<Icon name="users" />}
              tone="slate"
              label="Children"
              value={String(reservation.children)}
            />
            <StatCell
              icon={<Icon name="check" />}
              tone="green"
              label="Status"
              value={<StatusBadge status={reservation.status} />}
            />
            <StatCell
              icon={<Icon name="hash" />}
              tone="slate"
              label="Confirmation No."
              value={reservation.id.slice(0, 8).toUpperCase()}
            />
          </div>
        </section>
        <section>
          <SectionHeading icon="briefcase" title="Reservation Details" />
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl border bg-white p-4 xl:grid-cols-3">
            <Info label="Agency / Source" value={source} />
            <Info
              label="Board Type"
              value={definitionName(boardTypes, (reservation as any).board_type_id)}
            />
            <Info
              label="Rate Type"
              value={definitionName(rateTypes, (reservation as any).rate_type_id)}
            />
            <Info
              label="Confirmation No."
              value={reservation.id.slice(0, 8).toUpperCase()}
            />
            <Info label="Status" value={reservation.status} />
            <Info label="Special Requests" value={reservation.notes || "—"} />
          </dl>
        </section>
        <section>
          <SectionHeading icon="bolt" title="Quick Actions" />
          <div className="grid grid-cols-4 gap-3">
            <form action={changeReservationStatus} className="contents">
              <input type="hidden" name="id" value={reservation.id} />
              <input type="hidden" name="status" value="checked_in" />
              <button
                type="submit"
                disabled={
                  reservation.status !== "confirmed" || !reservation.room_id
                }
                className="text-left disabled:cursor-not-allowed disabled:opacity-50"
              >
                <ActionTile
                  icon={<Icon name="login" />}
                  tone="green"
                  label={t.calendarMenu.checkIn}
                />
              </button>
            </form>
            <ActionCard
              icon={<Icon name="bed" />}
              tone="blue"
              label={t.calendarMenu.moveRoom}
              href={`#reservation-form-${reservation.id}`}
            />
            <ActionCard
              icon={<Icon name="mail" />}
              tone="blue"
              label={t.calendarMenu.sendConfirmation}
              href={`/reservations/${reservation.id}/registration`}
            />
            <ActionCard
              icon={<Icon name="note" />}
              tone="blue"
              label={t.calendarMenu.addGuest}
              href={`/reservations?selected=${reservation.id}&tab=guest`}
            />
          </div>
        </section>
      </div>
      <AvailableRooms rooms={rooms} reservation={reservation} />
      <div className="hidden lg:block">
        <ReservationLines reservation={reservation} t={t} />
      </div>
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
  roomStays,
}: {
  reservation: FrontOfficeReservation;
  guests: FrontOfficeGuest[];
  t: Dictionary;
  roomStays: any[];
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
      <RoomStayGuests roomStays={roomStays} />
      <AdditionalGuests reservation={reservation} guests={guests} t={t} />
    </div>
  );
}

function FolioTab({
  reservation,
  folio,
  ps,
  products = [],
  today,
}: {
  reservation: FrontOfficeReservation;
  folio: ReturnType<typeof buildFolio>;
  ps: ReturnType<typeof getPaymentStrings>;
  products?: SaleProduct[];
  today?: string;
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
        {reservation.folio_locked ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{ps.folioLockedHint}</p>
        ) : (
          <FolioActions
            reservationId={reservation.id}
            today={today ?? reservation.check_in}
            ps={ps}
            products={products}
            currency={folio.currency}
          />
        )}
      </div>
      <FolioCard
        folio={folio}
        strings={ps}
        pdfHref={`/reservations/${reservation.id}/folio`}
        variant="ledger"
        locked={Boolean(reservation.folio_locked)}
      />
      <div className="flex flex-wrap gap-2">
        {!reservation.folio_locked ? (
          <Button
            asChild
            size="sm"
            variant="secondary"
            href={`/reservations?selected=${reservation.id}&tab=payments#payment-form`}
          >
            {ps.quickPayment}
          </Button>
        ) : null}
        <form action={createInvoiceFromReservation} className="flex items-center gap-2">
          <input type="hidden" name="reservation_id" value={reservation.id} />
          <input
            name="manual_unit_price"
            inputMode="decimal"
            placeholder={ps.folioForm.manualNightlyPrice}
            aria-label={ps.folioForm.manualNightlyPrice}
            className="h-9 w-32 rounded-xl border px-3 text-sm"
          />
          <Button type="submit" size="sm" variant="secondary">
            {ps.createInvoice}
          </Button>
        </form>
        <form action={reservation.folio_locked ? unlockFolio : lockFolio}>
          <input type="hidden" name="id" value={reservation.id} />
          <input type="hidden" name="return_to" value={`/reservations?selected=${reservation.id}&tab=folio`} />
          <Button type="submit" size="sm" variant={reservation.folio_locked ? "secondary" : "ghost"}>
            {reservation.folio_locked ? ps.unlockFolio : ps.lockFolio}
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
      {/* Mobile: stacked daily price rows. */}
      <div className="mt-3 space-y-2 lg:hidden">
        {days.map((day) => (
          <div key={day} className="rounded-xl border p-3 text-sm">
            <div className="flex items-center justify-between">
              <span className="font-semibold tabular-nums">{day}</span>
              <span className="font-semibold tabular-nums">—</span>
            </div>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-xs text-muted-foreground">
              <div className="flex justify-between">
                <dt>Room</dt>
                <dd>{reservation.rooms?.number ?? "—"}</dd>
              </div>
              <div className="flex justify-between">
                <dt>Board</dt>
                <dd>—</dd>
              </div>
              <div className="flex justify-between">
                <dt>Manual</dt>
                <dd>—</dd>
              </div>
              <div className="flex justify-between">
                <dt>Discount</dt>
                <dd>—</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
      {/* Desktop: full pricing grid. */}
      <div className="mt-3 hidden overflow-x-auto lg:block">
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
  openBalanceCents,
}: {
  reservation: FrontOfficeReservation;
  payments: Payment[];
  ps: ReturnType<typeof getPaymentStrings>;
  currency: string;
  methods: ("cash" | "card" | "bank_transfer" | "online")[];
  openBalanceCents: number;
}) {
  const paid = payments.reduce((sum, payment) => sum + payment.amount_cents, 0);
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <Info label="Payments" value={formatMoneyCents(paid, currency)} />
        <Info label="Deposits" value={formatMoneyCents(paid, currency)} />
        <Info label={ps.openBalance} value={formatMoneyCents(openBalanceCents, currency)} />
      </div>
      <div id="payment-form" className="rounded-xl border p-3">
        <h3 className="font-semibold">
          {ps.recordDeposit} / {ps.recordRefund}
        </h3>
        {reservation.folio_locked ? (
          <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{ps.folioLockedHint}</p>
        ) : (
        <PaymentForm
          action={recordPayment}
          strings={ps}
          currency={currency}
          methods={methods}
          returnTo={`/reservations?selected=${reservation.id}&tab=payments`}
          defaultReservationId={reservation.id}
          openBalanceCents={openBalanceCents}
          compact
        />
        )}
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

function MobileWorkspaceSummary({
  reservation,
  folio,
  ps,
  source,
  t,
}: {
  reservation: FrontOfficeReservation;
  folio: ReturnType<typeof buildFolio>;
  ps: ReturnType<typeof getPaymentStrings>;
  source: string;
  t: Dictionary;
}) {
  return (
    <div className="rounded-2xl border bg-white p-4 shadow-sm lg:hidden">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-blue-700">
            {t.workspace.quickSummary}
          </p>
          <p className="truncate text-lg font-bold">
            RES-{reservation.id.slice(0, 8).toUpperCase()}
          </p>
          <p className="truncate text-xs text-muted-foreground">{source}</p>
        </div>
        <StatusBadge status={reservation.status} />
      </div>
      <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-5">
        <SummaryCell label={t.workspace.fields.arrival} value={reservation.check_in} />
        <SummaryCell
          label={t.workspace.fields.departure}
          value={reservation.check_out}
        />
        <SummaryCell
          label={t.reservations.headers.nights}
          value={String(nights(reservation.check_in, reservation.check_out))}
        />
        <SummaryCell
          label={t.reservations.headers.adults}
          value={String(reservation.adults + reservation.children)}
        />
        <SummaryCell
          label={t.workspace.fields.room}
          value={reservation.rooms?.number ?? "—"}
        />
      </div>
      <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-sm">
        <span className="text-xs font-semibold uppercase text-muted-foreground">
          {ps.balance}
        </span>
        <span
          className={`font-semibold tabular-nums ${
            folio.openBalanceCents > 0 ? "text-rose-600" : "text-emerald-600"
          }`}
        >
          {formatMoneyCents(folio.openBalanceCents, folio.currency)}
        </span>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {!reservation.room_id ? (
          <Badge danger>Zimmer zuweisen / Oda ata</Badge>
        ) : null}
        <StatusActions
          reservation={reservation}
          t={t}
          folioBalanceCents={folio.openBalanceCents}
        />
      </div>
    </div>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2 py-2 text-center">
      <p className="text-[0.6rem] font-semibold uppercase tracking-wide text-muted-foreground">
        {label}
      </p>
      <p className="mt-0.5 truncate text-sm font-semibold tabular-nums">
        {value}
      </p>
    </div>
  );
}

function ListSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section>
      <h3 className="px-1 pb-2 text-sm font-semibold text-slate-900">{title}</h3>
      <div className="divide-y rounded-2xl border bg-white">{children}</div>
    </section>
  );
}

function ListRow({
  icon,
  label,
  value,
}: {
  icon?: React.ReactNode;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3 px-4 py-3">
      <div className="flex min-w-0 items-center gap-3 text-sm text-slate-500">
        {icon ? <span className="shrink-0 text-blue-500">{icon}</span> : null}
        <span className="truncate">{label}</span>
      </div>
      <div className="shrink-0 text-right text-sm font-medium text-slate-900">
        {value}
      </div>
    </div>
  );
}

type Tone = "blue" | "green" | "amber" | "rose" | "indigo" | "slate";

const toneClasses: Record<Tone, string> = {
  blue: "bg-blue-50 text-blue-600",
  green: "bg-emerald-50 text-emerald-600",
  amber: "bg-amber-50 text-amber-600",
  rose: "bg-rose-50 text-rose-600",
  indigo: "bg-indigo-50 text-indigo-600",
  slate: "bg-slate-100 text-slate-600",
};

function ActionTile({
  icon,
  label,
  tone = "blue",
}: {
  icon: React.ReactNode;
  label: string;
  tone?: Tone;
}) {
  return (
    <span className="flex h-full w-full flex-col items-center gap-1.5 rounded-2xl border bg-white p-3 text-center text-xs font-medium text-slate-700 transition active:scale-[0.98] hover:bg-slate-50">
      <span
        className={`flex h-10 w-10 items-center justify-center rounded-full ${toneClasses[tone]}`}
      >
        {icon}
      </span>
      <span className="leading-tight">{label}</span>
    </span>
  );
}

function ActionCard({
  icon,
  label,
  href,
  tone = "blue",
}: {
  icon: React.ReactNode;
  label: string;
  href: string;
  tone?: Tone;
}) {
  return (
    <Link href={href} className="block">
      <ActionTile icon={icon} label={label} tone={tone} />
    </Link>
  );
}

function SectionHeading({
  icon,
  title,
}: {
  icon: React.ComponentProps<typeof Icon>["name"];
  title: string;
}) {
  return (
    <h3 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-900">
      <Icon name={icon} className="h-4 w-4 text-blue-600" />
      {title}
    </h3>
  );
}

function StatCell({
  icon,
  tone,
  label,
  value,
}: {
  icon: React.ReactNode;
  tone: Tone;
  label: string;
  value: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border bg-white p-3">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        <span
          className={`flex h-7 w-7 items-center justify-center rounded-lg ${toneClasses[tone]}`}
        >
          {icon}
        </span>
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-2 text-sm font-semibold text-slate-900">{value}</div>
    </div>
  );
}

function Icon({
  name,
  className = "h-5 w-5",
}: {
  name:
    | "calendar"
    | "bed"
    | "check"
    | "users"
    | "tag"
    | "briefcase"
    | "edit"
    | "userPlus"
    | "plus"
    | "mail"
    | "note"
    | "planeArrival"
    | "planeDeparture"
    | "moon"
    | "hash"
    | "bolt"
    | "login";
  className?: string;
}) {
  const paths: Record<typeof name, React.ReactNode> = {
    calendar: (
      <>
        <rect x="3" y="4.5" width="18" height="16" rx="2" />
        <path d="M3 9h18M8 2.5v4M16 2.5v4" />
      </>
    ),
    planeArrival: (
      <>
        <path d="M2 21h20" />
        <path d="M3.5 15.5 6 16l4 .9 7.5 1.6a1.6 1.6 0 0 0 .7-3.1l-4.2-1.5-3-6.4-2.2-.5 1 5.2-4.2-1-1-2.3-1.6-.3Z" />
      </>
    ),
    planeDeparture: (
      <>
        <path d="M2 21h20" />
        <path d="M3 12.5 5.3 14l4 .4 7.6.7a1.6 1.6 0 0 0 1.2-2.9l-3.9-2.2-1.7-6.9-2.1-.9-.2 5.3-4-1.6-.6-2.4-1.6-.6Z" />
      </>
    ),
    moon: <path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8Z" />,
    hash: <path d="M4 9h16M4 15h16M10 3 8 21M16 3l-2 18" />,
    bolt: <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8Z" />,
    login: (
      <>
        <path d="M15 3h4a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-4" />
        <path d="M10 17l5-5-5-5M15 12H3" />
      </>
    ),
    bed: <path d="M3 7v12M3 13h18v5M21 18v-4a3 3 0 0 0-3-3H8" />,
    check: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="m8.5 12 2.5 2.5 4.5-5" />
      </>
    ),
    users: (
      <>
        <circle cx="9" cy="8" r="3.2" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 5.5a3.2 3.2 0 0 1 0 6.2M17 14.5a6.5 6.5 0 0 1 4.5 5.5" />
      </>
    ),
    tag: (
      <>
        <path d="M3 12.5V4a1 1 0 0 1 1-1h8.5L21 11.5a1.5 1.5 0 0 1 0 2.1l-6.4 6.4a1.5 1.5 0 0 1-2.1 0L3 12.5Z" />
        <circle cx="7.5" cy="7.5" r="1.2" />
      </>
    ),
    briefcase: (
      <>
        <rect x="3" y="7" width="18" height="13" rx="2" />
        <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 12h18" />
      </>
    ),
    edit: <path d="M4 20h4L19 9a2 2 0 0 0-3-3L5 17v3ZM14 7l3 3" />,
    userPlus: (
      <>
        <circle cx="9" cy="8" r="3.2" />
        <path d="M2.5 20a6.5 6.5 0 0 1 13 0M18 8v6M15 11h6" />
      </>
    ),
    plus: <path d="M12 5v14M5 12h14" />,
    mail: (
      <>
        <rect x="3" y="5" width="18" height="14" rx="2" />
        <path d="m4 7 8 6 8-6" />
      </>
    ),
    note: (
      <>
        <path d="M5 3h14a1 1 0 0 1 1 1v12l-5 5H6a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
        <path d="M14 21v-4a1 1 0 0 1 1-1h4" />
      </>
    ),
  };
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name]}
    </svg>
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
          <AddressFields
            labels={{
              country: t.guests.country,
              nationality: t.guests.nationality,
              city: t.guests.city,
              zip: t.guests.zip,
              province: t.guests.province,
              district: t.guests.district,
              select: t.guests.selectPlaceholder,
              search: t.guests.citySearch,
            }}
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
  const assigned = Boolean(reservation.room_id);
  return (
    <details
      open={!assigned}
      className="rounded-2xl border border-blue-200 bg-blue-50 p-3"
    >
      <summary className="cursor-pointer font-semibold">
        {assigned
          ? "Zimmer wechseln / Oda değiştir"
          : "Freie Zimmer / Boş odalar"}
      </summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {assigned ? (
          <form
            action={clearRoomAssignment}
            className="rounded-xl border border-dashed bg-white p-3"
          >
            <input type="hidden" name="id" value={reservation.id} />
            <input
              type="hidden"
              name="return_to"
              value={`/reservations?selected=${reservation.id}`}
            />
            <p className="text-lg font-bold">—</p>
            <p className="text-xs text-muted-foreground">
              Zuweisung aufheben / Odasız bırak
            </p>
            <Button
              className="mt-2 w-full"
              size="sm"
              variant="secondary"
              type="submit"
            >
              Odasız bırak
            </Button>
          </form>
        ) : null}
        {rooms.map((room) => {
          const current = room.id === reservation.room_id;
          return (
            <form
              key={room.id}
              action={assignReservationRoom}
              className={
                current
                  ? "rounded-xl border-2 border-blue-500 bg-white p-3"
                  : "rounded-xl border bg-white p-3"
              }
            >
              <input type="hidden" name="id" value={reservation.id} />
              <input type="hidden" name="room_id" value={room.id} />
              <input
                type="hidden"
                name="return_to"
                value={`/reservations?selected=${reservation.id}`}
              />
              <p className="text-lg font-bold">
                {room.number}
                {current ? " ✓" : ""}
              </p>
              <p className="text-xs text-muted-foreground">
                Etage/Kategorie nach Zimmerstamm · {room.housekeeping_status}
              </p>
              {reservation.adults + reservation.children > 2 ? (
                <p className="mt-1 text-xs text-amber-700">
                  Belegungswarnung prüfen
                </p>
              ) : null}
              <Button
                className="mt-2 w-full"
                size="sm"
                type="submit"
                disabled={current}
              >
                {current ? "Aktuelles Zimmer" : "Zimmer zuweisen / Oda ata"}
              </Button>
            </form>
          );
        })}
      </div>
    </details>
  );
}

function FolioActions({
  reservationId,
  today,
  ps,
  products = [],
  currency = "EUR",
}: {
  reservationId: string;
  today: string;
  ps: ReturnType<typeof getPaymentStrings>;
  products?: SaleProduct[];
  currency?: string;
}) {
  const ff = ps.folioForm;
  return (
    <div className="grid gap-3 rounded-xl border p-3 md:grid-cols-2">
      <ProductChargePicker
        reservationId={reservationId}
        today={today}
        currency={currency}
        products={products}
        strings={{
          sellProduct: ff.sellProduct,
          product: ff.product,
          selectProduct: ff.selectProduct,
          addProduct: ff.addProduct,
          noProducts: ff.noProducts,
          quantity: ff.quantity,
          postingDate: ff.postingDate,
          unitPrice: ff.unitPrice,
          taxRate: ff.taxRate,
        }}
      />
      <form action={postFolioCharge} className="grid gap-2">
        <input type="hidden" name="reservation_id" value={reservationId} />
        <input
          type="hidden"
          name="return_to"
          value={`/reservations?selected=${reservationId}`}
        />
        <h3 className="font-semibold">{ff.bookCharge}</h3>
        <input
          name="description"
          required
          placeholder={ff.description}
          aria-label={ff.description}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <div className="grid grid-cols-3 gap-2">
          <input
            name="quantity"
            type="number"
            step="0.01"
            defaultValue="1"
            aria-label={ff.quantity}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="unit_price_display"
            placeholder={ff.unitPricePlaceholder}
            aria-label={ff.unitPrice}
            className="h-10 rounded-xl border px-3 text-sm"
          />
          <input
            name="tax_rate_percent"
            type="number"
            step="0.01"
            defaultValue="10"
            aria-label={ff.taxRate}
            className="h-10 rounded-xl border px-3 text-sm"
          />
        </div>
        <input
          name="posting_date"
          type="date"
          defaultValue={today}
          aria-label={ff.postingDate}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <input
          name="target_window"
          defaultValue="main"
          aria-label={ff.window}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <Button type="submit" size="sm">
          {ff.submit}
        </Button>
      </form>
      <form action={postFolioCorrection} className="grid gap-2">
        <input type="hidden" name="reservation_id" value={reservationId} />
        <input
          type="hidden"
          name="return_to"
          value={`/reservations?selected=${reservationId}`}
        />
        <h3 className="font-semibold">{ff.correctionTitle}</h3>
        <select
          name="entry_type"
          aria-label={ff.correctionType}
          className="h-10 rounded-xl border px-3 text-sm"
          defaultValue="refund"
        >
          <option value="refund">{ff.refund}</option>
          <option value="discount">{ff.discount}</option>
          <option value="transfer">{ff.transfer}</option>
          <option value="split">{ff.split}</option>
        </select>
        <input
          name="description"
          required
          placeholder={ff.description}
          aria-label={ff.description}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <input
          name="amount_display"
          placeholder={ff.unitPricePlaceholder}
          aria-label={ps.amount}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <input
          name="posting_date"
          type="date"
          defaultValue={today}
          aria-label={ff.postingDate}
          className="h-10 rounded-xl border px-3 text-sm"
        />
        <Button type="submit" size="sm" variant="secondary">
          {ff.correctionTitle}
        </Button>
      </form>
    </div>
  );
}

function RoomStayGuests({ roomStays }: { roomStays: any[] }) {
  if (!roomStays.length) {
    return (
      <div className="rounded-xl border p-3">
        <h3 className="font-semibold">Rooms & occupants</h3>
        <p className="mt-2 text-sm text-muted-foreground">No room stay occupants have been created yet.</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border p-3">
      <h3 className="font-semibold">Rooms & occupants</h3>
      <div className="mt-3 space-y-3">
        {roomStays.map((stay) => {
          const occupants = (stay.stay_guests ?? []).filter((guest: any) => guest.occupant_status !== "REMOVED");
          const completed = occupants.filter((guest: any) => ["COMPLETED", "VERIFIED"].includes(guest.guest_cards?.[0]?.completion_status ?? "")).length;
          return (
            <div key={stay.id} className="rounded-xl border bg-slate-50 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold uppercase text-muted-foreground">Room {stay.rooms?.number ?? "—"}</p>
                  <p className="text-sm text-muted-foreground">{stay.check_in} → {stay.check_out} · {stay.status}</p>
                </div>
                <span className="rounded-full bg-white px-2.5 py-1 text-xs font-semibold text-slate-700">Guest cards {completed}/{occupants.length}</span>
              </div>
              <div className="mt-2 grid gap-2 md:grid-cols-2">
                {occupants.map((occupant: any) => (
                  <div key={occupant.id} className="rounded-lg bg-white p-2 text-sm">
                    <div className="font-medium">{formatGuestName(occupant.guests)}</div>
                    <div className="text-xs text-muted-foreground">{occupant.role} · {occupant.occupant_status}{occupant.age_at_checkin != null ? ` · Age ${occupant.age_at_checkin}` : ""}</div>
                    <div className="text-xs text-muted-foreground">Guest Card: {occupant.guest_cards?.[0]?.completion_status ?? "DRAFT"} · Folio: {occupant.folio_window === "main" ? "Main Folio" : occupant.folio_window}</div>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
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
