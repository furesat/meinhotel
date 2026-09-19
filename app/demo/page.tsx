import type { Metadata } from "next";
import { getAppLanguage } from "@/lib/i18n";
import { DemoTour } from "@/components/demo/demo-tour";

export const metadata: Metadata = {
  title: "MeinHotel | Interactive demo",
  description: "Explore a fictional hotel PMS demo without registration. No real guest data is displayed.",
  robots: { index: false, follow: false },
};

export default async function DemoPage() {
  const language = await getAppLanguage();
  return <DemoTour initialLanguage={language} />;
}
