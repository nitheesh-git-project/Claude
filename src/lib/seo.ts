/**
 * What search engines and link previews are told about the site.
 *
 * Dependency-free so the answers can be tested without a build: which
 * deployment may be indexed, the origin absolute URLs are built from, the
 * public pages the sitemap lists, and the paths robots.txt keeps crawlers
 * out of.
 *
 * ## One signal for "this is the live site"
 *
 * `VERCEL_ENV === "production"` is the only deployment that may be indexed,
 * the same signal `razorpayApiBase.ts` and `statsDoor.ts` read. Staging is a
 * Vercel Preview deployment, and a local or CI build has no `VERCEL_ENV` at
 * all, so everything that is not the live site defaults to *hidden*: a
 * missing variable must never be the thing that puts test data in Google.
 * Vercel exposes `VERCEL_ENV` at build time as well as at runtime, so
 * `robots.txt` -- generated once, at build -- is built with the right answer.
 */

/** The live site's origin. */
export const PRODUCTION_ORIGIN = "https://moverestorephysio.com";

/** Staging's origin, the Vercel Preview target. */
export const STAGING_ORIGIN = "https://staging.moverestorephysio.com";

type Env = Record<string, string | undefined>;

/** True only on the deployment real patients use. */
export function isIndexableDeployment(env: Env): boolean {
  return env.VERCEL_ENV === "production";
}

/**
 * The origin absolute URLs in link previews and the sitemap are built from.
 * Production and staging have fixed domains; anything else (a local or CI
 * build) is localhost, which is never indexed.
 */
export function siteOrigin(env: Env): string {
  if (env.VERCEL_ENV === "production") return PRODUCTION_ORIGIN;
  if (env.VERCEL_ENV === "preview") return STAGING_ORIGIN;
  return "http://localhost:3000";
}

/**
 * The origin a hospital's printed QR code opens.
 *
 * A poster on a wall cannot be corrected, so the live site always prints its
 * own domain, whatever address the page was opened at (a Vercel link shows the
 * same app). Anywhere else it is the address in use, so the code can be tried
 * there; null when that is not known.
 */
export function printedLinkOrigin(host: string | null, proto: string | null, env: Env): string | null {
  if (env.VERCEL_ENV === "production") return PRODUCTION_ORIGIN;
  if (!host) return null;
  const local = host.startsWith("localhost") || host.startsWith("127.");
  return `${proto ?? (local ? "http" : "https")}://${host}`;
}

/**
 * Public pages listed in the sitemap: the marketing pages, the two booking
 * doors and the legal pages. A page that answers 404 under some setting
 * (`/home-visit` and `/book-home-visit` while home visits are off) is
 * dropped by the caller, not here -- see `sitemapPaths`.
 */
export const SITEMAP_PATHS: readonly string[] = [
  "/",
  "/conditions",
  "/how-it-works",
  "/home-visit",
  "/team",
  "/mission",
  "/faq",
  "/hospitals",
  "/contact",
  "/book",
  "/book-home-visit",
  "/get-started",
  "/privacy",
  "/terms",
  "/refunds",
  "/cookies",
  "/medical-disclaimer",
  "/grievances",
];

/** Pages that exist only while home visits are offered. */
const HOME_VISIT_PATHS = new Set(["/home-visit", "/book-home-visit"]);

/**
 * The sitemap's pages for the site as it stands: the home-visit pages only
 * while they are bookable, and `/team` only while someone is published on
 * it -- the nav drops "Our team" on an empty roster for the same reason.
 */
export function sitemapPaths(opts: { homeVisitOffered: boolean; hasTeam: boolean }): string[] {
  return SITEMAP_PATHS.filter((p) => {
    if (HOME_VISIT_PATHS.has(p)) return opts.homeVisitOffered;
    if (p === "/team") return opts.hasTeam;
    return true;
  });
}

/**
 * Kept out of search on the live site. Dashboards and the API sit behind a
 * sign-in anyway; this keeps their login redirects, one-time links
 * (`/j/`, `/r/`, `/reset-password`) and internal screens out of the index.
 * Pages that must stay unindexed even when linked from elsewhere also set
 * `robots: { index: false }` in their own metadata -- a robots.txt
 * `Disallow` stops crawling, not indexing a URL found on another site.
 *
 * **The back office is deliberately not listed.** robots.txt is public, and
 * naming `/admin` or the `/stats` door in it would tell every visitor where
 * the back office lives (CLAUDE.md, "Don't name the back office to anyone
 * outside it"). Nothing public links to either, and both set `noindex`
 * themselves, so there is nothing for a crawler to find.
 */
export const ROBOTS_DISALLOW: readonly string[] = [
  "/api/",
  "/dashboard",
  "/patient/dashboard",
  "/therapist/dashboard",
  "/hospital/dashboard",
  "/patient/register",
  "/reset-password",
  "/pending-approval",
  "/account-suspended",
  "/j/",
  "/r/",
  "/screen",
];

export type RobotsRules = {
  rules: { userAgent: string; allow?: string; disallow: string | string[] };
  sitemap?: string;
};

/**
 * robots.txt for this deployment. Off the live site every crawler is
 * refused everything and no sitemap is advertised.
 */
export function robotsRules(env: Env): RobotsRules {
  if (!isIndexableDeployment(env)) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }
  return {
    rules: { userAgent: "*", allow: "/", disallow: [...ROBOTS_DISALLOW] },
    sitemap: `${PRODUCTION_ORIGIN}/sitemap.xml`,
  };
}

/**
 * The browser-tab title template. Pages set only their own name
 * ("Conditions Treated") and the root layout appends the clinic's name.
 */
export function titleTemplate(siteName: string): string {
  return `%s | ${siteName}`;
}

/**
 * The name under an icon on a phone's home screen, which fits about twelve
 * characters before the phone cuts it. A short clinic name is used whole;
 * a long one keeps its first word ("MoveRestore Physiotherapy" ->
 * "MoveRestore"), which is the part people say.
 */
export function manifestShortName(siteName: string): string {
  const name = siteName.trim();
  if (name.length <= 12) return name;
  const firstWord = name.split(/\s+/)[0];
  return firstWord.length > 0 ? firstWord.slice(0, 12) : name.slice(0, 12);
}
