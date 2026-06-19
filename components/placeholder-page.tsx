import { NoHotelState } from "@/components/no-hotel-state";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getCurrentHotel } from "@/lib/auth";

export async function PlaceholderPage({ title, phase }: { title: string; phase: string }) {
  const hotel = await getCurrentHotel();

  if (!hotel) {
    return <NoHotelState />;
  }

  return (
    <Card className="shadow-soft">
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{phase}</CardDescription>
      </CardHeader>
      <CardContent>
        <p className="text-sm text-muted-foreground">Coming in a later phase.</p>
      </CardContent>
    </Card>
  );
}
