import { NoHotelState } from "@/components/no-hotel-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentHotel } from "@/lib/auth";

export default async function DashboardPage() {
  const hotel = await getCurrentHotel();

  if (!hotel) {
    return <NoHotelState />;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Dashboard</h1>
        <p className="text-sm text-muted-foreground">Operative Kennzahlen kommen in Phase 6.</p>
      </div>
      <Card>
        <CardHeader>
          <CardTitle>{hotel.name}</CardTitle>
          <CardDescription>Foundation steht. Nächster Schritt: Rooms + Guests.</CardDescription>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-muted-foreground">Coming in a later phase.</p>
        </CardContent>
      </Card>
    </div>
  );
}
