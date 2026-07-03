/* eslint-disable @typescript-eslint/no-explicit-any */
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { Setup03Strings } from "@/lib/hotel-definition-i18n";
import { SETUP03_CATALOG, type FieldDef } from "@/lib/validations/hotel-definition-fields";
import { saveHotelDefinitionGroupAction } from "@/server/actions/hotel-definition";

type Row = Record<string, any>;
type Option = [string, string];
type RefData = {
  departments: Row[];
  revenueCodes: Row[];
  roomTypes: Row[];
  agencies: Row[];
  boardTypes: Row[];
  rateTypes: Row[];
  paymentMethods: Row[];
  currencies: Row[];
  markets: Row[];
  segments: Row[];
  sources: Row[];
};

function group(hotel: Row, name: string): Record<string, any> {
  const settings = hotel?.settings;
  const hd = settings && typeof settings === "object" && !Array.isArray(settings) ? (settings as any).hotelDefinition : null;
  const g = hd && typeof hd === "object" ? hd[name] : null;
  return g && typeof g === "object" && !Array.isArray(g) ? g : {};
}
function str(v: any): string {
  return v === null || v === undefined ? "" : String(v);
}
function codeName(r: Row): string {
  return [r.code, r.name].filter(Boolean).join(" · ") || String(r.id ?? r.code ?? "");
}
function refOptions(rows: Row[], none: string): Option[] {
  return [["", none], ...(rows ?? []).map((r) => [String(r.id), codeName(r)] as Option)];
}
function currencyOptions(currencies: Row[], hotelCurrency: string, none: string): Option[] {
  const codes = new Set<string>();
  if (hotelCurrency) codes.add(hotelCurrency);
  for (const c of currencies ?? []) if (c.code) codes.add(String(c.code));
  return [["", none], ...[...codes].sort().map((c) => [c, c] as Option)];
}

function Field({ field, value, hd, refs, hotelCurrency }: { field: FieldDef; value: any; hd: Setup03Strings; refs: RefData; hotelCurrency: string }) {
  const label = hd.labels[field.key as keyof typeof hd.labels] ?? field.key;
  const name = field.key;

  if (field.type === "toggle") {
    return (
      <label className="flex min-h-11 items-center gap-3 rounded-xl border p-3 text-sm">
        <input type="checkbox" name={name} defaultChecked={value === true} className="h-4 w-4" />
        <span>{label}</span>
      </label>
    );
  }

  const inner = (() => {
    switch (field.type) {
      case "textarea":
        return <textarea id={name} name={name} defaultValue={str(value)} rows={3} className="flex w-full rounded-xl border bg-white px-3 py-2 text-sm outline-none transition focus:border-slate-400 focus:ring-4 focus:ring-slate-200" />;
      case "number":
        return <Input id={name} name={name} type="number" defaultValue={str(value)} />;
      case "email":
        return <Input id={name} name={name} type="email" defaultValue={str(value)} />;
      case "time":
        return <Input id={name} name={name} type="time" defaultValue={str(value)} />;
      case "date":
        return <Input id={name} name={name} type="date" defaultValue={str(value)} />;
      case "currency":
        return <SelectBox name={name} value={str(value)} options={currencyOptions(refs.currencies, hotelCurrency, hd.none)} />;
      case "department":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.departments, hd.none)} />;
      case "revenue":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.revenueCodes, hd.none)} />;
      case "roomType":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.roomTypes, hd.none)} />;
      case "agency":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.agencies, hd.none)} />;
      case "boardType":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.boardTypes, hd.none)} />;
      case "rateType":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.rateTypes, hd.none)} />;
      case "paymentMethod":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.paymentMethods, hd.none)} />;
      case "market":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.markets, hd.none)} />;
      case "segment":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.segments, hd.none)} />;
      case "source":
        return <SelectBox name={name} value={str(value)} options={refOptions(refs.sources, hd.none)} />;
      case "select": {
        const opts: Option[] = [["", hd.none], ...(field.options ?? []).map((v) => [v, hd.opts[v as keyof typeof hd.opts] ?? v] as Option)];
        return <SelectBox name={name} value={str(value)} options={opts} />;
      }
      case "text":
      default:
        return <Input id={name} name={name} defaultValue={str(value)} />;
    }
  })();

  return (
    <div className={field.type === "textarea" ? "sm:col-span-2 lg:col-span-3" : undefined}>
      <Label htmlFor={name}>{label}</Label>
      {inner}
    </div>
  );
}

function SelectBox({ name, value, options }: { name: string; value: string; options: Option[] }) {
  return (
    <select id={name} name={name} defaultValue={value} className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
      {options.map(([v, l]) => (
        <option key={v} value={v}>{l}</option>
      ))}
    </select>
  );
}

export function HotelDefaults2Section({ hd, hotel, refs, openGroup }: { hd: Setup03Strings; hotel: Row; refs: RefData; openGroup?: string }) {
  const hotelCurrency = str(hotel?.currency);
  return (
    <Card>
      <CardHeader>
        <CardTitle>{hd.title}</CardTitle>
        <CardDescription>{hd.subtitle}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {SETUP03_CATALOG.map((g, index) => {
          const values = group(hotel, g.key);
          const open = openGroup ? openGroup === g.key : index === 0;
          return (
            <details key={g.key} open={open} className="group rounded-2xl border bg-card">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <span>{hd.groups[g.key as keyof typeof hd.groups] ?? g.key}</span>
                <span className="text-muted-foreground transition group-open:rotate-180">▾</span>
              </summary>
              <div className="border-t px-4 py-4">
                <form action={saveHotelDefinitionGroupAction} className="space-y-4">
                  <input type="hidden" name="__group" value={g.key} />
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {g.fields.map((field) => (
                      <Field key={field.key} field={field} value={values[field.key]} hd={hd} refs={refs} hotelCurrency={hotelCurrency} />
                    ))}
                  </div>
                  <Button className="sm:w-fit">{hd.save}</Button>
                </form>
              </div>
            </details>
          );
        })}
      </CardContent>
    </Card>
  );
}
