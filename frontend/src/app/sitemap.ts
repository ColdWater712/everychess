import type { MetadataRoute } from "next";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://everychess.site";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    "",
    "/analysis",
    "/study",
    "/openings",
    "/openings/guide",
    "/puzzles",
    "/games",
    "/play",
    "/blindfold",
  ];
  return routes.map((route) => ({
    url: `${siteUrl}${route}`,
    changeFrequency: route === "" ? "daily" : "weekly",
    priority: route === "" ? 1 : 0.8,
  }));
}
