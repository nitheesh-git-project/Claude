import type { MetadataRoute } from "next";
import { getLayoutSettings } from "@/lib/siteSettingsCache";
import { readPublicTeam } from "@/lib/publicTeam";
import { isIndexableDeployment, siteOrigin, sitemapPaths } from "@/lib/seo";

// Re-read hourly: the home-visit switch and the published roster decide
// which pages are listed, and both are admin-controlled.
export const revalidate = 3600;

/**
 * The public pages, for search engines. Empty off the live site -- staging
 * and local builds refuse every crawler in robots.txt and advertise no
 * sitemap, so listing pages here would only invite indexing of test data.
 */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  if (!isIndexableDeployment(process.env)) return [];
  const origin = siteOrigin(process.env);
  const [{ homeVisit }, { hasTeam }] = await Promise.all([getLayoutSettings(), readPublicTeam()]);
  // An unreadable switch is "could not check", so the pages stay listed;
  // only a switch read as off drops them (the pages answer 404 then).
  const homeVisitOffered = homeVisit === null || homeVisit.home_visit_enabled === true;
  return sitemapPaths({ homeVisitOffered, hasTeam }).map((path) => ({
    url: path === "/" ? origin : `${origin}${path}`,
    changeFrequency: path === "/" ? "weekly" : "monthly",
    priority: path === "/" ? 1 : 0.7,
  }));
}
