import "server-only";
import { JWT, OAuth2Client } from "google-auth-library";
import { gaBatchRequest, gaConfig, gaLiveRequests, gaRealtimeRequest, istDate, parseGa, parseGaLive, type GaAuth, type GaData, type GaInput, type GaLiveInput } from "@/lib/googleAnalyticsReport";

// Reads the stats page's Google Analytics figures through the GA4 Data API,
// read-only, signed in one of two ways (see gaConfig in googleAnalyticsReport.ts):
//
//   GA4_PROPERTY_ID                    the numeric property id (not the G-... measurement id)
//
//   a service account added as Viewer on the property:
//   GA4_SERVICE_ACCOUNT_EMAIL          its email
//   GA4_SERVICE_ACCOUNT_PRIVATE_KEY    its private key (PEM; "\n" may be escaped)
//
//   or a person who can already see the property (when Google Analytics
//   will not take a service account's address):
//   GA4_OAUTH_CLIENT_ID, GA4_OAUTH_CLIENT_SECRET, GA4_OAUTH_REFRESH_TOKEN
//
// All are server-only and never take a NEXT_PUBLIC_ prefix. With the
// property id or a complete sign-in unset the page says Google Analytics is
// not connected; a failed or slow call says the figure could not be read.
// Neither is a zero.

const SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
const API = "https://analyticsdata.googleapis.com/v1beta";
const TIMEOUT_MS = 8_000;

function gaClient(auth: GaAuth) {
  if (auth.kind === "service-account") return new JWT({ email: auth.email, key: auth.key, scopes: [SCOPE] });
  const client = new OAuth2Client(auth.clientId, auth.clientSecret);
  client.setCredentials({ refresh_token: auth.refreshToken });
  return client;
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
  const config = gaConfig(process.env);
  if (!config) return { state: "not-set-up" };
  const now = Date.now();
  // The reports end "today" in IST, so a new day is a new key.
  const key = `${config.propertyId}:${istDate(nowMs)}`;
  if (fresh(keptFailure, key, FAILURE_TTL_MS, now)) return { state: "unreadable" };

  const client = gaClient(config.auth);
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
    const keptAt = fresh(keptBatch, key, REPORT_TTL_MS, now) ? keptBatch.at : null;
    const data: GaData = { ...parseGa(batch, realtime), asOfMs: keptAt ?? now };
    if (keptAt === null) keptBatch = { key, at: now, value: batch };
    if (realtime && !fresh(keptRealtime, key, REALTIME_TTL_MS, now)) keptRealtime = { key, at: now, value: realtime };
    return { state: "ok", data };
  } catch (error) {
    keptFailure = { key, at: now, value: null };
    console.error("Google Analytics read failed:", error instanceof Error ? error.message : error);
    return { state: "unreadable" };
  }
}

// Live View asks every ten seconds while it is open. Google counts what one
// property may ask in a day, so an answer is shared by everyone looking for
// twenty seconds; a failure is kept as long as the reports' is.
const LIVE_TTL_MS = 20_000;
let keptLive: Kept<GaLiveInput> | null = null;

/** Who is on the site this moment, for Live View (statsLive.ts). */
export async function loadGaLive(): Promise<GaLiveInput> {
  const config = gaConfig(process.env);
  if (!config) return { state: "not-set-up" };
  const now = Date.now();
  const key = config.propertyId;
  const ttl = keptLive?.value.state === "unreadable" ? FAILURE_TTL_MS : LIVE_TTL_MS;
  if (fresh(keptLive, key, ttl, now)) return keptLive.value;
  const client = gaClient(config.auth);
  const ask = (data: unknown) =>
    client.request({ url: `${API}/properties/${config.propertyId}:runRealtimeReport`, method: "POST", data, timeout: TIMEOUT_MS }).then((r) => r.data);
  let value: GaLiveInput;
  try {
    const { people, steps } = gaLiveRequests();
    // The steps are extra: if they alone fail the visitors still show.
    const [a, b] = await Promise.all([ask(people), ask(steps).catch(() => null)]);
    value = { state: "ok", data: parseGaLive(a, b) };
  } catch (error) {
    console.error("Google Analytics live read failed:", error instanceof Error ? error.message : error);
    value = { state: "unreadable" };
  }
  keptLive = { key, at: now, value };
  return value;
}
