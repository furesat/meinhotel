/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { HotelDefinitionStrings } from "@/lib/hotel-definition-i18n";
import { saveHotelDefinitionGroupAction } from "@/server/actions/hotel-definition";

type Option = [string, string];
type Row = Record<string, any>;

// ---- value helpers -------------------------------------------------------
function group(hotel: Row, name: string): Record<string, any> {
  const settings = hotel?.settings;
  const hd = settings && typeof settings === "object" && !Array.isArray(settings) ? (settings as any).hotelDefinition : null;
  const g = hd && typeof hd === "object" ? hd[name] : null;
  return g && typeof g === "object" && !Array.isArray(g) ? g : {};
}
function str(v: any): string {
  return v === null || v === undefined ? "" : String(v);
}
function refOptions(rows: Row[], label: (r: Row) => string, none: string): Option[] {
  return [["", none], ...(rows ?? []).map((r) => [String(r.id), label(r)] as Option)];
}
function codeName(r: Row): string {
  return [r.code, r.name].filter(Boolean).join(" · ") || String(r.id);
}
function currencyOptions(currencies: Row[], hotelCurrency: string, none: string): Option[] {
  const codes = new Set<string>();
  if (hotelCurrency) codes.add(hotelCurrency);
  for (const c of currencies ?? []) if (c.code) codes.add(String(c.code));
  return [["", none], ...[...codes].sort().map((c) => [c, c] as Option)];
}

// ---- field primitives ----------------------------------------------------
function TField(p: { name: string; label: string; type?: string; defaultValue?: string | number; hint?: string; step?: string; placeholder?: string }) {
  return (
    <div>
      <Label htmlFor={p.name}>{p.label}</Label>
      <Input id={p.name} name={p.name} type={p.type ?? "text"} defaultValue={p.defaultValue} step={p.step} placeholder={p.placeholder} />
      {p.hint ? <p className="mt-1 text-xs text-muted-foreground">{p.hint}</p> : null}
    </div>
  );
}
function TArea(p: { name: string; label: string; defaultValue?: string; hint?: string; rows?: number }) {
  return (
    <div className="sm:col-span-2">
      <Label htmlFor={p.name}>{p.label}</Label>
      <textarea id={p.name} name={p.name} defaultValue={p.defaultValue} rows={p.rows ?? 3} className="flex w-full rounded-xl border bg-white px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground focus:border-slate-400 focus:ring-4 focus:ring-slate-200" />
      {p.hint ? <p className="mt-1 text-xs text-muted-foreground">{p.hint}</p> : null}
    </div>
  );
}
function TSelect(p: { name: string; label: string; defaultValue?: string; options: Option[]; hint?: string }) {
  return (
    <div>
      <Label htmlFor={p.name}>{p.label}</Label>
      <select id={p.name} name={p.name} defaultValue={p.defaultValue} className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
        {p.options.map(([v, l]) => (
          <option key={v} value={v}>{l}</option>
        ))}
      </select>
      {p.hint ? <p className="mt-1 text-xs text-muted-foreground">{p.hint}</p> : null}
    </div>
  );
}
function TCheck(p: { name: string; label: string; defaultChecked?: boolean }) {
  return (
    <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm">
      <input type="checkbox" name={p.name} defaultChecked={p.defaultChecked} className="h-4 w-4" />
      <span>{p.label}</span>
    </label>
  );
}
function TColor(p: { name: string; label: string; defaultValue?: string }) {
  return (
    <div>
      <Label htmlFor={p.name}>{p.label}</Label>
      <input id={p.name} name={p.name} type="color" defaultValue={p.defaultValue || "#9352f4"} className="h-10 w-full cursor-pointer rounded-xl border bg-white px-1" />
    </div>
  );
}
function GroupForm({ groupName, children, save }: { groupName: string; children: React.ReactNode; save: string }) {
  return (
    <form action={saveHotelDefinitionGroupAction} className="space-y-4">
      <input type="hidden" name="__group" value={groupName} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
      <Button className="sm:w-fit">{save}</Button>
    </form>
  );
}
function Panel({ id, title, open, children }: { id: string; title: string; open: boolean; children: React.ReactNode }) {
  return (
    <details id={id} open={open} className="group rounded-2xl border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span>{title}</span>
        <span className="text-muted-foreground transition group-open:rotate-180">▾</span>
      </summary>
      <div className="border-t px-4 py-4">{children}</div>
    </details>
  );
}

