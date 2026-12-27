import "server-only";
import { after } from "next/server";
import { googleRequest, type GoogleCredentials } from "@/lib/googleApi";
import { istDate, type GaAuth } from "@/lib/googleAnalyticsReport";
import { gscConfig, gscRequests, parseGsc, type GscData, type GscInput } from "@/lib/searchConsoleReport";
import {
  gscInspectionRequest,
  parseInspection,
  uncheckedPage,
  type GscIndexData,
  type GscIndexInput,
  type GscIndexPage,
} from "@/lib/searchConsoleIndex";
import { sitemapPaths } from "@/lib/seo";
import { getLayoutSettings } from "@/lib/siteSettingsCache";
import { readPublicTeam } from "@/lib/publicTeam";

// Reads the stats page's Google Search Console figures through the Search
// Console API, read-only, signed in one of two ways (see gscConfig in
// searchConsoleReport.ts):
//
//   GSC_SITE_URL                       the property as Search Console shows it:
//                                      "sc-domain:moverestorephysio.com" or
//                                      "https://moverestorephysio.com/"
//
//   a service account added as a user on the property
//   (Search Console -> Settings -> Users and permissions):
//   GSC_SERVICE_ACCOUNT_EMAIL          its email
//   GSC_SERVICE_ACCOUNT_PRIVATE_KEY    its private key (PEM; "\n" may be escaped)
//   -- both fall back to GA4_SERVICE_ACCOUNT_EMAIL / _PRIVATE_KEY, so one
//   account can serve both widgets' sources --
//
//   or a person who can already see the property:
//   GSC_OAUTH_REFRESH_TOKEN            for the webmasters.readonly scope
//   GSC_OAUTH_CLIENT_ID, GSC_OAUTH_CLIENT_SECRET
//   -- both fall back to GA4_OAUTH_CLIENT_ID / _SECRET, so the Analytics
//   OAuth client serves both; the token is always Search Console's own --
//
// All are server-only and never take a NEXT_PUBLIC_ prefix. With the property
// or a complete sign-in unset the page says Search Console is not connected;
// a failed or slow call says the figure could not be read. Neither is a zero.

const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const API = "https://www.googleapis.com/webmasters/v3/sites";
const TIMEOUT_MS = 8_000;

function gscClient(auth: GaAuth): GoogleCredentials {
  return auth.kind === "service-account"
    ? { kind: "service-account", email: auth.email, key: auth.key, scopes: [SCOPE] }
    : { kind: "oauth", clientId: auth.clientId, clientSecret: auth.clientSecret, refreshToken: auth.refreshToken };
}

// Search Console's own reports only move a few times a day, and the page
// re-reads every minute while a tab is open, so answers are kept per server
// instance for a while. A failure is kept for a minute too, so a broken setup
// is not retried on every render.
const REPORT_TTL_MS = 30 * 60_000;
const FAILURE_TTL_MS = 60_000;
type Kept<T> = { key: string; at: number; value: T };
let keptData: Kept<GscData> | null = null;
let keptFailure: Kept<null> | null = null;

function fresh<T>(kept: Kept<T> | null, key: string, ttl: number, nowMs: number): kept is Kept<T> {
  return !!kept && kept.key === key && nowMs - kept.at < ttl && nowMs >= kept.at;
}

export async function loadGscInput(nowMs: number): Promise<GscInput> {
  const config = gscConfig(process.env);
  if (!config) return { state: "not-set-up" };
  const now = Date.now();
  // The reports end "today" in IST, so a new day is a new key.
  const key = `${config.siteUrl}:${istDate(nowMs)}`;
  if (fresh(keptFailure, key, FAILURE_TTL_MS, now)) return { state: "unreadable" };
  if (fresh(keptData, key, REPORT_TTL_MS, now)) return { state: "ok", data: { ...keptData.value, asOfMs: keptData.at } };

  const creds = gscClient(config.auth);
  const url = `${API}/${encodeURIComponent(config.siteUrl)}/searchAnalytics/query`;
  try {
    const answers = await Promise.all(
      gscRequests(nowMs).map(({ body }) => googleRequest(creds, { url, method: "POST", data: body, timeout: TIMEOUT_MS }))
    );
    const data = parseGsc(answers, nowMs);
    keptData = { key, at: now, value: data };
    return { state: "ok", data: { ...data, asOfMs: now } };
  } catch (error) {
    keptFailure = { key, at: now, value: null };
    console.error("Google Search Console read failed:", error instanceof Error ? error.message : error);
    return { state: "unreadable" };
  }
}

