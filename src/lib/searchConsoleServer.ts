import "server-only";
import { JWT, OAuth2Client } from "google-auth-library";
import { istDate, type GaAuth } from "@/lib/googleAnalyticsReport";
import { gscConfig, gscRequests, parseGsc, type GscData, type GscInput } from "@/lib/searchConsoleReport";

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
//   GSC_OAUTH_CLIENT_ID, GSC_OAUTH_CLIENT_SECRET, GSC_OAUTH_REFRESH_TOKEN
//
// All are server-only and never take a NEXT_PUBLIC_ prefix. With the property
// or a complete sign-in unset the page says Search Console is not connected;
// a failed or slow call says the figure could not be read. Neither is a zero.

const SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
const API = "https://www.googleapis.com/webmasters/v3/sites";
const TIMEOUT_MS = 8_000;

function gscClient(auth: GaAuth) {
  if (auth.kind === "service-account") return new JWT({ email: auth.email, key: auth.key, scopes: [SCOPE] });
  const client = new OAuth2Client(auth.clientId, auth.clientSecret);
  client.setCredentials({ refresh_token: auth.refreshToken });
  return client;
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

  const client = gscClient(config.auth);
  const url = `${API}/${encodeURIComponent(config.siteUrl)}/searchAnalytics/query`;
  try {
    const answers = await Promise.all(
      gscRequests(nowMs).map(({ body }) => client.request({ url, method: "POST", data: body, timeout: TIMEOUT_MS }).then((r) => r.data))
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