// ---- Section 1: Basic hotel profile (Grundeinstellungen) -----------------
export function HotelProfileSection({ hd, hotel, currencies }: { hd: HotelDefinitionStrings; hotel: Row; currencies: Row[] }) {
  const p = group(hotel, "profile");
  const t = hd.profile;
  const ownership = hd.ownership;
  const ownershipOptions: Option[] = (["hotel", "apart", "hostel", "resort", "boutique", "villa", "pension", "other"] as const).map((k) => [k, ownership[k]]);
  const curOptions = currencyOptions(currencies, str(hotel?.currency), hd.none);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t.title}</CardTitle>
        <CardDescription>{t.subtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={saveHotelDefinitionGroupAction} className="space-y-4">
          <input type="hidden" name="__group" value="profile" />
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <TField name="subdomain" label={t.subdomain} defaultValue={str(p.subdomain)} hint={t.subdomainHint} />
            <TField name="hotelGroup" label={t.hotelGroup} defaultValue={str(p.hotelGroup)} />
            <TField name="authorizedPerson" label={t.authorizedPerson} defaultValue={str(p.authorizedPerson)} />
            <TField name="starRating" type="number" label={t.starRating} defaultValue={str(p.starRating)} />
            <TField name="conceptName" label={t.conceptName} defaultValue={str(p.conceptName)} />
            <TSelect name="ownershipType" label={t.ownershipType} defaultValue={str(p.ownershipType) || "hotel"} options={ownershipOptions} />
            <TField name="logoUrl" label={t.logoUrl} defaultValue={str(p.logoUrl)} placeholder="https://…" />
            <TArea name="description" label={t.description} defaultValue={str(p.description)} hint={t.descriptionHint} rows={4} />
          </div>
          <fieldset className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2 lg:grid-cols-4">
            <legend className="px-1 text-xs font-semibold text-muted-foreground">{t.capacityGroup}</legend>
            <TField name="roomCapacity" type="number" label={t.roomCapacity} defaultValue={str(p.roomCapacity)} />
            <TField name="bedCapacity" type="number" label={t.bedCapacity} defaultValue={str(p.bedCapacity)} />
            <TField name="officialRoomCapacity" type="number" label={t.officialRoomCapacity} defaultValue={str(p.officialRoomCapacity)} />
            <TField name="officialBedCapacity" type="number" label={t.officialBedCapacity} defaultValue={str(p.officialBedCapacity)} />
          </fieldset>
          <fieldset className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="px-1 text-xs font-semibold text-muted-foreground">{t.currencyGroup}</legend>
            <TSelect name="folioCurrency" label={t.folioCurrency} defaultValue={str(p.folioCurrency)} options={curOptions} />
            <div>
              <Label htmlFor="priceCurrency">{t.priceCurrency}</Label>
              <Input id="priceCurrency" value={str(hotel?.currency)} readOnly disabled />
              <p className="mt-1 text-xs text-muted-foreground">{t.priceCurrencyHint}</p>
            </div>
            <TSelect name="posCurrency" label={t.posCurrency} defaultValue={str(p.posCurrency)} options={curOptions} />
          </fieldset>
          <fieldset className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2">
            <legend className="px-1 text-xs font-semibold text-muted-foreground">{t.locationGroup}</legend>
            <TField name="latitude" type="number" step="any" label={t.latitude} defaultValue={str(p.latitude)} />
            <TField name="longitude" type="number" step="any" label={t.longitude} defaultValue={str(p.longitude)} />
          </fieldset>
          <Button className="sm:w-fit">{hd.actions.save}</Button>
        </form>
      </CardContent>
    </Card>
  );
}

