import { createHotelAction } from "@/server/actions/hotel";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function CreateHotelForm() {
  return (
    <Card className="max-w-3xl shadow-soft">
      <CardHeader>
        <CardTitle>Create your hotel</CardTitle>
        <CardDescription>
          Erstes Hotel anlegen. Danach wird automatisch deine Owner-Mitgliedschaft erstellt.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form action={createHotelAction} className="grid gap-5 sm:grid-cols-2">
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="name">Hotelname *</Label>
            <Input id="name" name="name" placeholder="Dorana Art Hotel" required />
          </div>

          <div className="space-y-2">
            <Label htmlFor="country">Land</Label>
            <Input id="country" name="country" defaultValue="AT" maxLength={2} placeholder="AT" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="timezone">Zeitzone *</Label>
            <Input id="timezone" name="timezone" defaultValue="Europe/Vienna" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="currency">Währung *</Label>
            <Input id="currency" name="currency" defaultValue="EUR" maxLength={3} required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="legal_name">Firmenname</Label>
            <Input id="legal_name" name="legal_name" placeholder="Muster Hotel GmbH" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="legal_address">Rechnungsadresse</Label>
            <Input id="legal_address" name="legal_address" placeholder="Straße, PLZ Ort, Land" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="tax_id">UID / Steuernummer</Label>
            <Input id="tax_id" name="tax_id" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="iban">IBAN</Label>
            <Input id="iban" name="iban" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="bic">BIC</Label>
            <Input id="bic" name="bic" />
          </div>
          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="invoice_footer">Rechnungsfußtext</Label>
            <Input id="invoice_footer" name="invoice_footer" placeholder="Vielen Dank für Ihren Aufenthalt." />
          </div>

          <div className="sm:col-span-2">
            <Button type="submit">Hotel erstellen</Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
