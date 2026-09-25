/* eslint-disable @typescript-eslint/no-explicit-any */
import { stayAlert } from "@/lib/front-office/desk";
import Link from "next/link";
import { randomUUID } from "node:crypto";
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
import { postReservationFullStay, postReservationNight, saveReservationPricing } from "@/server/actions/reservation-pricing";
import { createInvoiceFromReservation } from "@/server/actions/invoices";
import { recordPayment } from "@/server/actions/payments";
import { FolioActionsPanel } from "@/components/front-office/folio-actions-panel";
import { PendingFolioProvider, PendingFolioRows } from "@/components/front-office/folio-pending";
import { WorkspaceTabs, WorkspaceTabButton } from "@/components/front-office/workspace-tabs";
import { SubmitButton } from "@/components/ui/submit-button";
import { getPaymentStrings } from "@/lib/payments/i18n";
import { fiscalSettings } from "@/lib/fiscalization";
import { buildFolio } from "@/lib/payments/folio";
import { FolioCard } from "@/components/payments/folio-card";
import { formatMoneyCents } from "@/lib/invoices/money";
import { PaymentForm } from "@/components/payments/payment-form";
import { QuickCollect } from "@/components/payments/quick-collect";
import type { AppLanguage } from "@/lib/i18n";
import { reservationDetailStrings } from "@/lib/front-office/reservation-detail-i18n";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import { createGuestFromReservationAction } from "@/server/actions/guests";
import { ReservationForm } from "@/components/front-office/reservation-form";
import { EditReservationOccupantsMount, type EditPricingSeed } from "@/components/front-office/edit-reservation-occupants-mount";
import type { EditOccupantsInitial } from "@/lib/front-office/edit-occupants-initial";
import { EMPTY_GUEST_REQUIREMENTS, type GuestRequirements } from "@/lib/front-office/guest-requirements";
import { EMPTY_RESERVATION_DEFAULTS, EMPTY_RESERVATION_REQUIREMENTS, type ReservationDefaults, type ReservationRequirements } from "@/lib/front-office/reservation-defaults";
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
type RatePlanOption = DefinitionOption;
type CancelReasonOption = { id: string; code?: string | null; name: string; reason_type?: string | null };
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
  ratePlans = [],
  agencies = [],
  markets = [],
  segments = [],
  sources = [],
  resRequirements = EMPTY_RESERVATION_REQUIREMENTS,
  cancelReasons = [],
  cancelReasonRequired = false,
  activeTab,
  roomStays = [],
  products = [],
  today,
  pricing = null,
  invoicedFolioEntryIds = [],
  hotelId,
  guestReq = EMPTY_GUEST_REQUIREMENTS,
  editOccupants = null,
  editOccupantsPricing = null,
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
  ratePlans?: RatePlanOption[];
  agencies?: DefinitionOption[];
  markets?: DefinitionOption[];
  segments?: DefinitionOption[];
  sources?: DefinitionOption[];
  resRequirements?: ReservationRequirements;
  cancelReasons?: CancelReasonOption[];
  cancelReasonRequired?: boolean;
  activeTab?: string;
  roomStays?: any[];
  products?: SaleProduct[];
  today?: string;
  /** Folio entries an issued invoice already bills line-for-line. */
  invoicedFolioEntryIds?: string[];
  pricing?: any;
  hotelId: string;
  guestReq?: GuestRequirements;
  /** Seed for the live occupant edit panel (Guest tab); null hides the panel. */
  editOccupants?: EditOccupantsInitial | null;
  /** The reservation's commercial fields that drive the live price preview. */
  editOccupantsPricing?: EditPricingSeed | null;
}) {
  const ps = getPaymentStrings(language);
  const ui = reservationDetailStrings[language];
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
    invoicedFolioEntryIds: new Set(invoicedFolioEntryIds),
  });
  const source =
    definitionName(agencies, (reservation as any).agency_id) !== "—"
      ? definitionName(agencies, (reservation as any).agency_id)
      : "Direct Booking";
  // Conservative display hint for the erroneous-record hard-delete command: a
  // reservation that was never consumed and carries no financial history. The
  // server RPC (delete_pristine_reservation) re-checks this authoritatively
  // inside one transaction, so this only controls whether the command is shown.
  const pristineDeletable =
    (reservation.status === "inquiry" || reservation.status === "confirmed") &&
    payments.length === 0 &&
    invoices.length === 0 &&
    folioEntries.length === 0;
  return (
    <div className="space-y-4">
      {/* Mobile-only compact workspace summary (the desktop aside is hidden below lg). */}
      <StayAlertBanner reservation={reservation} folio={folio} today={today} ui={ui} />
      <MobileWorkspaceSummary
        reservation={reservation}
        folio={folio}
        ps={ps}
        source={source}
        t={t}
        ui={ui}
        today={today}
      />
      <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
        <aside className="hidden rounded-2xl border bg-slate-50 p-4 text-sm lg:block">
          <h3 className="font-semibold">{t.workspace.quickSummary}</h3>
          <dl className="mt-3 grid gap-2">
            <Info label={t.workspace.fields.reference} value={reservation.id.slice(0, 8)} />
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
            {(reservation.status === "cancelled" || reservation.status === "no_show") &&
            ((reservation as any).cancellation_reason_id || (reservation as any).cancellation_note) ? (
              <Info
                label={ui.cancelReason}
                value={[
                  definitionName(cancelReasons, (reservation as any).cancellation_reason_id),
                  (reservation as any).cancellation_note,
                ]
                  .filter((part) => part && part !== "—")
                  .join(" · ") || "—"}
              />
            ) : null}
          </dl>
        </aside>
        <section className="min-w-0 space-y-4">
          <div className="hidden flex-wrap items-center gap-2 lg:flex">
            <StatusBadge status={reservation.status} />
            {!reservation.room_id ? (
              <Badge danger>{ui.assignRoom}</Badge>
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
              ui={ui}
              folioBalanceCents={folio.openBalanceCents}
              cancelReasons={cancelReasons}
              cancelReasonRequired={cancelReasonRequired}
              today={today}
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
                  reservation.status !== "confirmed" || !reservation.room_id || (Boolean(today) && reservation.check_in > (today as string))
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
                checkIn={reservation.check_in}
                checkOut={reservation.check_out}
                today={today}
                title={formatGuestName(reservation.guests)}
                folioLocked={reservation.folio_locked}
                pristineDeletable={pristineDeletable}
                labels={t.calendarMenu}
                triggerLabel={`${t.calendarMenu.actionsTitle} ▾`}
              />
            </div>
          </div>
          <ReservationWorkspaceTabs
            ui={ui}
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
            ratePlans={ratePlans}
            agencies={agencies}
            markets={markets}
            segments={segments}
            sources={sources}
            resRequirements={resRequirements}
            roomStays={roomStays}
            products={products}
            today={today}
            pricing={pricing}
            hotelId={hotelId}
            guestReq={guestReq}
            editOccupants={editOccupants}
            editOccupantsPricing={editOccupantsPricing}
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
  ui,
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
  ratePlans,
  agencies,
  markets,
  segments,
  sources,
  resRequirements,
  roomStays,
  products = [],
  today,
  pricing,
  hotelId,
  guestReq,
  editOccupants,
  editOccupantsPricing,
}: {
  ui: (typeof reservationDetailStrings)["de"];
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
  ratePlans: RatePlanOption[];
  agencies: DefinitionOption[];
  markets: DefinitionOption[];
  segments: DefinitionOption[];
  sources: DefinitionOption[];
  resRequirements: ReservationRequirements;
  roomStays: any[];
  products?: SaleProduct[];
  today?: string;
  pricing?: any;
  hotelId: string;
  guestReq: GuestRequirements;
  editOccupants: EditOccupantsInitial | null;
  editOccupantsPricing: EditPricingSeed | null;
}) {
  const tabLabels = t.workspace.detailTabs;
  return (
    <WorkspaceTabs
      tabs={workspaceTabs.map((tab) => ({ id: tab.id, label: tabLabels[tab.id] ?? tab.label }))}
      initialTab={activeTab}
      panels={{
        info: (
          <ReservationInfoTab
            reservation={reservation}
            rooms={rooms}
            guests={guests}
            t={t}
            boardTypes={boardTypes}
            rateTypes={rateTypes}
            ratePlans={ratePlans}
            agencies={agencies}
            markets={markets}
            segments={segments}
            sources={sources}
            resRequirements={resRequirements}
            today={today}
          />
        ),
        guest: <GuestInfoTab reservation={reservation} guests={guests} t={t} roomStays={roomStays} hotelId={hotelId} guestReq={guestReq} editOccupants={editOccupants} editOccupantsPricing={editOccupantsPricing} />,
        folio: <FolioTab reservation={reservation} folio={folio} ps={ps} products={products} today={today} methods={methods} />,
        pricing: <PricingTab reservation={reservation} folio={folio} ps={ps} pricing={pricing} ratePlans={ratePlans} ui={ui} />,
        invoices: (
          <InvoicesTab
            reservation={reservation}
            invoices={invoices}
            ps={ps}
            currency={folio.currency}
            t={t}
          />
        ),
        payments: (
          <>
            <PaymentsTab
              reservation={reservation}
              payments={payments}
              ps={ps}
              currency={folio.currency}
              methods={methods}
              openBalanceCents={folio.openBalanceCents}
            />
            {fiscalWarning ? (
              <details className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                <summary className="cursor-pointer font-semibold">
                  {ps.fiscalWarningTitle}
                </summary>
                <p className="mt-1">
                  {ps.notOfficial} {ps.fiscalDetails}
                </p>
              </details>
            ) : null}
          </>
        ),
        notes: <NotesTab reservation={reservation} t={t} />,
        history: <HistoryTab reservation={reservation} t={t} />,
      }}
    />
  );
}

function ReservationInfoTab({
  reservation,
  rooms,
  guests,
  t,
  boardTypes,
  rateTypes,
  ratePlans,
  agencies,
  markets,
  segments,
  sources,
  resRequirements,
  today,
}: {
  today?: string;
  reservation: FrontOfficeReservation;
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  t: Dictionary;
  boardTypes: DefinitionOption[];
  rateTypes: DefinitionOption[];
  ratePlans: RatePlanOption[];
  agencies: DefinitionOption[];
  markets: DefinitionOption[];
  segments: DefinitionOption[];
  sources: DefinitionOption[];
  resRequirements: ReservationRequirements;
}) {
  const d = t.workspace.detail;
  const source =
    definitionName(agencies, (reservation as any).agency_id) !== "—"
      ? definitionName(agencies, (reservation as any).agency_id)
      : d.directBooking;
  return (
    <div className="space-y-4">
      {/* Mobile: list-style cards (Stay Details, Rate & Package, Quick Actions). */}
      <div className="space-y-4 lg:hidden">
        <ListSection title={d.stayDetails}>
          <ListRow
            icon={<Icon name="calendar" />}
            label={t.workspace.fields.arrival}
            value={reservation.check_in}
          />
          <ListRow
            icon={<Icon name="calendar" />}
            label={t.workspace.fields.departure}
            value={reservation.check_out}
          />
          <ListRow
            icon={<Icon name="bed" />}
            label={t.workspace.fields.room}
            value={reservation.rooms?.number ?? "—"}
          />
          <ListRow
            icon={<Icon name="check" />}
            label={t.reservations.headers.status}
            value={<StatusBadge status={reservation.status} />}
          />
          <ListRow
            icon={<Icon name="users" />}
            label={t.workspace.fields.guest}
            value={`${reservation.adults} ${t.reservations.headers.adults}, ${reservation.children} ${t.reservations.headers.children}`}
          />
        </ListSection>
        <ListSection title={d.ratePackage}>
          <ListRow
            icon={<Icon name="tag" />}
            label={d.boardType}
            value={definitionName(boardTypes, (reservation as any).board_type_id)}
          />
          <ListRow
            icon={<Icon name="tag" />}
            label={d.rateType}
            value={definitionName(rateTypes, (reservation as any).rate_type_id)}
          />
          <ListRow
            icon={<Icon name="briefcase" />}
            label={d.agencySource}
            value={source}
          />
        </ListSection>
        <section>
          <h3 className="px-1 pb-2 text-sm font-semibold text-slate-900">
            {d.quickActions}
          </h3>
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
            <ActionCard
              icon={<Icon name="edit" />}
              label={t.calendarMenu.edit}
              href={`#reservation-form-${reservation.id}`}
            />
            <ActionCard
              icon={<Icon name="bed" />}
              label={t.calendarMenu.moveRoom}
              href={`#room-change-${reservation.id}`}
            />
            <ActionCard
              icon={<Icon name="userPlus" />}
              label={t.calendarMenu.addGuest}
              tab="guest"
            />
            <ActionCard
              icon={<Icon name="plus" />}
              label={d.addService}
              tab="folio"
              scrollTo="add-charge"
            />
            <ActionCard
              icon={<Icon name="mail" />}
              label={t.calendarMenu.sendConfirmation}
              href={`/reservations/${reservation.id}/registration`}
            />
            <ActionCard
              icon={<Icon name="note" />}
              label={t.workspace.actions.addNote}
              tab="notes"
            />
          </div>
        </section>
      </div>
      {/* Desktop: icon-rich Stay Details, Reservation Details and Quick Actions. */}
      <div className="hidden space-y-5 lg:block">
        <section>
          <SectionHeading icon="calendar" title={d.stayDetails} />
          <div className="grid grid-cols-4 gap-3">
            <StatCell
              icon={<Icon name="planeArrival" />}
              tone="blue"
              label={t.workspace.fields.arrival}
              value={reservation.check_in}
            />
            <StatCell
              icon={<Icon name="planeDeparture" />}
              tone="indigo"
              label={t.workspace.fields.departure}
              value={reservation.check_out}
            />
            <StatCell
              icon={<Icon name="moon" />}
              tone="amber"
              label={t.reservations.headers.nights}
              value={String(
                nights(reservation.check_in, reservation.check_out),
              )}
            />
            <StatCell
              icon={<Icon name="bed" />}
              tone="slate"
              label={t.workspace.fields.room}
              value={reservation.rooms?.number ?? "—"}
            />
            <StatCell
              icon={<Icon name="users" />}
              tone="slate"
              label={t.reservations.headers.adults}
              value={String(reservation.adults)}
            />
            <StatCell
              icon={<Icon name="users" />}
              tone="slate"
              label={t.reservations.headers.children}
              value={String(reservation.children)}
            />
            <StatCell
              icon={<Icon name="check" />}
              tone="green"
              label={t.reservations.headers.status}
              value={<StatusBadge status={reservation.status} />}
            />
            <StatCell
              icon={<Icon name="hash" />}
              tone="slate"
              label={d.confirmationNo}
              value={reservation.id.slice(0, 8).toUpperCase()}
            />
          </div>
        </section>
        <section>
          <SectionHeading icon="briefcase" title={d.reservationDetails} />
          <dl className="grid grid-cols-2 gap-x-6 gap-y-4 rounded-2xl border bg-white p-4 xl:grid-cols-3">
            <Info label={d.agencySource} value={source} />
            <Info
              label={d.boardType}
              value={definitionName(boardTypes, (reservation as any).board_type_id)}
            />
            <Info
              label={d.rateType}
              value={definitionName(rateTypes, (reservation as any).rate_type_id)}
            />
            <Info
              label={d.confirmationNo}
              value={reservation.id.slice(0, 8).toUpperCase()}
            />
            <Info label={t.reservations.headers.status} value={t.status[reservation.status]} />
            <Info label={d.specialRequests} value={reservation.notes || "—"} />
          </dl>
        </section>
        <section>
          <SectionHeading icon="bolt" title={d.quickActions} />
          <div className="grid grid-cols-4 gap-3">
            <form action={changeReservationStatus} className="contents">
              <input type="hidden" name="id" value={reservation.id} />
              <input type="hidden" name="status" value="checked_in" />
              <button
                type="submit"
                disabled={
                  reservation.status !== "confirmed" || !reservation.room_id || (Boolean(today) && reservation.check_in > (today as string))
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
              href={`#room-change-${reservation.id}`}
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
              tab="guest"
            />
          </div>
        </section>
      </div>
      <AvailableRooms rooms={rooms} reservation={reservation} t={t} />
      <div className="hidden lg:block">
        <ReservationLines reservation={reservation} t={t} />
      </div>
      <ReservationForm
        compact
        id={`reservation-form-${reservation.id}`}
        rooms={rooms}
        guests={guests}
        reservation={reservation}
        redirectTo={`/reservations?selected=${reservation.id}`}
        submitLabel={t.reservations.save}
        t={t}
        boardTypes={boardTypes}
        rateTypes={rateTypes}
        ratePlans={ratePlans}
        agencies={agencies}
        markets={markets}
        segments={segments}
        sources={sources}
        resRequirements={resRequirements}
      />
    </div>
  );
}

function GuestInfoTab({
  reservation,
  guests,
  t,
  roomStays,
  hotelId,
  guestReq,
  editOccupants,
  editOccupantsPricing,
}: {
  reservation: FrontOfficeReservation;
  guests: FrontOfficeGuest[];
  t: Dictionary;
  roomStays: any[];
  hotelId: string;
  guestReq: GuestRequirements;
  editOccupants: EditOccupantsInitial | null;
  editOccupantsPricing: EditPricingSeed | null;
}) {
  const d = t.workspace.detail;
  return (
    <div className="space-y-4">
      {editOccupants ? (
        <div className="rounded-xl border p-3" id={`edit-occupants-${reservation.id}`}>
          <h3 className="mb-2 font-semibold">{d.guestInfo}</h3>
          <EditReservationOccupantsMount
            hotelId={hotelId}
            guestReq={guestReq}
            initial={editOccupants}
            pricing={editOccupantsPricing}
          />
        </div>
      ) : null}
      <div className="rounded-xl border p-3">
        <h3 className="font-semibold">{d.guestInfo}</h3>
        <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-2">
          <Info label={t.workspace.fields.guest} value={formatGuestName(reservation.guests)} />
          <Info label={t.guests.headers.email} value={reservation.guests?.email ?? "—"} />
          <Info label={t.guests.headers.phone} value={reservation.guests?.phone ?? "—"} />
          <Info
            label={t.guests.headers.nationality}
            value={reservation.guests?.nationality ?? "—"}
          />
          <Info
            label={d.company}
            value={reservation.guests?.company_name ?? "—"}
          />
          <Info
            label={d.document}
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
            {d.openGuestCard}
          </Button>
          <Button
            asChild
            size="sm"
            variant="ghost"
            href={`/reservations/${reservation.id}/registration`}
          >
            {d.printRegistration}
          </Button>
        </div>
      </div>
      <RoomStayGuests roomStays={roomStays} t={t} />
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
  methods = [],
}: {
  reservation: FrontOfficeReservation;
  folio: ReturnType<typeof buildFolio>;
  ps: ReturnType<typeof getPaymentStrings>;
  products?: SaleProduct[];
  today?: string;
  methods?: ("cash" | "card" | "bank_transfer" | "online")[];
}) {
  const locked = Boolean(reservation.folio_locked);
  const quickMethods = methods.filter((m): m is "cash" | "card" => m === "cash" || m === "card");
  return (
    <div className="space-y-3">
      {/* One summary strip; the ledger below intentionally repeats nothing. */}
      <div className="grid gap-2 sm:grid-cols-4">
        <FolioMetric label={ps.charges} value={formatMoneyCents(folio.totalChargesCents, folio.currency)} />
        <FolioMetric label={ps.payments} value={formatMoneyCents(folio.totalPaymentsCents, folio.currency)} />
        <FolioMetric label={ps.refunds} value={formatMoneyCents(folio.totalRefundsCents, folio.currency)} />
        <FolioMetric
          label={ps.openBalance}
          value={formatMoneyCents(folio.openBalanceCents, folio.currency)}
          tone={folio.openBalanceCents > 0 ? "open" : "settled"}
          hint={`${ps.status}: ${ps.statuses[folio.status]}${locked ? ` · ${ps.folioLocked}` : ""}`}
        />
      </div>
      {!locked ? (
        <QuickCollect
          reservationId={reservation.id}
          currency={folio.currency}
          openBalanceCents={folio.openBalanceCents}
          methods={quickMethods}
          returnTo={`/reservations?selected=${reservation.id}&tab=folio`}
          strings={ps}
          idempotencyKey={randomUUID()}
        />
      ) : null}
      {/* Charges and corrections show instantly as an optimistic pending row
          above the ledger; payments (QuickCollect above) stay confirmation-first. */}
      <PendingFolioProvider>
        <div id="add-charge">
          {locked ? (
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
        <PendingFolioRows currency={folio.currency} label={ps.folioForm.posting} />
        <FolioCard
          folio={folio}
          strings={ps}
          variant="ledger"
          locked={locked}
          showMetrics={false}
          showRecord={false}
          showHeader={false}
          reservationId={reservation.id}
          today={today ?? reservation.check_in}
          returnTo={`/reservations?selected=${reservation.id}&tab=folio`}
        />
      </PendingFolioProvider>
      <div className="flex flex-wrap items-center gap-2">
        {!locked ? (
          <WorkspaceTabButton
            tab="payments"
            scrollTo="payment-form"
            className="inline-flex h-8 items-center justify-center rounded-xl bg-blue-600 px-3 text-xs font-medium text-white transition hover:bg-blue-700"
          >
            {ps.quickPayment}
          </WorkspaceTabButton>
        ) : null}
        <form action={createInvoiceFromReservation} className="flex items-center gap-2">
          <input type="hidden" name="reservation_id" value={reservation.id} />
          <input
            name="manual_unit_price"
            inputMode="decimal"
            placeholder={ps.folioForm.manualNightlyPrice}
            aria-label={ps.folioForm.manualNightlyPrice}
            title={ps.folioForm.manualNightlyPrice}
            className="h-9 w-36 rounded-xl border px-3 text-sm"
          />
          <SubmitButton size="sm" variant="secondary">{ps.createInvoice}</SubmitButton>
        </form>
        <a
          className="inline-flex h-8 items-center justify-center rounded-xl border bg-card px-3 text-xs font-medium transition hover:bg-muted"
          href={`/reservations/${reservation.id}/folio`}
          target="_blank"
          rel="noopener noreferrer"
        >
          {ps.downloadFolio}
        </a>
        <form action={locked ? unlockFolio : lockFolio} className="ml-auto">
          <input type="hidden" name="id" value={reservation.id} />
          <input type="hidden" name="return_to" value={`/reservations?selected=${reservation.id}&tab=folio`} />
          <SubmitButton size="sm" variant={locked ? "secondary" : "ghost"}>
            {locked ? ps.unlockFolio : ps.lockFolio}
          </SubmitButton>
        </form>
      </div>
    </div>
  );
}

function FolioMetric({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: string;
  tone?: "open" | "settled";
  hint?: string;
}) {
  return (
    <div className="rounded-xl border bg-card p-3">
      <p className="text-xs font-semibold uppercase text-muted-foreground">{label}</p>
      <p
        className={`text-lg font-semibold tabular-nums ${
          tone === "open" ? "text-rose-600" : tone === "settled" ? "text-emerald-600" : ""
        }`}
      >
        {value}
      </p>
      {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/**
 * Real posted amounts per stay day, derived from the folio ledger. The
 * previous version rendered a grid of "—" placeholders that looked like
 * missing data; now each day shows what has actually been charged, and days
 * without postings say so explicitly.
 */
function PricingTab({
  reservation,
  folio,
  ps,
  pricing,
  ratePlans,
  ui,
}: {
  reservation: FrontOfficeReservation;
  folio: ReturnType<typeof buildFolio>;
  ps: ReturnType<typeof getPaymentStrings>;
  pricing?: any;
  ratePlans: RatePlanOption[];
  ui: (typeof reservationDetailStrings)["de"];
}) {
  const stayNights = Math.max(1, nights(reservation.check_in, reservation.check_out));
  const priceNights = [...((pricing?.reservation_night_prices ?? []) as any[])].sort((a, b) => String(a.stay_date).localeCompare(String(b.stay_date)));
  const fmt = (cents: number) => formatMoneyCents(cents, pricing?.currency ?? folio.currency);
  const agreedTotal = priceNights.reduce((sum, night) => sum + Number(night.final_cents ?? 0), 0);
  const discountTotal = priceNights.reduce((sum, night) => sum + Number(night.discount_cents ?? 0), 0);
  const taxTotal = priceNights.reduce((sum, night) => sum + Number(night.tax_cents ?? 0), 0);
  const returnTo = `/reservations?selected=${reservation.id}&tab=pricing`;
  return (
    <section className="space-y-3 rounded-xl border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold">{ps.charges}</h3>
          <p className="text-sm text-muted-foreground">
            {stayNights} {ps.nights} · {reservation.check_in} → {reservation.check_out}
          </p>
        </div>
        <form action={postReservationFullStay}>
          <input type="hidden" name="reservation_id" value={reservation.id} />
          <input type="hidden" name="return_to" value={returnTo} />
          <SubmitButton size="sm" variant="secondary" disabled={!priceNights.some((night) => night.posting_status === "unposted")}>{ui.postFullStay}</SubmitButton>
        </form>
      </div>
      <div className="grid gap-2 sm:grid-cols-4">
        <FolioMetric label={ui.pricingStatus} value={pricing?.pricing_status === "confirmed" ? ui.confirmed : pricing?.pricing_status === "draft" || !pricing?.pricing_status ? ui.draft : pricing.pricing_status} />
        <FolioMetric label={ui.agreedTotal} value={fmt(agreedTotal)} />
        <FolioMetric label={ui.discount} value={fmt(discountTotal)} />
        <FolioMetric label={ui.tax} value={fmt(taxTotal)} />
      </div>
      <form action={saveReservationPricing} className="grid gap-3 rounded-xl bg-slate-50 p-3 md:grid-cols-4">
        <input type="hidden" name="reservation_id" value={reservation.id} />
        <input type="hidden" name="return_to" value={returnTo} />
        <div>
          <Label htmlFor="price_mode">{ui.pricingMode}</Label>
          <select id="price_mode" name="price_mode" defaultValue={pricing?.price_mode ?? "manual_nightly"} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm">
            <option value="automatic">{ui.automatic}</option>
            <option value="manual_nightly">{ui.manualNightly}</option>
            <option value="manual_total">{ui.manualTotal}</option>
          </select>
        </div>
        <div>
          <Label htmlFor="pricing_rate_plan_id">{ui.ratePlan}</Label>
          <select id="pricing_rate_plan_id" name="rate_plan_id" defaultValue={pricing?.rate_plan_id ?? (reservation as any).rate_plan_id ?? ""} className="flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm">
            <option value="">—</option>
            {ratePlans.map((plan) => <option key={plan.id} value={plan.id}>{[plan.code, plan.name].filter(Boolean).join(" · ")}</option>)}
          </select>
        </div>
        <div><Label htmlFor="manual_nightly_price">{ui.manualNightlyPrice}</Label><Input id="manual_nightly_price" name="manual_nightly_price" inputMode="decimal" placeholder="0.00" /></div>
        <div><Label htmlFor="manual_total_price">{ui.manualTotalPrice}</Label><Input id="manual_total_price" name="manual_total_price" inputMode="decimal" placeholder="0.00" /></div>
        <div className="md:col-span-3"><Label htmlFor="pricing_reason">{ui.reason}</Label><Input id="pricing_reason" name="reason" placeholder={ui.reasonPlaceholder} /></div>
        <div className="flex items-end gap-2">
          <Button type="submit" size="sm" variant="secondary" name="pricing_status" value="draft">{ui.saveDraft}</Button>
          <Button type="submit" size="sm" name="pricing_status" value="confirmed">{ui.confirm}</Button>
        </div>
      </form>
      <div className="overflow-x-auto rounded-xl border">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-xs uppercase text-muted-foreground">
            <tr>
              <th className="p-2">{ui.stayDate}</th><th className="p-2 text-right">{ui.automatic}</th><th className="p-2 text-right">{ui.manual}</th><th className="p-2 text-right">{ui.discount}</th><th className="p-2 text-right">{ui.tax}</th><th className="p-2 text-right">{ui.final}</th><th className="p-2">{ui.source}</th><th className="p-2">{ui.posting}</th><th className="p-2" />
            </tr>
          </thead>
          <tbody>
            {priceNights.length ? priceNights.map((night) => (
              <tr key={night.id} className="border-t">
                <td className="p-2 tabular-nums">{night.stay_date}</td>
                <td className="p-2 text-right tabular-nums">{fmt(Number(night.original_base_cents ?? 0))}</td>
                <td className="p-2 text-right tabular-nums">{night.manual_base_cents == null ? "—" : fmt(Number(night.manual_base_cents))}</td>
                <td className="p-2 text-right tabular-nums">{fmt(Number(night.discount_cents ?? 0))}</td>
                <td className="p-2 text-right tabular-nums">{fmt(Number(night.tax_cents ?? 0))}</td>
                <td className="p-2 text-right font-semibold tabular-nums">{fmt(Number(night.final_cents ?? 0))}</td>
                <td className="p-2"><Badge>{night.source === "automatic" ? ui.automatic : night.source === "manual" ? ui.manual : night.source}</Badge></td>
                <td className="p-2"><Badge danger={night.posting_status === "adjusted"}>{
                  night.posting_status === "unposted" ? ui.unposted :
                  night.posting_status === "posted" ? ui.posted :
                  night.posting_status === "adjusted" ? ui.adjusted : night.posting_status
                }</Badge></td>
                <td className="p-2 text-right">
                  {night.posting_status === "unposted" ? (
                    <form action={postReservationNight}>
                      <input type="hidden" name="night_price_id" value={night.id} />
                      <input type="hidden" name="return_to" value={returnTo} />
                      <SubmitButton size="sm" variant="ghost">{ui.post}</SubmitButton>
                    </form>
                  ) : null}
                </td>
              </tr>
            )) : (
              <tr><td className="p-3 text-sm text-muted-foreground" colSpan={9}>{ps.noFolioRows}</td></tr>
            )}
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
  t,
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
  t: Dictionary;
}) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <form action={createInvoiceFromReservation}>
          <input type="hidden" name="reservation_id" value={reservation.id} />
          <SubmitButton size="sm">{ps.createInvoice}</SubmitButton>
        </form>
        <Button
          asChild
          size="sm"
          variant="secondary"
          href={`/reservations/${reservation.id}/folio`}
        >
          {ps.downloadFolio}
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
            {t.workspace.detail.noInvoices}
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
  const paid = payments.filter((p) => p.type !== "refund").reduce((sum, payment) => sum + payment.amount_cents, 0);
  const refunded = payments.filter((p) => p.type === "refund").reduce((sum, payment) => sum + payment.amount_cents, 0);
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-3">
        <FolioMetric label={ps.paid} value={formatMoneyCents(paid, currency)} />
        <FolioMetric label={ps.refunds} value={formatMoneyCents(refunded, currency)} />
        <FolioMetric
          label={ps.openBalance}
          value={formatMoneyCents(openBalanceCents, currency)}
          tone={openBalanceCents > 0 ? "open" : "settled"}
        />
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
          idempotencyKey={randomUUID()}
          defaultReservationId={reservation.id}
          openBalanceCents={openBalanceCents}
          defaultAmountCents={openBalanceCents}
          showInvoiceSelector={false}
          compact
        />
        )}
      </div>
      <div className="grid gap-2">
        {payments.map((payment) => (
          <div key={payment.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <div className="min-w-0">
              <p className="font-semibold tabular-nums">
                {payment.type === "refund" ? "− " : ""}
                {formatMoneyCents(payment.amount_cents, payment.currency)}
                <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground">
                  {ps.methods[payment.method as keyof typeof ps.methods] ?? payment.method}
                  {payment.type === "refund" ? ` · ${ps.refund}` : ""}
                </span>
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {String(payment.paid_at).slice(0, 16).replace("T", " ")}
                {payment.reference ? ` · ${payment.reference}` : ""}
              </p>
            </div>
            <a
              className="text-xs font-medium text-blue-700 hover:underline"
              href={`/payments/${payment.id}/receipt`}
              target="_blank"
              rel="noopener noreferrer"
            >
              {ps.downloadReceipt}
            </a>
          </div>
        ))}
        {!payments.length ? (
          <p className="rounded-xl border p-4 text-sm text-muted-foreground">
            {ps.noPayments}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function NotesTab({ reservation, t }: { reservation: FrontOfficeReservation; t: Dictionary }) {
  return (
    <div className="rounded-xl border p-3">
      <h3 className="font-semibold">{t.workspace.detailTabs.notes}</h3>
      <p className="mt-2 whitespace-pre-wrap text-sm text-muted-foreground">
        {reservation.notes || t.workspace.detail.noNotes}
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
      <h3 className="font-semibold">{t.workspace.detailTabs.history}</h3>
      <ReservationLines reservation={reservation} t={t} />
      <p className="text-sm text-muted-foreground">{t.workspace.detail.historyEmpty}</p>
    </div>
  );
}

function definitionName(
  options: DefinitionOption[],
  id: string | null | undefined,
) {
  return options.find((option) => option.id === id)?.name ?? "—";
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
      <table className="w-full min-w-[560px] text-sm">
        <thead>
          <tr className="bg-slate-50 text-left text-xs uppercase text-muted-foreground">
            <th className="p-2">{t.workspace.fields.room}</th>
            <th className="p-2">{t.reservations.headers.status}</th>
            <th className="p-2">{t.reservations.headers.adults}</th>
            <th className="p-2">{t.workspace.fields.arrival}</th>
            <th className="p-2">{t.workspace.fields.departure}</th>
            <th className="p-2 text-right">{t.reservations.headers.nights}</th>
          </tr>
        </thead>
        <tbody>
          <tr className="border-t">
            <td className="p-2 font-semibold">
              {reservation.rooms?.number ?? "—"}
              {reservation.rooms?.room_categories?.name ? (
                <span className="ml-1 font-normal text-muted-foreground">· {reservation.rooms.room_categories.name}</span>
              ) : null}
            </td>
            <td className="p-2">{t.status[reservation.status]}</td>
            <td className="p-2">{reservation.adults + reservation.children}</td>
            <td className="p-2 tabular-nums">{reservation.check_in}</td>
            <td className="p-2 tabular-nums">{reservation.check_out}</td>
            <td className="p-2 text-right tabular-nums">{nights(reservation.check_in, reservation.check_out)}</td>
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
  ui,
  today,
}: {
  today?: string;
  reservation: FrontOfficeReservation;
  folio: ReturnType<typeof buildFolio>;
  ps: ReturnType<typeof getPaymentStrings>;
  source: string;
  t: Dictionary;
  ui: (typeof reservationDetailStrings)["de"];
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
          label={ui.guests}
          value={reservation.children ? `${reservation.adults}+${reservation.children}` : String(reservation.adults)}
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
          <Badge danger>{ui.assignRoom}</Badge>
        ) : null}
        <StatusActions
          reservation={reservation}
          t={t}
          ui={ui}
          folioBalanceCents={folio.openBalanceCents}
          today={today}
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
  tab,
  scrollTo,
  tone = "blue",
}: {
  icon: React.ReactNode;
  label: string;
  href?: string;
  /** Switch a workspace tab client-side (instant) instead of navigating. */
  tab?: string;
  scrollTo?: string;
  tone?: Tone;
}) {
  if (tab) {
    return (
      <WorkspaceTabButton tab={tab} scrollTo={scrollTo} className="block w-full text-left">
        <ActionTile icon={icon} label={label} tone={tone} />
      </WorkspaceTabButton>
    );
  }
  return (
    <Link href={href ?? "#"} className="block">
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
  ratePlans = [],
  agencies = [],
  markets = [],
  segments = [],
  sources = [],
  guestReq = EMPTY_GUEST_REQUIREMENTS,
  resDefaults = EMPTY_RESERVATION_DEFAULTS,
  resRequirements = EMPTY_RESERVATION_REQUIREMENTS,
}: {
  rooms: RoomOption[];
  guests: FrontOfficeGuest[];
  t: Dictionary;
  defaultGuestId?: string;
  hotelId: string;
  boardTypes?: DefinitionOption[];
  rateTypes?: DefinitionOption[];
  ratePlans?: RatePlanOption[];
  agencies?: DefinitionOption[];
  markets?: DefinitionOption[];
  segments?: DefinitionOption[];
  sources?: DefinitionOption[];
  guestReq?: GuestRequirements;
  resDefaults?: ReservationDefaults;
  resRequirements?: ReservationRequirements;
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
        ratePlans={ratePlans}
        agencies={agencies}
        markets={markets}
        segments={segments}
        sources={sources}
        guestReq={guestReq}
        resDefaults={resDefaults}
        resRequirements={resRequirements}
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
  ui,
  folioBalanceCents,
  cancelReasons = [],
  cancelReasonRequired = false,
  today,
}: {
  reservation: FrontOfficeReservation;
  t: Dictionary;
  ui: (typeof reservationDetailStrings)["de"];
  folioBalanceCents: number;
  cancelReasons?: CancelReasonOption[];
  cancelReasonRequired?: boolean;
  today?: string;
}) {
  // Check-in and no-show only once the arrival day has come (the server
  // refuses them earlier with "arrival not due" — don't offer a dead button).
  const early = Boolean(today) && reservation.check_in > (today as string);
  const allowed = transitions[reservation.status].filter((s) => !(early && (s === "checked_in" || s === "no_show")));
  if (!allowed.length)
    return (
      <span className="rounded-xl bg-muted px-3 py-1.5 text-xs text-muted-foreground">
        {t.reservations.final}
      </span>
    );
  return (
    <>
      {allowed.map((status) =>
        (status === "cancelled" || status === "no_show") && cancelReasons.length ? (
          <CancelWithReason
            key={status}
            reservation={reservation}
            status={status}
            label={t.reservations.actions[status]}
            ui={ui}
            reasons={cancelReasons}
            reasonRequired={cancelReasonRequired && status === "cancelled"}
          />
        ) : (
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
                ? ui.roomMissing
                : t.reservations.actions[status]}
            </Button>
            {status === "checked_out" && folioBalanceCents > 0 ? (
              <input type="hidden" name="confirm_open_balance" value="yes" />
            ) : null}
          </form>
        ),
      )}
    </>
  );
}

// Cancel / no-show with a typed reason (Settings → Definitions → Reasons).
// Plain <details> popover so it stays a server component; the reason select is
// marked required when the hotel's resDefaultCancelReasonRequired setting is on.
function CancelWithReason({
  reservation,
  status,
  label,
  ui,
  reasons,
  reasonRequired,
}: {
  reservation: FrontOfficeReservation;
  status: "cancelled" | "no_show";
  label: string;
  ui: (typeof reservationDetailStrings)["de"];
  reasons: CancelReasonOption[];
  reasonRequired: boolean;
}) {
  const typed =
    status === "no_show"
      ? reasons.filter((r) => r.reason_type === "no_show" || r.reason_type === "other")
      : reasons.filter((r) => r.reason_type === "cancellation" || r.reason_type === "other");
  const options = typed.length ? typed : reasons;
  return (
    <details className="relative">
      <summary className="inline-flex h-9 cursor-pointer list-none items-center rounded-xl bg-secondary px-3 text-sm font-medium text-secondary-foreground hover:bg-secondary/80 [&::-webkit-details-marker]:hidden">
        {label}
      </summary>
      <form
        action={changeReservationStatus}
        className="absolute left-0 z-30 mt-1 grid w-72 gap-2 rounded-xl border bg-white p-3 shadow-xl"
      >
        <input type="hidden" name="id" value={reservation.id} />
        <input type="hidden" name="status" value={status} />
        <label className="text-xs font-semibold text-slate-600">
          {ui.reason}{reasonRequired ? " *" : ""}
          <select
            name="cancel_reason_id"
            required={reasonRequired}
            defaultValue=""
            className="mt-1 flex h-10 w-full rounded-xl border bg-white px-3 py-2 text-sm font-normal"
          >
            <option value="">—</option>
            {options.map((reason) => (
              <option key={reason.id} value={reason.id}>
                {[reason.code, reason.name].filter(Boolean).join(" · ")}
              </option>
            ))}
          </select>
        </label>
        <label className="text-xs font-semibold text-slate-600">
          {ui.note}
          <Input name="cancel_note" placeholder={ui.optionalNote} className="mt-1 font-normal" />
        </label>
        <Button type="submit" size="sm" variant="secondary">
          {label}
        </Button>
      </form>
    </details>
  );
}

function AvailableRooms({
  rooms,
  reservation,
  t,
}: {
  rooms: RoomOption[];
  reservation: FrontOfficeReservation;
  t: Dictionary;
}) {
  const d = t.workspace.detail;
  const assigned = Boolean(reservation.room_id);
  return (
    <details
      id={`room-change-${reservation.id}`}
      open={!assigned}
      className="scroll-mt-20 rounded-2xl border border-blue-200 bg-blue-50 p-3"
    >
      <summary className="cursor-pointer font-semibold">
        {assigned ? d.changeRoom : d.freeRooms}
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
            <p className="text-xs text-muted-foreground">{d.unassignRoom}</p>
            <SubmitButton className="mt-2 w-full" size="sm" variant="secondary">
              {d.unassignRoom}
            </SubmitButton>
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
              <p className="text-xs text-muted-foreground">{room.housekeeping_status}</p>
              {reservation.adults + reservation.children > 2 ? (
                <p className="mt-1 text-xs text-amber-700">{d.occupancyWarning}</p>
              ) : null}
              <SubmitButton className="mt-2 w-full" size="sm" disabled={current}>
                {current ? d.currentRoom : d.assignRoom}
              </SubmitButton>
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
  return (
    <FolioActionsPanel
      reservationId={reservationId}
      today={today}
      ps={ps}
      products={products}
      currency={currency}
    />
  );
}

function RoomStayGuests({ roomStays, t }: { roomStays: any[]; t: Dictionary }) {
  const d = t.workspace.detail;
  if (!roomStays.length) {
    return (
      <div className="rounded-xl border p-3">
        <h3 className="font-semibold">{d.roomsOccupants}</h3>
        <p className="mt-2 text-sm text-muted-foreground">{d.roomsOccupantsEmpty}</p>
      </div>
    );
  }
  return (
    <div className="rounded-xl border p-3">
      <h3 className="font-semibold">{d.roomsOccupants}</h3>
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

/**
 * What the desk must act on for this stay: an in-house guest past the
 * departure date, a departure today, or nights already stayed with nothing
 * posted to the folio (a 0 balance there only means "not charged yet").
 */
function StayAlertBanner({
  reservation,
  folio,
  today,
  ui,
}: {
  reservation: FrontOfficeReservation;
  folio: ReturnType<typeof buildFolio>;
  today?: string;
  ui: (typeof reservationDetailStrings)["de"];
}) {
  if (!today) return null;
  const alert = stayAlert(reservation, today);
  if (alert?.kind === "missed_arrival") {
    const arrival = `${reservation.check_in.slice(8, 10)}.${reservation.check_in.slice(5, 7)}.${reservation.check_in.slice(0, 4)}`;
    return (
      <p role="alert" className="rounded-xl border border-orange-300 bg-orange-50 p-3 text-sm font-medium text-orange-900">
        ⚠ {ui.missedArrival.replace("{n}", String(alert.days)).replace("{date}", arrival)}
      </p>
    );
  }
  if (reservation.status !== "checked_in") return null;
  const stayedUntil = reservation.check_out < today ? reservation.check_out : today;
  const stayedNights = nights(reservation.check_in, stayedUntil);
  const unposted = stayedNights > 0 && folio.totalChargesCents === 0;
  if (!alert && !unposted) return null;
  const date = `${reservation.check_out.slice(8, 10)}.${reservation.check_out.slice(5, 7)}.${reservation.check_out.slice(0, 4)}`;
  return (
    <div className="space-y-2">
      {alert?.kind === "overdue" ? (
        <p role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-medium text-red-800">
          ⚠ {ui.overdue.replace("{n}", String(alert.days)).replace("{date}", date)}
        </p>
      ) : alert?.kind === "departs_today" ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{ui.departsToday}</p>
      ) : null}
      {unposted ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          {ui.notPosted.replace("{n}", String(stayedNights))}
        </p>
      ) : null}
    </div>
  );
}
