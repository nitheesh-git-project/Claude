import "server-only";
import { JWT } from "google-auth-library";
import { gaBatchRequest, gaRealtimeRequest, istDate, parseGa, type GaInput } from "@/lib/googleAnalyticsReport";

// Reads the stats page's Google Analytics figures through the GA4 Data API,
// as a service account with read-only access to the property.
//
//   GA4_PROPERTY_ID                    the numeric property id (not the G-... measurement id)
//   GA4_SERVICE_ACCOUNT_EMAIL          the service account's email
//   GA4_SERVICE_ACCOUNT_PRIVATE_KEY    its private key (PEM; "\n" may be escaped)
//
// All three are server-only and never take a NEXT_PUBLIC_ prefix. With any
// of them unset the page says Google Analytics is not connected; a failed
// or slow call says the figure could not be read. Neither is a zero.

const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const API = "https://analyticsdata.googleapis.com/v1beta";
const TIMEOUT_MS = 8_000;

export function gaConfig(env: NodeJS.ProcessEnv = process.env) {
  const propertyId = (env.GA4_PROPERTY_ID ?? "").trim().replace(/^properties\//, "");
  const email = (env.GA4_SERVICE_ACCOUNT_EMAIL ?? "").trim();
  const key = (env.GA4_SERVICE_ACCOUNT_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (!/^\d+$/.test(propertyId) || !email || !key.includes("PRIVATE KEY")) return null;
  return { propertyId, email, key };
}

// The page re-reads once a minute while a tab is open, and a GA4 property
// has a daily request budget, so answers are kept for a while per server
// instance: the reports for ten minutes, the realtime count for one. A
// failure is kept for a minute too, so a broken setup is not retried on
// every render.
const REPORT_TTL_MS = 10 * 60_000;
const REALTIME_TTL_MS = 60_000;
const FAILURE_TTL_MS = 60_000;
type Kept<T> = { key: string; at: number; value: T };
let keptBatch: Kept<unknown> | null = null;
let keptRealtime: Kept<unknown> | null = null;
let keptFailure: Kept<null> | null = null;

function fresh<T>(kept: Kept<T> | null, key: string, ttl: number, nowMs: number): kept is Kept<T> {
  return !!kept && kept.key === key && nowMs - kept.at < ttl && nowMs >= kept.at;
}

export async function loadGaInput(nowMs: number): Promise<GaInput> {
  const config = gaConfig();
  if (!config) return { state: "not-set-up" };
  const now = Date.now();
  // The reports end "today" in IST, so a new day is a new key.
  const key = `${config.propertyId}:${istDate(nowMs)}`;
  if (fresh(keptFailure, key, FAILURE_TTL_MS, now)) return { state: "unreadable" };

  const client = new JWT({ email: config.email, key: config.key, scopes: [SCOPE] });
  const property = `${API}/properties/${config.propertyId}`;
  const call = (url: string, data: unknown) =>
    client.request({ url, method: "POST", data, timeout: TIMEOUT_MS }).then((r) => r.data);
  try {
    // The realtime count is extra: if it alone fails the rest still shows.
    const [batch, realtime] = await Promise.all([
      fresh(keptBatch, key, REPORT_TTL_MS, now) ? keptBatch.value : call(`${property}:batchRunReports`, gaBatchRequest(nowMs)),
      fresh(keptRealtime, key, REALTIME_TTL_MS, now)
        ? keptRealtime.value
        : call(`${property}:runRealtimeReport`, gaRealtimeRequest()).catch(() => null),
    ]);
    const data = parseGa(batch, realtime);
    if (!fresh(keptBatch, key, REPORT_TTL_MS, now)) keptBatch = { key, at: now, value: batch };
    if (realtime && !fresh(keptRealtime, key, REALTIME_TTL_MS, now)) keptRealtime = { key, at: now, value: realtime };
    return { state: "ok", data };
  } catch (error) {
    keptFailure = { key, at: now, value: null };
    console.error("Google Analytics read failed:", error instanceof Error ? error.message : error);
    return { state: "unreadable" };
  }
}
