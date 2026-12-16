// The Google Search Console figures the stats page shows, as pure functions:
// the requests it sends (Search Analytics `query`) and how the answers are
// read back.
//
// Read-only and aggregate: totals, and the top search terms, pages,
// countries and devices that brought people to the site. Google itself
// leaves out rare queries, so nothing here can name a searcher. The server
// half (credentials, the calls) is searchConsoleServer.ts; the widgets are in
// statsBentoSearch.ts.
//
// Dependency-free, so it is unit-tested without Google.

import { istDate, type GaAuth } from "./googleAnalyticsReport";
import type { BentoRange } from "./statsBento";

/** Search Console keeps 16 months; "All" asks for a little under that. */
const ALL_DAYS = 480;
const DAY_MS = 86_400_000;

/** The ranges Search Console can answer. "Today" is never one of them: its
 *  reports run two to three days behind, so today is always empty. */
export const GSC_RANGES: { range: Exclude<BentoRange, "today">; days: number }[] = [
  { range: "7d", days: 7 },
  { range: "30d", days: 30 },
  { range: "90d", days: 90 },
  { range: "all", days: ALL_DAYS },
];

export const GSC_ROW_LIMIT = 25;

export const GSC_DIMENSIONS = ["query", "page", "country", "device"] as const;
export type GscDimension = (typeof GSC_DIMENSIONS)[number];

/** One `searchAnalytics.query` body per report. `totals` has no dimension:
 *  its single row is the true total, which the per-query rows are not (Google
 *  leaves out anonymised queries from those). */
export function gscRequest(nowMs: number, days: number, dimension: GscDimension | "totals") {
  return {
    startDate: istDate(nowMs - (days - 1) * DAY_MS),
    endDate: istDate(nowMs),
    searchType: "web",
    ...(dimension === "totals" ? {} : { dimensions: [dimension], rowLimit: GSC_ROW_LIMIT }),
  };
}

/** Every report the page needs, as [range, dimension, body]. */
export function gscRequests(nowMs: number) {
  return GSC_RANGES.flatMap(({ range, days }) =>
    (["totals", ...GSC_DIMENSIONS] as const).map((dimension) => ({ range, dimension, body: gscRequest(nowMs, days, dimension) }))
  );
}

export type GscRow = { key: string; clicks: number; impressions: number; /** 0-100 */ ctr: number; position: number };
export type GscTotals = { clicks: number; impressions: number; /** 0-100 */ ctr: number; position: number };
export type GscWindow = {
  /** Null when Google recorded no impressions in the window. */
  totals: GscTotals | null;
  queries: GscRow[];
  pages: GscRow[];
  countries: GscRow[];
  devices: GscRow[];
};
export type GscData = {
  byRange: Partial<Record<BentoRange, GscWindow>>;
  /** When Google answered (the reports are kept for a while). */
  asOfMs?: number;
};

/** What the page knows about Google Search Console. */
export type GscInput = { state: "not-set-up" } | { state: "unreadable" } | { state: "ok"; data: GscData };

type ApiRow = { keys?: string[]; clicks?: number; impressions?: number; ctr?: number; position?: number };

function n(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : 0;
}

function rowOf(r: ApiRow, key: string): GscRow {
  // Google's ctr is a 0-1 fraction; the app keeps percentages as 0-100.
  return { key, clicks: n(r.clicks), impressions: n(r.impressions), ctr: n(r.ctr) * 100, position: n(r.position) };
}

/** A report's `rows`, or [] for a day range with no data (Google omits the key). */
function rowsOf(answer: unknown): ApiRow[] {
  if (!answer || typeof answer !== "object") throw new Error("unexpected Search Console answer");
  const rows = (answer as { rows?: unknown }).rows;
  if (rows === undefined) return [];
  if (!Array.isArray(rows)) throw new Error("unexpected Search Console answer");
  return rows as ApiRow[];
}

/** The path of a page URL ("https://moverestorephysio.com/faq" -> "/faq"). */
export function gscPagePath(url: string): string {
  try {
    const u = new URL(url);
    return `${u.pathname}${u.search}` || "/";
  } catch {
    return url;
  }
}

/** Search Console's device names, in words. */
export function gscDeviceLabel(value: string): string {
  const v = value.toLowerCase();
  if (v === "mobile") return "Phone";
  if (v === "desktop") return "Computer";
  if (v === "tablet") return "Tablet";
  return value;
}

/** Three-letter codes Search Console uses for countries, for the ones a clinic
 *  like this is likely to see; anything else shows its own code. */