// ---------------------------------------------------------------- indexing

// Which sitemap pages Google has indexed, through the URL Inspection API: one
// call per page, at most 2,000 a day per property, so the answers are kept
// for a day. The first read of a day runs after the page is sent (`after`),
// so the stats page never waits on it: until it lands the widget says it is
// checking, and after that a day-old answer is shown while the next one runs.

const INSPECT_API = "https://searchconsole.googleapis.com/v1/urlInspection/index:inspect";
const INDEX_TTL_MS = 24 * 60 * 60_000;
const INDEX_FAILURE_TTL_MS = 10 * 60_000;
const INSPECT_CONCURRENCY = 4;

let keptIndex: { site: string; at: number; data: GscIndexData } | null = null;
let indexFailure: { site: string; at: number } | null = null;
let indexRunning: Promise<void> | null = null;

function runAfter(work: () => Promise<void>): void {
  const safe = () => work().catch(() => undefined);
  try {
    after(safe);
  } catch {
    // Outside a request (a script, a test): run it now, unawaited.
    void safe();
  }
}

/** The sitemap's pages as the live site lists them (sitemap.ts). */
async function indexPaths(): Promise<string[]> {
  const [{ homeVisit }, { hasTeam }] = await Promise.all([getLayoutSettings(), readPublicTeam()]);
  const homeVisitOffered = homeVisit === null || homeVisit.home_visit_enabled === true;
  return sitemapPaths({ homeVisitOffered, hasTeam });
}

async function inspectAll(siteUrl: string, auth: GaAuth): Promise<void> {
  const creds = gscClient(auth);
  const paths = await indexPaths();
  const pages: GscIndexPage[] = new Array(paths.length);
  let next = 0;
  const worker = async () => {
    while (next < paths.length) {
      const i = next++;
      try {
        const answer = await googleRequest(creds, { url: INSPECT_API, method: "POST", data: gscInspectionRequest(siteUrl, paths[i]), timeout: TIMEOUT_MS });
        pages[i] = parseInspection(paths[i], answer);
      } catch (error) {
        console.error("Google URL Inspection failed:", paths[i], error instanceof Error ? error.message : error);
        pages[i] = uncheckedPage(paths[i]);
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(INSPECT_CONCURRENCY, paths.length) }, worker));
  const now = Date.now();
  // Not one page could be checked: that is a failed read, not a site Google
  // ignores. Keep the last good answer, if any, and say we couldn't check.
  if (pages.length > 0 && pages.every((p) => p.state === "unchecked")) {
    indexFailure = { site: siteUrl, at: now };
    return;
  }
  keptIndex = { site: siteUrl, at: now, data: { pages, asOfMs: now } };
  indexFailure = null;
}

export function loadGscIndexInput(): GscIndexInput {
  const config = gscConfig(process.env);
  if (!config) return { state: "not-set-up" };
  const now = Date.now();
  const kept = keptIndex && keptIndex.site === config.siteUrl ? keptIndex : null;
  const failedRecently = !!indexFailure && indexFailure.site === config.siteUrl && now - indexFailure.at < INDEX_FAILURE_TTL_MS;
  const stale = !kept || now - kept.at >= INDEX_TTL_MS || now < kept.at;
  if (stale && !failedRecently && !indexRunning) {
    indexRunning = (async () => {
      try {
        await inspectAll(config.siteUrl, config.auth);
      } finally {
        indexRunning = null;
      }
    })();
    const running = indexRunning;
    runAfter(() => running);
  }
  if (kept) return { state: "ok", data: kept.data };
  if (failedRecently) return { state: "unreadable" };
  return { state: "checking" };
}
