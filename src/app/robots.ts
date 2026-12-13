import type { MetadataRoute } from "next";
import { robotsRules } from "@/lib/seo";

/**
 * robots.txt. The live site lets crawlers in, keeps them out of the
 * dashboards, the API and one-time links, and points at the sitemap.
 * Staging, previews and local builds refuse everything -- see seo.ts.
 */
export default function robots(): MetadataRoute.Robots {
  return robotsRules(process.env);
}