const ALPHA3: Record<string, string> = {
  ind: "IN", usa: "US", gbr: "GB", are: "AE", sgp: "SG", can: "CA", aus: "AU", deu: "DE", fra: "FR", sau: "SA",
  qat: "QA", kwt: "KW", omn: "OM", bhr: "BH", mys: "MY", lka: "LK", npl: "NP", bgd: "BD", pak: "PK", nzl: "NZ",
  irl: "IE", nld: "NL", ita: "IT", esp: "ES", zaf: "ZA", idn: "ID", phl: "PH", hkg: "HK", jpn: "JP", chn: "CN",
};

/** The two-letter code for one of Search Console's three-letter ones, or null. */
export function gscCountryCode(value: string): string | null {
  return ALPHA3[value.toLowerCase()] ?? null;
}

/** Pages that are never listed even if Google reports them: the back office
 *  is not named on a page a door holder reads (CLAUDE.md). */
function isHiddenPath(path: string): boolean {
  return /^\/(admin|stats)(\/|\?|$)/i.test(path);
}

/** Reads the answers, in gscRequests' order, into one window per range.
 *  Throws on anything that is not the expected shape: a half-read answer is
 *  shown as unreadable, never summed. */
export function parseGsc(answers: unknown[], nowMs: number): GscData {
  const plan = gscRequests(nowMs);
  if (!Array.isArray(answers) || answers.length !== plan.length) throw new Error("unexpected Search Console answers");
  const byRange: Partial<Record<BentoRange, GscWindow>> = {};
  plan.forEach(({ range, dimension }, i) => {
    const w = (byRange[range] ??= { totals: null, queries: [], pages: [], countries: [], devices: [] });
    const rows = rowsOf(answers[i]);
    if (dimension === "totals") {
      const t = rows[0];
      w.totals = t && n(t.impressions) > 0 ? { clicks: n(t.clicks), impressions: n(t.impressions), ctr: n(t.ctr) * 100, position: n(t.position) } : null;
      return;
    }
    const list = rows
      .map((r) => ({ r, key: String(r.keys?.[0] ?? "").trim() }))
      .filter(({ key }) => key.length > 0)
      .map(({ r, key }) => rowOf(r, dimension === "page" ? gscPagePath(key) : key))
      .filter((row) => !(dimension === "page" && isHiddenPath(row.key)))
      .sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions || a.key.localeCompare(b.key))
      .slice(0, GSC_ROW_LIMIT);
    if (dimension === "query") w.queries = list;
    else if (dimension === "page") w.pages = list;
    else if (dimension === "country") w.countries = list;
    else w.devices = list;
  });
  return { byRange };
}

/**
 * How the stats page signs in to Search Console, read from the server's
 * environment. `GSC_SITE_URL` is the property exactly as Search Console shows
 * it: `sc-domain:example.com` for a domain property or `https://example.com/`
 * for a URL-prefix one. It signs in with its own `GSC_*` credentials or, when
 * those are unset, the same Google service account the Analytics widgets use
 * (`GA4_SERVICE_ACCOUNT_*`), so one account added to both products is enough.
 * The OAuth form likewise reuses the Analytics OAuth client
 * (`GA4_OAUTH_CLIENT_ID` / `_SECRET`) when no `GSC_*` client is set; the
 * refresh token is always its own, since a token carries only the scopes it
 * was issued for. Pure, so it can be tested.
 */
export function gscConfig(env: Record<string, string | undefined> = {}): { siteUrl: string; auth: GaAuth } | null {
  const siteUrl = (env.GSC_SITE_URL ?? "").trim();
  if (!/^(sc-domain:[a-z0-9.-]+|https?:\/\/\S+)$/i.test(siteUrl)) return null;
  const pick = (a: string, b: string) => (env[a] ?? env[b] ?? "").trim();
  const email = pick("GSC_SERVICE_ACCOUNT_EMAIL", "GA4_SERVICE_ACCOUNT_EMAIL");
  const key = (env.GSC_SERVICE_ACCOUNT_PRIVATE_KEY ?? env.GA4_SERVICE_ACCOUNT_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (email && key.includes("PRIVATE KEY")) return { siteUrl, auth: { kind: "service-account", email, key } };
  const clientId = pick("GSC_OAUTH_CLIENT_ID", "GA4_OAUTH_CLIENT_ID");
  const clientSecret = pick("GSC_OAUTH_CLIENT_SECRET", "GA4_OAUTH_CLIENT_SECRET");
  // Never GA4_OAUTH_REFRESH_TOKEN: it is issued for analytics.readonly only.
  const refreshToken = (env.GSC_OAUTH_REFRESH_TOKEN ?? "").trim();
  if (clientId && clientSecret && refreshToken) return { siteUrl, auth: { kind: "oauth", clientId, clientSecret, refreshToken } };
  return null;
}
