/* eslint-disable @typescript-eslint/no-explicit-any */
/* eslint-disable @next/next/no-img-element */
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CopyField } from "@/components/settings/copy-field";
import { ConfirmSubmit } from "@/components/ui/confirm-submit";
import type { WebsiteSettingsStrings } from "@/lib/website-settings-i18n";
import { WEBSITE_SETTINGS_CATALOG, type WebsiteFieldDef, type WebsiteGroupDef } from "@/lib/validations/website-settings";
import { buildWebsiteConfig } from "@/lib/website/config";
import { WEBSITE_LOCALES } from "@/lib/website/locale";
import { PAYMENT_MODES } from "@/lib/website/payment";
import { EXTRA_PRICING_MODES } from "@/lib/website/extras";
import { LOCALE_LABELS } from "@/lib/localization/registry";
import {
  addWebsiteDomainAction,
  deleteWebsiteDomainAction,
  deleteWebsiteExtraAction,
  deleteWebsiteMediaAction,
  saveWebsiteExtraAction,
  saveWebsiteRoomContentAction,
  saveWebsiteSettingsGroupAction,
  updateWebsiteDomainAction,
  uploadWebsiteMediaAction,
} from "@/server/actions/website-settings";

type Row = Record<string, any>;

const FIELD_CLASS =
  "flex w-full rounded-xl border bg-white px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200";

function str(value: any): string {
  return value === null || value === undefined ? "" : String(value);
}

function lookup(source: any, path: string): any {
  return path.split(".").reduce((node: any, key) => (node == null ? undefined : node[key]), source);
}

function localized(value: any, locale: string): string {
  if (value && typeof value === "object" && !Array.isArray(value)) return str(value[locale]);
  return "";
}

/** Localized list → one line per item, per locale (zipped back on save). */
function lines(value: any, locale: string): string {
  if (!Array.isArray(value)) return "";
  return value.map((item) => localized(item, locale)).join("\n");
}

function label(w: WebsiteSettingsStrings, key: string): string {
  return (w.fields as Record<string, string>)[key] ?? key;
}

function GroupField({ field, value, w }: { field: WebsiteFieldDef; value: any; w: WebsiteSettingsStrings }) {
  const name = field.key;
  const text = label(w, field.key);

  if (field.type === "toggle") {
    return (
      <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm sm:col-span-2">
        <input type="checkbox" name={name} defaultChecked={value === true} className="h-4 w-4" />
        <span>{text}</span>
      </label>
    );
  }

  if (field.type === "paymentModes") {
    // No payment provider is connected yet: online bookings are always "pay at
    // the hotel". The other modes are shown, locked, so the hotel sees what is
    // coming instead of ticking options that would silently be ignored.
    return (
      <div className="sm:col-span-2">
        <Label>{text}</Label>
        <input type="hidden" name={name} value="pay_at_hotel" />
        <div className="flex flex-wrap gap-2">
          {PAYMENT_MODES.map((option) => (
            <label
              key={option}
              className={`flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm ${option === "pay_at_hotel" ? "" : "text-muted-foreground"}`}
            >
              <input type="checkbox" checked={option === "pay_at_hotel"} disabled readOnly className="h-4 w-4" />
              <span>
                {w.paymentModeLabels[option]}
                {option === "pay_at_hotel" ? null : <span className="ml-1 text-xs">({w.paymentModeSoon})</span>}
              </span>
            </label>
          ))}
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{w.paymentModeHint}</p>
      </div>
    );
  }

  if (field.type === "locales") {
    const options: string[] = [...WEBSITE_LOCALES];
    const selected: string[] = Array.isArray(value) ? value.map(String) : [];
    return (
      <div className="sm:col-span-2">
        <Label>{text}</Label>
        <div className="flex flex-wrap gap-2">
          {options.map((option) => (
            <label key={option} className="flex min-h-11 items-center gap-2 rounded-xl border px-3 text-sm">
              <input type="checkbox" name={name} value={option} defaultChecked={selected.includes(option)} className="h-4 w-4" />
              <span>{LOCALE_LABELS[option as keyof typeof LOCALE_LABELS] ?? option}</span>
            </label>
          ))}
        </div>
      </div>
    );
  }

  if (field.type === "localized" || field.type === "localizedLong" || field.type === "localizedLines") {
    return (
      <div className="sm:col-span-2">
        <Label>{text}</Label>
        <div className="grid gap-2 lg:grid-cols-3">
          {WEBSITE_LOCALES.map((locale) => (
            <label key={locale} className="block">
              <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                {LOCALE_LABELS[locale]}
              </span>
              {field.type === "localized" ? (
                <Input name={`${name}.${locale}`} defaultValue={localized(value, locale)} />
              ) : (
                <textarea
                  name={`${name}.${locale}`}
                  rows={field.type === "localizedLines" ? 5 : 4}
                  defaultValue={field.type === "localizedLines" ? lines(value, locale) : localized(value, locale)}
                  className={FIELD_CLASS}
                />
              )}
            </label>
          ))}
        </div>
      </div>
    );
  }

  const input = (() => {
    switch (field.type) {
      case "color":
        return (
          <div className="flex items-center gap-2">
            <Input name={name} defaultValue={str(value)} placeholder="#1f3b33" />
            <span aria-hidden className="h-9 w-9 shrink-0 rounded-lg border" style={{ background: str(value) || "transparent" }} />
          </div>
        );
      case "time":
        return <Input name={name} type="time" defaultValue={str(value).slice(0, 5)} />;
      case "number":
        return <Input name={name} defaultValue={str(value)} inputMode="decimal" />;
      case "email":
        return <Input name={name} type="email" defaultValue={str(value)} />;
      case "url":
        return <Input name={name} type="url" defaultValue={str(value)} />;
      default:
        return <Input name={name} defaultValue={str(value)} />;
    }
  })();

  return (
    <div>
      <Label>{text}</Label>
      {input}
    </div>
  );
}

