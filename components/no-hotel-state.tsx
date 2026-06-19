import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function NoHotelState() {
  return (
    <Card className="max-w-2xl shadow-soft">
      <CardHeader>
        <CardTitle>Noch kein Hotel angelegt</CardTitle>
        <CardDescription>
          Lege zuerst deinen Mandanten an. Danach können die nächsten PMS-Module sauber darauf aufbauen.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href="/settings">Hotel jetzt anlegen</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
