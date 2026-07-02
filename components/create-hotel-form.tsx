import { createHotelAction } from "@/server/actions/hotel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getAppLanguage, getTranslations } from "@/lib/i18n";
import { getCountryOptions } from "@/lib/countries";

export async function CreateHotelForm() {
  const t = await getTranslations();
  const c = t.createHotel;
  const language = await getAppLanguage();
  const countryOptions = getCountryOptions(language);
  return (
    <Card className="max-w-3xl shadow-soft">
      <CardHeader>
        <CardTitle>{c.title}</CardTitle>
        <CardDescription>{c.subtitle}</CardDescription>
      </CardHeader>
      <CardContent>
        <form action={createHotelAction} className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="name">{c.name} *</Label>
            <Input id="name" name="name" placeholder="Dorana Art Hotel" required />
          </div>

          <div className="space-y-2">
            <Label htmlFor="country">{c.country}</Label>
            <select id="country" name="country" defaultValue="AT" className="h-10 w-full rounded-xl border bg-white px-3 text-sm">
              {countryOptions.map(([code, label]) => (
                <option key={code} value={code}>{label}</option>
              ))}
            </select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="timezone">{c.timezone} *</Label>
            <Input id="timezone" name="timezone" defaultValue="Europe/Vienna" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="currency">{c.currency} *</Label>
            <Input id="currency" name="currency" defaultValue="EUR" maxLength={3} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="legal_name">{c.legalName}</Label>
            <Input id="legal_name" name="legal_name" placeholder="Muster Hotel GmbH" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="legal_address">{c.legalAddress}</Label>
            <Input id="legal_address" name="legal_address" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tax_id">{c.taxId}</Label>
            <Input id="tax_id" name="tax_id" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="iban">{c.iban}</Label>
            <Input id="iban" name="iban" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bic">{c.bic}</Label>
            <Input id="bic" name="bic" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="invoice_footer">{c.invoiceFooter}</Label>
            <Input id="invoice_footer" name="invoice_footer" />
          </div>

          <div className="sm:col-span-2">
            <Button type="submit">{c.submit}</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