function Panel({
  id,
  title,
  open,
  children,
}: {
  id: string;
  title: string;
  open: boolean;
  children: React.ReactNode;
}) {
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

export function WebsiteSection({
  w,
  hotel,
  site,
  roomTypes,
  roomContent,
  extras,
  media,
  domains,
  openGroup,
  origin,
  serviceKeyConfigured,
}: {
  w: WebsiteSettingsStrings;
  hotel: Row;
  site: Row | null;
  roomTypes: Row[];
  roomContent: Row[];
  extras: Row[];
  media: Row[];
  domains: Row[];
  openGroup?: string;
  origin: string;
  /** Without the server key the public site cannot read anything at all. */
  serviceKeyConfigured: boolean;
}) {
  // What the live site currently resolves to — the forms start from exactly
  // that, whether it comes from a website row or from the PMS defaults.
  const config = buildWebsiteConfig({ hotel: hotel as any, site: site as any, domains: domains as any });
  const basePath = `/hotel/${config.slug}`;
  const contentByRoom = new Map(roomContent.map((row) => [row.room_type_id, row]));

  const columnValue = (key: string): any => {
    if (site) return site[key];
    switch (key) {
      case "slug":
        return config.slug;
      case "published":
        return config.published;
      case "default_locale":
        return config.defaultLocale;
      case "locales":
        return config.locales;
      case "currency":
        return config.currency;
      case "payment_modes":
        return config.paymentModes.length ? config.paymentModes : ["pay_at_hotel"];
      default:
        return undefined;
    }
  };

  const groupValue = (group: WebsiteGroupDef, field: WebsiteFieldDef): any => {
    if (group.target === "columns") return columnValue(field.key);
    const stored = lookup(site?.[group.key], field.key);
    if (stored !== undefined && stored !== null) return stored;
    // No stored value yet → show what the website derives from the PMS today.
    return lookup((config as any)[group.key], field.key);
  };

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>{w.title}</CardTitle>
          <CardDescription>{w.subtitle}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <CopyField value={`${origin}${basePath}/${config.defaultLocale}`} />
          <div className="flex flex-wrap gap-2">
            {config.locales.map((locale) => (
              <a
                key={locale}
                href={`${basePath}/${locale}`}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl border bg-white px-3 py-2 text-xs font-semibold uppercase hover:bg-slate-50"
              >
                {locale}
              </a>
            ))}
            <Link
              href="/settings?section=booking-engine"
              className="rounded-xl border bg-white px-3 py-2 text-xs font-semibold hover:bg-slate-50"
            >
              Booking Engine ↗
            </Link>
          </div>
          {!serviceKeyConfigured ? (
            <p className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">{w.serviceKeyMissing}</p>
          ) : null}
          {!config.published ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">
              {w.fields.published}: ✗
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-6">
          {WEBSITE_SETTINGS_CATALOG.map((group, index) => (
            <Panel
              key={group.key}
              id={group.key}
              title={(w.groups as Record<string, string>)[group.key] ?? group.key}
              open={openGroup ? openGroup === group.key : index === 0}
            >
              <form action={saveWebsiteSettingsGroupAction} className="space-y-4">
                <input type="hidden" name="__group" value={group.key} />
                <div className="grid gap-3 sm:grid-cols-2">
                  {group.fields.map((field) => (
                    <GroupField key={field.key} field={field} value={groupValue(group, field)} w={w} />
                  ))}
                </div>
                <Button className="sm:w-fit">{w.save}</Button>
              </form>
            </Panel>
          ))}

          {/* Room marketing content — one panel per EXISTING PMS room type. */}
          <Panel id="rooms" title={w.groups.rooms} open={openGroup === "rooms"}>
            <p className="mb-3 text-sm text-muted-foreground">{w.room.hint}</p>
            <div className="space-y-3">
              {roomTypes.map((roomType) => {
                const content = contentByRoom.get(roomType.id) ?? {};
                return (
                  <details key={roomType.id} className="rounded-xl border">
                    <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                      <span>
                        {[roomType.code, roomType.name].filter(Boolean).join(" · ")}
                        {content.slug ? <span className="ml-2 text-xs text-muted-foreground">/{content.slug}</span> : null}
                      </span>
                      <span className="text-xs text-muted-foreground">{content.id ? "✓" : "—"}</span>
                    </summary>
                    <form action={saveWebsiteRoomContentAction} className="space-y-4 border-t px-3 py-4">
                      <input type="hidden" name="room_type_id" value={roomType.id} />
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div>
                          <Label>{w.room.slug}</Label>
                          <Input name="slug" defaultValue={str(content.slug)} placeholder={str(roomType.code).toLowerCase()} required />
                        </div>
                        <div>
                          <Label>{w.room.size}</Label>
                          <Input name="size_sqm" defaultValue={str(content.size_sqm)} inputMode="numeric" />
                        </div>
                        <div>
                          <Label>{w.room.bed}</Label>
                          <Input name="bed_setup" defaultValue={str(content.bed_setup)} />
                        </div>
                        <div>
                          <Label>{w.room.sort}</Label>
                          <Input name="sort_order" defaultValue={str(content.sort_order ?? 0)} inputMode="numeric" />
                        </div>
                      </div>

                      {(
                        [
                          ["title", w.room.name, "localized"],
                          ["description", w.room.description, "localizedLong"],
                          ["view_label", w.room.view, "localized"],
                          ["highlights", w.room.highlights, "localizedLines"],
                          ["amenities", w.room.amenities, "localizedLines"],
                        ] as const
                      ).map(([key, text, type]) => (
                        <div key={key}>
                          <Label>{text}</Label>
                          <div className="grid gap-2 lg:grid-cols-3">
                            {WEBSITE_LOCALES.map((locale) => (
                              <label key={locale} className="block">
                                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                  {LOCALE_LABELS[locale]}
                                </span>
                                {type === "localized" ? (
                                  <Input
                                    name={`${key}.${locale}`}
                                    defaultValue={localized(content[key], locale)}
                                    placeholder={key === "title" ? str(roomType.name) : undefined}
                                  />
                                ) : (
                                  <textarea
                                    name={`${key}.${locale}`}
                                    rows={type === "localizedLines" ? 5 : 4}
                                    defaultValue={
                                      type === "localizedLines" ? lines(content[key], locale) : localized(content[key], locale)
                                    }
                                    className={FIELD_CLASS}
                                  />
                                )}
                              </label>
                            ))}
                          </div>
                          {type === "localizedLines" ? (
                            <p className="mt-1 text-xs text-muted-foreground">{w.room.linesHint}</p>
                          ) : null}
                        </div>
                      ))}

                      <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm">
                        <input type="checkbox" name="published" defaultChecked={content.published !== false} className="h-4 w-4" />
                        <span>{w.room.published}</span>
                      </label>
                      <Button className="sm:w-fit">{w.save}</Button>
                    </form>
                  </details>
                );
              })}
            </div>
          </Panel>

          {/* Extras */}
          <Panel id="extras" title={w.groups.extras} open={openGroup === "extras"}>
            <p className="mb-3 text-sm text-muted-foreground">{w.extras.hint}</p>
            <div className="space-y-3">
              {extras.map((extra) => (
                <details key={extra.id} className="rounded-xl border">
                  <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                    <span>
                      {extra.code}
                      <span className="ml-2 text-xs text-muted-foreground">
                        {((extra.price_cents ?? 0) / 100).toFixed(2)} {extra.currency ?? hotel.currency} ·{" "}
                        {(w.extras.modes as Record<string, string>)[extra.pricing_mode] ?? extra.pricing_mode}
                      </span>
                    </span>
                    <span className="text-xs text-muted-foreground">{extra.active ? "✓" : "—"}</span>
                  </summary>
                  <div className="space-y-3 border-t px-3 py-4">
                    <ExtraForm extra={extra} w={w} />
                    <DeleteExtra id={extra.id} w={w} />
                  </div>
                </details>
              ))}
              <details className="rounded-xl border">
                <summary className="cursor-pointer list-none px-3 py-2 text-sm font-medium [&::-webkit-details-marker]:hidden">
                  + {w.extras.newExtra}
                </summary>
                <div className="border-t px-3 py-4">
                  <ExtraForm extra={null} w={w} />
                </div>
              </details>
            </div>
          </Panel>

          {/* Photos */}
          <Panel id="media" title={w.groups.media} open={openGroup === "media"}>
            <p className="mb-3 text-sm text-muted-foreground">{w.media.hint}</p>
            <form action={uploadWebsiteMediaAction} className="grid gap-3 sm:grid-cols-2">
              <div>
                <Label>{w.media.collection}</Label>
                <select name="collection" className="h-10 w-full rounded-xl border bg-white px-3 text-sm" defaultValue="gallery">
                  {(["hero", "gallery", "room"] as const).map((collection) => (
                    <option key={collection} value={collection}>
                      {w.media.collections[collection]}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>{w.media.roomType}</Label>
                <select name="room_type_id" className="h-10 w-full rounded-xl border bg-white px-3 text-sm" defaultValue="">
                  <option value="">—</option>
                  {roomTypes.map((roomType) => (
                    <option key={roomType.id} value={roomType.id}>
                      {[roomType.code, roomType.name].filter(Boolean).join(" · ")}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <Label>{w.media.alt}</Label>
                <Input name="alt" />
              </div>
              <div>
                <Label>{w.media.file}</Label>
                <input
                  type="file"
                  name="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,image/svg+xml"
                  required
                  className="block w-full text-sm file:mr-3 file:rounded-lg file:border file:bg-white file:px-3 file:py-2 file:text-sm"
                />
              </div>
              <Button className="sm:w-fit">{w.media.upload}</Button>
            </form>

            {media.length ? (
              <ul className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {media.map((image) => (
                  <li key={image.id} className="overflow-hidden rounded-xl border">
                    <img src={image.url} alt="" loading="lazy" className="h-28 w-full object-cover" />
                    <div className="flex items-center justify-between gap-2 px-2 py-1 text-[11px] text-muted-foreground">
                      <span>{w.media.collections[image.collection as keyof typeof w.media.collections] ?? image.collection}</span>
                      <form action={deleteWebsiteMediaAction}>
                        <input type="hidden" name="id" value={image.id} />
                        <button className="text-rose-600 hover:underline">{w.remove}</button>
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">{w.media.empty}</p>
            )}
          </Panel>

          {/* Domains */}
          <Panel id="domains" title={w.groups.domains} open={openGroup === "domains"}>
            <p className="mb-3 text-sm text-muted-foreground">{w.domains.hint}</p>
            <p className="mb-3 text-sm">
              <span className="text-muted-foreground">{w.domains.platformHint}: </span>
              <code className="rounded bg-muted px-2 py-1">{`${origin}${basePath}`}</code>
            </p>
            <ul className="space-y-2">
              {domains.map((domain) => (
                <li key={domain.id} className="rounded-xl border p-3">
                  <form action={updateWebsiteDomainAction} className="flex flex-wrap items-center gap-3 text-sm">
                    <input type="hidden" name="id" value={domain.id} />
                    <span className="font-medium">{domain.hostname}</span>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="verified" defaultChecked={domain.verified === true} className="h-4 w-4" />
                      <span>{w.domains.verified}</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" name="is_primary" defaultChecked={domain.is_primary === true} className="h-4 w-4" />
                      <span>{w.domains.primary}</span>
                    </label>
                    <Button variant="secondary" className="h-9">
                      {w.save}
                    </Button>
                  </form>
                  <form action={deleteWebsiteDomainAction} className="mt-2">
                    <input type="hidden" name="id" value={domain.id} />
                    <button className="text-xs text-rose-600 hover:underline">{w.remove}</button>
                  </form>
                </li>
              ))}
              {!domains.length ? <li className="text-sm text-muted-foreground">{w.domains.empty}</li> : null}
            </ul>
            <form action={addWebsiteDomainAction} className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-[16rem] flex-1">
                <Label>{w.domains.hostname}</Label>
                <Input name="hostname" placeholder="www.hotel.com" required />
              </div>
              <Button className="sm:w-fit">{w.add}</Button>
            </form>
          </Panel>
        </CardContent>
      </Card>
    </div>
  );
}

function ExtraForm({ extra, w }: { extra: Row | null; w: WebsiteSettingsStrings }) {
  return (
    <form action={saveWebsiteExtraAction} className="space-y-3">
      {extra ? <input type="hidden" name="id" value={extra.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <Label>{w.extras.code}</Label>
          <Input name="code" defaultValue={str(extra?.code)} required />
        </div>
        <div>
          <Label>{w.extras.pricingMode}</Label>
          <select
            name="pricing_mode"
            defaultValue={str(extra?.pricing_mode) || "per_stay"}
            className="h-10 w-full rounded-xl border bg-white px-3 text-sm"
          >
            {EXTRA_PRICING_MODES.map((mode) => (
              <option key={mode} value={mode}>
                {(w.extras.modes as Record<string, string>)[mode] ?? mode}
              </option>
            ))}
          </select>
        </div>
        <div>
          <Label>{w.extras.price}</Label>
          <Input name="price" defaultValue={extra ? ((extra.price_cents ?? 0) / 100).toFixed(2) : ""} inputMode="decimal" />
        </div>
        <div>
          <Label>{w.extras.maxQuantity}</Label>
          <Input name="max_quantity" defaultValue={str(extra?.max_quantity ?? 1)} inputMode="numeric" />
        </div>
        <div>
          <Label>{w.extras.sort}</Label>
          <Input name="sort_order" defaultValue={str(extra?.sort_order ?? 0)} inputMode="numeric" />
        </div>
        <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm">
          <input type="checkbox" name="active" defaultChecked={extra ? extra.active !== false : true} className="h-4 w-4" />
          <span>{w.extras.active}</span>
        </label>
      </div>
      {(
        [
          ["name", w.extras.name],
          ["description", w.extras.description],
        ] as const
      ).map(([key, text]) => (
        <div key={key}>
          <Label>{text}</Label>
          <div className="grid gap-2 lg:grid-cols-3">
            {WEBSITE_LOCALES.map((locale) => (
              <label key={locale} className="block">
                <span className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                  {LOCALE_LABELS[locale]}
                </span>
                <Input name={`${key}.${locale}`} defaultValue={localized(extra?.[key], locale)} />
              </label>
            ))}
          </div>
        </div>
      ))}
      <Button className="sm:w-fit">{w.save}</Button>
    </form>
  );
}

function DeleteExtra({ id, w }: { id: string; w: WebsiteSettingsStrings }) {
  const formId = `del-extra-${id}`;
  return (
    <>
      <form id={formId} action={deleteWebsiteExtraAction}>
        <input type="hidden" name="id" value={id} />
      </form>
      <ConfirmSubmit formId={formId} variant="secondary" message="Bu ekstra silinsin mi?">
        {w.remove}
      </ConfirmSubmit>
    </>
  );
}
