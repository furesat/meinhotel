import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { getTranslations } from "@/lib/i18n";

export default async function NotFound() {
  const t = await getTranslations();
  return (
    <main className="flex min-h-screen items-center justify-center px-4 py-10">
      <Card className="max-w-lg shadow-soft">
        <CardHeader>
          <CardTitle>{t.errors.notFound}</CardTitle>
          <CardDescription>{t.errors.notFoundBody}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild>
            <Link href="/dashboard">{t.common.backToDashboard}</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
