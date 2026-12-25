import type { MetadataRoute } from "next";

const baseUrl = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://app.fures.tech").replace(/\/$/, "");

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = ["/login", "/register", "/impressum", "/datenschutz"];

  return routes.map((route) => ({
    url: `${baseUrl}${route}`,
    lastModified: new Date(),
    changeFrequency: "weekly",
    priority: 0.5,
  }));
}