// ---- Section 2: Default hotel settings (Varsayılan Otel Ayarları) --------
export function HotelDefaultsSection({
  hd,
  hotel,
  departments,
  revenueCodes,
  roomTypes,
  agencies,
  openGroup,
}: {
  hd: HotelDefinitionStrings;
  hotel: Row;
  departments: Row[];
  revenueCodes: Row[];
  roomTypes: Row[];
  agencies: Row[];
  openGroup?: string;
}) {
  const dep = refOptions(departments, codeName, hd.none);
  const rev = refOptions(revenueCodes, codeName, hd.none);
  const rt = refOptions(roomTypes, codeName, hd.none);
  const ag = refOptions(agencies, codeName, hd.none);

  const gDep = group(hotel, "departments");
  const gGen = group(hotel, "general");
  const gOnl = group(hotel, "online");
  const gNot = group(hotel, "notification");
  const gAcc = group(hotel, "accounting");
  const gPro = group(hotel, "promotionAlerts");
  const gThe = group(hotel, "theme");
  const gSms = group(hotel, "sms");
  const gPor = group(hotel, "portal");

  const isOpen = (name: string, fallback = false) => (openGroup ? openGroup === name : fallback);
  const save = hd.actions.save;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{hd.defaults.title}</CardTitle>
        <CardDescription>{hd.defaults.subtitle}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {/* Departments & revenue routing */}
        <Panel id="departments" title={hd.groups.departments} open={isOpen("departments", true)}>
          <GroupForm groupName="departments" save={save}>
            <TSelect name="accommodationDepartmentId" label={hd.departments.accommodationDepartment} defaultValue={str(gDep.accommodationDepartmentId)} options={dep} />
            <TSelect name="accommodationRevenueCodeId" label={hd.departments.accommodationRevenue} defaultValue={str(gDep.accommodationRevenueCodeId)} options={rev} />
            <TSelect name="switchboardDepartmentId" label={hd.departments.switchboardDepartment} defaultValue={str(gDep.switchboardDepartmentId)} options={dep} />
            <TSelect name="switchboardRevenueCodeId" label={hd.departments.switchboardRevenue} defaultValue={str(gDep.switchboardRevenueCodeId)} options={rev} />
            <TSelect name="transferDepartmentId" label={hd.departments.transferDepartment} defaultValue={str(gDep.transferDepartmentId)} options={dep} />
            <TSelect name="transferRevenueCodeId" label={hd.departments.transferRevenue} defaultValue={str(gDep.transferRevenueCodeId)} options={rev} />
            <TSelect name="noShowDepartmentId" label={hd.departments.noShowDepartment} defaultValue={str(gDep.noShowDepartmentId)} options={dep} />
            <TSelect name="noShowRevenueCodeId" label={hd.departments.noShowRevenue} defaultValue={str(gDep.noShowRevenueCodeId)} options={rev} />
            <TSelect name="cashDepartmentId" label={hd.departments.cashDepartment} defaultValue={str(gDep.cashDepartmentId)} options={dep} />
            <TField name="cashFolioLabel" label={hd.departments.cashFolioLabel} defaultValue={str(gDep.cashFolioLabel)} />
            <TField name="prepaidInvoiceAccountName" label={hd.departments.prepaidInvoiceAccount} defaultValue={str(gDep.prepaidInvoiceAccountName)} />
          </GroupForm>
        </Panel>

        {/* General */}
        <Panel id="general" title={hd.groups.general} open={isOpen("general")}>
          <GroupForm groupName="general" save={save}>
            <TSelect name="defaultLanguage" label={hd.general.defaultLanguage} defaultValue={str(gGen.defaultLanguage) || "de"} options={[["de", "Deutsch"], ["en", "English"], ["tr", "Türkçe"]]} />
            <TField name="reservationEmail" type="email" label={hd.general.reservationEmail} defaultValue={str(gGen.reservationEmail)} />
            <TField name="timezone" label={hd.general.timezone} defaultValue={str(gGen.timezone) || str(hotel?.timezone)} />
            <TField name="checkInTime" type="time" label={hd.general.checkInTime} defaultValue={str(gGen.checkInTime)} />
            <TField name="checkOutTime" type="time" label={hd.general.checkOutTime} defaultValue={str(gGen.checkOutTime)} />
            <TField name="paxFormula" label={hd.general.paxFormula} defaultValue={str(gGen.paxFormula)} placeholder="Adult + PaidChild/2" />
            <TField name="ratePaxFormula" label={hd.general.ratePaxFormula} defaultValue={str(gGen.ratePaxFormula)} />
            <TField name="posVersion" label={hd.general.posVersion} defaultValue={str(gGen.posVersion)} placeholder="V3.2" />
            <TField name="posDayEndHour" type="number" label={hd.general.posDayEndHour} defaultValue={str(gGen.posDayEndHour)} />
            <TSelect name="boardSplitMethod" label={hd.general.boardSplitMethod} defaultValue={str(gGen.boardSplitMethod) || "passive"} options={[["active", hd.boardSplit.active], ["passive", hd.boardSplit.passive]]} />
            <TSelect name="doorCardType" label={hd.general.doorCardType} defaultValue={str(gGen.doorCardType) || "none"} options={(["none", "vingcard", "onity", "salto", "other"] as const).map((k) => [k, hd.doorCard[k]])} />
            <TField name="brand" label={hd.general.brand} defaultValue={str(gGen.brand)} />
          </GroupForm>
        </Panel>

        {/* Online reservation */}
        <Panel id="online" title={hd.groups.online} open={isOpen("online")}>
          <GroupForm groupName="online" save={save}>
            <TSelect name="defaultRoomTypeId" label={hd.online.defaultRoomType} defaultValue={str(gOnl.defaultRoomTypeId)} options={rt} />
            <TSelect name="onlineAgencyId" label={hd.online.onlineAgency} defaultValue={str(gOnl.onlineAgencyId)} options={ag} />
            <TField name="whatsapp" label={hd.online.whatsapp} defaultValue={str(gOnl.whatsapp)} />
            <TField name="maxAdults" type="number" label={hd.online.maxAdults} defaultValue={str(gOnl.maxAdults)} />
            <TField name="maxChildren" type="number" label={hd.online.maxChildren} defaultValue={str(gOnl.maxChildren)} />
            <TField name="maxBabyAge" type="number" label={hd.online.maxBabyAge} defaultValue={str(gOnl.maxBabyAge)} />
            <TField name="minChildAge" type="number" label={hd.online.minChildAge} defaultValue={str(gOnl.minChildAge)} />
            <TField name="maxTeenAge" type="number" label={hd.online.maxTeenAge} defaultValue={str(gOnl.maxTeenAge)} />
            <TField name="minStay" type="number" label={hd.online.minStay} defaultValue={str(gOnl.minStay)} />
            <TField name="optionDays" type="number" label={hd.online.optionDays} defaultValue={str(gOnl.optionDays)} />
            <TField name="bookableAfterDays" type="number" label={hd.online.bookableAfterDays} defaultValue={str(gOnl.bookableAfterDays)} />
            <TField name="maxVisibleRooms" type="number" label={hd.online.maxVisibleRooms} defaultValue={str(gOnl.maxVisibleRooms)} />
            <TField name="seasonStart" type="date" label={hd.online.seasonStart} defaultValue={str(gOnl.seasonStart)} />
            <TField name="seasonEnd" type="date" label={hd.online.seasonEnd} defaultValue={str(gOnl.seasonEnd)} />
            <TField name="visibleCommissionTypes" label={hd.online.visibleCommissionTypes} defaultValue={str(gOnl.visibleCommissionTypes)} />
            <TField name="cnameWeb" label={hd.online.cnameWeb} defaultValue={str(gOnl.cnameWeb)} />
            <TField name="chatId" label={hd.online.chatId} defaultValue={str(gOnl.chatId)} />
            <TField name="dashboardAppImageUrl" label={hd.online.dashboardAppImageUrl} defaultValue={str(gOnl.dashboardAppImageUrl)} />
            <TCheck name="askBirthDate" label={hd.online.askBirthDate} defaultChecked={gOnl.askBirthDate === true} />
            <TCheck name="couplesOnly" label={hd.online.couplesOnly} defaultChecked={gOnl.couplesOnly === true} />
            <TCheck name="showPriceType" label={hd.online.showPriceType} defaultChecked={gOnl.showPriceType === true} />
            <TCheck name="hideOnPortal" label={hd.online.hideOnPortal} defaultChecked={gOnl.hideOnPortal === true} />
            <TCheck name="useRoomMultiplier" label={hd.online.useRoomMultiplier} defaultChecked={gOnl.useRoomMultiplier === true} />
            <TCheck name="sendStopAfterNegative" label={hd.online.sendStopAfterNegative} defaultChecked={gOnl.sendStopAfterNegative === true} />
          </GroupForm>
        </Panel>

        {/* Identity reporting (KBS) */}
        <Panel id="notification" title={hd.groups.notification} open={isOpen("notification")}>
          <GroupForm groupName="notification" save={save}>
            <TSelect name="kbsMode" label={hd.notification.kbsMode} defaultValue={str(gNot.kbsMode) || "none"} options={(["police", "gendarmerie", "none"] as const).map((k) => [k, hd.kbsMode[k]])} />
            <TField name="policeCode" label={hd.notification.policeCode} defaultValue={str(gNot.policeCode)} />
            <TField name="kbsUsername" label={hd.notification.kbsUsername} defaultValue={str(gNot.kbsUsername)} />
            <TField name="kbsPassword" type="password" label={hd.notification.kbsPassword} defaultValue={str(gNot.kbsPassword)} />
            <TField name="gendarmeriePersonnelId" label={hd.notification.gendarmeriePersonnelId} defaultValue={str(gNot.gendarmeriePersonnelId)} />
            <TCheck name="autoIdentityNotification" label={hd.notification.autoIdentityNotification} defaultChecked={gNot.autoIdentityNotification === true} />
          </GroupForm>
        </Panel>

        {/* Accounting */}
        <Panel id="accounting" title={hd.groups.accounting} open={isOpen("accounting")}>
          <GroupForm groupName="accounting" save={save}>
            <TField name="dailyFrontCashAdvanceCents" type="number" label={hd.accounting.dailyFrontCashAdvance} defaultValue={str(gAcc.dailyFrontCashAdvanceCents)} />
            <TField name="frontCashAccountingNo" label={hd.accounting.frontCashAccountingNo} defaultValue={str(gAcc.frontCashAccountingNo)} />
            <TField name="mainCashAccountCode" label={hd.accounting.mainCashAccountCode} defaultValue={str(gAcc.mainCashAccountCode)} />
            <TField name="accountingCode" label={hd.accounting.accountingCode} defaultValue={str(gAcc.accountingCode)} />
            <TField name="frontOfficeAccountCode" label={hd.accounting.frontOfficeAccountCode} defaultValue={str(gAcc.frontOfficeAccountCode)} />
            <TField name="accountingEmail" type="email" label={hd.accounting.accountingEmail} defaultValue={str(gAcc.accountingEmail)} />
            <TField name="roundingAccountName" label={hd.accounting.roundingAccountName} defaultValue={str(gAcc.roundingAccountName)} />
            <TField name="incomeAccountCode" label={hd.accounting.incomeAccountCode} defaultValue={str(gAcc.incomeAccountCode)} />
            <TField name="expenseAccountCode" label={hd.accounting.expenseAccountCode} defaultValue={str(gAcc.expenseAccountCode)} />
            <TField name="creditCardAccountCode" label={hd.accounting.creditCardAccountCode} defaultValue={str(gAcc.creditCardAccountCode)} />
            <TField name="bankAccountCode" label={hd.accounting.bankAccountCode} defaultValue={str(gAcc.bankAccountCode)} />
          </GroupForm>
        </Panel>

        {/* Promotion alerts */}
        <Panel id="promotionAlerts" title={hd.groups.promotionAlerts} open={isOpen("promotionAlerts")}>
          <GroupForm groupName="promotionAlerts" save={save}>
            <TField name="percentageAlert" type="number" label={hd.promotionAlerts.percentageAlert} defaultValue={str(gPro.percentageAlert)} />
            <TField name="smsRecipients" label={hd.promotionAlerts.smsRecipients} defaultValue={str(gPro.smsRecipients)} hint={hd.promotionAlerts.recipientsHint} />
            <TField name="emailRecipients" label={hd.promotionAlerts.emailRecipients} defaultValue={str(gPro.emailRecipients)} hint={hd.promotionAlerts.recipientsHint} />
          </GroupForm>
        </Panel>

        {/* Theme */}
        <Panel id="theme" title={hd.groups.theme} open={isOpen("theme")}>
          <GroupForm groupName="theme" save={save}>
            <TColor name="primaryColor" label={hd.theme.primaryColor} defaultValue={str(gThe.primaryColor)} />
            <TColor name="accentColor" label={hd.theme.accentColor} defaultValue={str(gThe.accentColor) || "#a6bef7"} />
            <TColor name="warnColor" label={hd.theme.warnColor} defaultValue={str(gThe.warnColor) || "#f4a4a4"} />
            <TField name="logoUrl" label={hd.theme.logoUrl} defaultValue={str(gThe.logoUrl)} placeholder="https://…" />
            <TField name="faviconUrl" label={hd.theme.faviconUrl} defaultValue={str(gThe.faviconUrl)} placeholder="https://…" />
            <TArea name="promotionPopup" label={hd.theme.promotionPopup} defaultValue={str(gThe.promotionPopup)} />
            <TArea name="themeJson" label={hd.theme.themeJson} defaultValue={str(gThe.themeJson)} hint={hd.theme.themeJsonHint} rows={4} />
          </GroupForm>
        </Panel>

        {/* SMS */}
        <Panel id="sms" title={hd.groups.sms} open={isOpen("sms")}>
          <GroupForm groupName="sms" save={save}>
            <TField name="provider" label={hd.sms.provider} defaultValue={str(gSms.provider)} />
            <TField name="username" label={hd.sms.username} defaultValue={str(gSms.username)} />
            <TField name="password" type="password" label={hd.sms.password} defaultValue={str(gSms.password)} />
            <TField name="senderName" label={hd.sms.senderName} defaultValue={str(gSms.senderName)} />
            <TField name="enabledEvents" label={hd.sms.enabledEvents} defaultValue={str(gSms.enabledEvents)} hint={hd.sms.enabledEventsHint} />
            <TArea name="reservationTemplate" label={hd.sms.reservationTemplate} defaultValue={str(gSms.reservationTemplate)} />
            <TArea name="checkinTemplate" label={hd.sms.checkinTemplate} defaultValue={str(gSms.checkinTemplate)} />
            <TArea name="paymentTemplate" label={hd.sms.paymentTemplate} defaultValue={str(gSms.paymentTemplate)} />
            <TArea name="cancellationTemplate" label={hd.sms.cancellationTemplate} defaultValue={str(gSms.cancellationTemplate)} />
          </GroupForm>
        </Panel>

        {/* Portal */}
        <Panel id="portal" title={hd.groups.portal} open={isOpen("portal")}>
          <GroupForm groupName="portal" save={save}>
            <TField name="portalId" label={hd.portal.portalId} defaultValue={str(gPor.portalId)} />
            <TSelect name="visibility" label={hd.portal.visibility} defaultValue={str(gPor.visibility) || "public"} options={[["public", hd.visibility.public], ["hidden", hd.visibility.hidden]]} />
            <TField name="contact" label={hd.portal.contact} defaultValue={str(gPor.contact)} />
            <TArea name="description" label={hd.portal.description} defaultValue={str(gPor.description)} />
            <TCheck name="enabled" label={hd.portal.enabled} defaultChecked={gPor.enabled === true} />
          </GroupForm>
        </Panel>
      </CardContent>
    </Card>
  );
}
