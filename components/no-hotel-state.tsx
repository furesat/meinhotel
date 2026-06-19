import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getTranslations } from "@/lib/i18n";

export async function NoHotelState() {
  const t = await getTranslations();
  return (
    <Card className="max-w-2xl shadow-soft">
      <CardHeader>
        <CardTitle>{t.noHotel.title}</CardTitle>
        <CardDescription>{t.noHotel.body}</CardDescription>
      </CardHeader>
      <CardContent>
        <Button asChild>
          <Link href="/settings">{t.noHotel.cta}</Link>
        </Button>
      </CardContent>
    </Card>
  );
}
