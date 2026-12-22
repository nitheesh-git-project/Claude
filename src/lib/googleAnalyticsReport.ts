// The Google Analytics 4 figures the stats page shows, as pure functions:
// the request it sends (Data API `batchRunReports` and
// `runRealtimeReport`) and how the answers are read back.
//
// Read-only and aggregate: cities, countries, channels and counts. No GA4
// request here asks for a user id, a client id or a page title, and nothing
// a visitor typed. The server half (credentials, the call itself) is
// googleAnalyticsServer.ts; the widgets are in statsBentoLive.ts.
//
// Dependency-free, so it is unit-tested without Google.

import type { BentoRange } from "./statsBento";

/** The ranges the page offers that GA answers in one batch. "all" is its
 *  own request: GA4 allows four date ranges per report. */
const WINDOWED: { range: Exclude<BentoRange, "all">; days: number }[] = [
  { range: "today", days: 1 },
  { range: "7d", days: 7 },
  { range: "30d", days: 30 },
  { range: "90d", days: 90 },
];

/** GA4's earliest date: "All" asks from here. */
const GA_EPOCH = "2015-08-14";

const IST_OFFSET_MS = 330 * 60_000;
const DAY_MS = 86_400_000;

/** YYYY-MM-DD of an instant in the clinic's zone (GA reads dates as plain days). */
export function istDate(ms: number): string {
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** The date ranges, named by the page's range keys, ending today in IST. */
export function gaDateRanges(nowMs: number): { name: BentoRange; startDate: string; endDate: string }[] {
  const end = istDate(nowMs);
  return WINDOWED.map(({ range, days }) => ({
    name: range,
    startDate: istDate(nowMs - (days - 1) * DAY_MS),
    endDate: end,
  }));
}

export const GA_ROW_LIMIT = 50;

/** How many days of daily visits are read: the page's longest range (90
 *  days) and as many before it, to compare with. */
export const GA_DAILY_DAYS = 180;

/** The body of one `batchRunReports` call: cities and channels, for the
 *  four windows and for all time, and visits per day and device. GA4 takes
 *  five reports in one batch, so this is a full one. */
export function gaBatchRequest(nowMs: number) {
  const windows = gaDateRanges(nowMs);
  const all = [{ name: "all", startDate: GA_EPOCH, endDate: istDate(nowMs) }];
  const cities = (dateRanges: unknown) => ({
    dateRanges,
    dimensions: [{ name: "city" }, { name: "country" }],
    metrics: [{ name: "activeUsers" }],
    orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
    limit: GA_ROW_LIMIT * windows.length,
  });
  const channels = (dateRanges: unknown) => ({
    dateRanges,
    dimensions: [{ name: "sessionDefaultChannelGroup" }],
    metrics: [{ name: "sessions" }],
    orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
    limit: GA_ROW_LIMIT * windows.length,
  });
  const daily = {
    dateRanges: [{ startDate: istDate(nowMs - (GA_DAILY_DAYS - 1) * DAY_MS), endDate: istDate(nowMs) }],
    dimensions: [{ name: "date" }, { name: "deviceCategory" }],
    metrics: [{ name: "sessions" }],
    orderBys: [{ dimension: { dimensionName: "date" } }],
    // Phone, tablet, desktop and TV, a row each per day.
    limit: GA_DAILY_DAYS * 6,
  };
  return { requests: [cities(windows), cities(all), channels(windows), channels(all), daily] };
}

/** The body of one `runRealtimeReport` call: who is on the site in the last
 *  30 minutes, by country. */
export function gaRealtimeRequest() {
  return {
    dimensions: [{ name: "country" }],
    metrics: [{ name: "activeUsers" }],
    orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
    limit: 20,
  };
}

// ---- Live View: who is on the site this moment, asked for on its own and
// often, because the page above re-reads once a minute at most.

/** Live View's two questions: where people are (the last 5 minutes, and the
 *  last 30), and who reached the booking's later steps in the last 10. */
export function gaLiveRequests() {
  return {
    people: {
      dimensions: [{ name: "city" }, { name: "country" }],
      metrics: [{ name: "activeUsers" }],
      minuteRanges: [
        { name: "now", startMinutesAgo: 4, endMinutesAgo: 0 },
        { name: "recent", startMinutesAgo: 29, endMinutesAgo: 0 },
      ],
      orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
      limit: 200,
    },
    steps: {
      dimensions: [{ name: "eventName" }],
      metrics: [{ name: "activeUsers" }],
      minuteRanges: [{ startMinutesAgo: 9, endMinutesAgo: 0 }],
      dimensionFilter: { filter: { fieldName: "eventName", inListFilter: { values: ["slot_picked", "begin_checkout"] } } },
    },
  };
}

export type GaLive = {
  /** Active in the last 5 minutes. */
  now: number;
  /** Active in the last 30 minutes, by town. */
  places: GaCity[];
  /** In the last 10 minutes; null when that read failed. */
  steps: { pickedTime: number; openedCheckout: number } | null;
};
export type GaLiveInput = { state: "not-set-up" } | { state: "unreadable" } | { state: "ok"; data: GaLive };

export function parseGaLive(people: unknown, steps: unknown): GaLive {
  if (!people || typeof people !== "object") throw new Error("unexpected Google Analytics realtime answer");
  let now = 0;
  const places: GaCity[] = [];
  for (const r of records(people as Report, "all")) {
    if (r.dims.dateRange === "now") now += r.metric;
    else if (r.metric > 0) places.push({ city: gaLabel(r.dims.city, ""), country: gaLabel(r.dims.country, ""), users: r.metric });
  }
  const count = (name: string) => records(steps as Report, "all").filter((r) => r.dims.eventName === name).reduce((s, r) => s + r.metric, 0);
  return {
    now,
    places,
    steps: steps && typeof steps === "object" ? { pickedTime: count("slot_picked"), openedCheckout: count("begin_checkout") } : null,
  };
}

export type GaCity = { city: string; country: string; users: number };
export type GaChannel = { channel: string; sessions: number };
export type GaWindow = { cities: GaCity[]; channels: GaChannel[]; users: number; sessions: number };
/** One IST day's visits on one kind of device; `date` is "YYYY-MM-DD". */
export type GaDay = { date: string; device: string; sessions: number };
export type GaData = {
  byRange: Record<BentoRange, GaWindow>;
  /** Visits per day and device, the last GA_DAILY_DAYS days, oldest first. */
  daily: GaDay[];
  /** Active in the last 30 minutes; null when the realtime read failed. */
  now: { users: number; countries: { country: string; users: number }[] } | null;
  /** When Google answered the reports shown (they are kept for a while), so
   *  the page can say how fresh they are. Absent when not known. */
  asOfMs?: number;
};

/** What the page knows about Google Analytics. */
export type GaInput = { state: "not-set-up" } | { state: "unreadable" } | { state: "ok"; data: GaData };

type Report = {
  dimensionHeaders?: { name?: string }[];
  metricHeaders?: { name?: string }[];
  rows?: { dimensionValues?: { value?: string }[]; metricValues?: { value?: string }[] }[];
};

function num(v: string | undefined): number {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Rows of a report as records keyed by header name, with the range each
 *  belongs to (GA appends a `dateRange` dimension when there are several). */
function records(report: Report | undefined, single: BentoRange): { range: BentoRange; dims: Record<string, string>; metric: number }[] {
  if (!report) return [];
  const dimNames = (report.dimensionHeaders ?? []).map((h) => h.name ?? "");
  const out = [];
  for (const row of report.rows ?? []) {
    const dims: Record<string, string> = {};
    (row.dimensionValues ?? []).forEach((d, i) => {
      dims[dimNames[i] ?? `d${i}`] = d.value ?? "";
    });
    const range = (dims.dateRange as BentoRange | undefined) ?? single;
    out.push({ range, dims, metric: num(row.metricValues?.[0]?.value) });
  }
  return out;
}

const RANGES: BentoRange[] = ["today", "7d", "30d", "90d", "all"];

/** GA's placeholder for a value it could not work out. */
export function gaLabel(value: string | undefined, fallback: string): string {
  const v = (value ?? "").trim();
  return !v || v === "(not set)" || v === "(other)" ? fallback : v;
}

/** Reads a `batchRunReports` answer (in gaBatchRequest's order) and a
 *  `runRealtimeReport` answer. Throws on a batch that is not the expected
 *  shape: a half-read GA answer is shown as unreadable, never summed. */
export function parseGa(batch: unknown, realtime: unknown): GaData {
  const reports = (batch as { reports?: Report[] } | null)?.reports;
  if (!Array.isArray(reports) || reports.length !== 5) throw new Error("unexpected Google Analytics batch answer");
  const byRange = Object.fromEntries(
    RANGES.map((r) => [r, { cities: [] as GaCity[], channels: [] as GaChannel[], users: 0, sessions: 0 }])
  ) as Record<BentoRange, GaWindow>;

  for (const [i, single] of [
    [0, "today"],
    [1, "all"],
  ] as const) {
    for (const rec of records(reports[i], single)) {
      const w = byRange[rec.range];
      if (!w) continue;
      w.cities.push({ city: gaLabel(rec.dims.city, "Unknown city"), country: gaLabel(rec.dims.country, "Unknown"), users: rec.metric });
    }
  }
  for (const [i, single] of [
    [2, "today"],
    [3, "all"],
  ] as const) {
    for (const rec of records(reports[i], single)) {
      const w = byRange[rec.range];
      if (!w) continue;
      w.channels.push({ channel: gaLabel(rec.dims.sessionDefaultChannelGroup, "Unassigned"), sessions: rec.metric });
    }
  }
  for (const w of Object.values(byRange)) {
    w.cities.sort((a, b) => b.users - a.users || a.city.localeCompare(b.city));
    w.channels.sort((a, b) => b.sessions - a.sessions || a.channel.localeCompare(b.channel));
    w.cities = w.cities.slice(0, GA_ROW_LIMIT);
    // A visitor in two cities counts in both, so this is a sum of city
    // counts rather than unique visitors; the widget says "visits by city".
    w.users = w.cities.reduce((s, c) => s + c.users, 0);
    w.sessions = w.channels.reduce((s, c) => s + c.sessions, 0);
  }

  const daily: GaDay[] = [];
  for (const rec of records(reports[4], "all")) {
    const d = /^(\d{4})(\d{2})(\d{2})$/.exec(rec.dims.date ?? "");
    if (d) daily.push({ date: `${d[1]}-${d[2]}-${d[3]}`, device: gaLabel(rec.dims.deviceCategory, "unknown").toLowerCase(), sessions: rec.metric });
  }

  let now: GaData["now"] = null;
  const rt = records(realtime as Report | undefined, "today");
  if (realtime && typeof realtime === "object") {
    const countries = rt.map((r) => ({ country: gaLabel(r.dims.country, "Unknown"), users: r.metric })).filter((c) => c.users > 0);
    now = { users: countries.reduce((s, c) => s + c.users, 0), countries };
  }
  return { byRange, daily, now };
}

// How the stats page signs in to Google Analytics, read from the server's
// environment. Pure, so it can be tested. A service account (email + key)
// wins when both are complete. The OAuth form is for when Google Analytics
// refuses a service account's address: a refresh token for a person who can
// already see the property, with the OAuth client it was issued to.
export type GaAuth =
  | { kind: "service-account"; email: string; key: string }
  | { kind: "oauth"; clientId: string; clientSecret: string; refreshToken: string };

export function gaConfig(env: Record<string, string | undefined> = {}): { propertyId: string; auth: GaAuth } | null {
  const propertyId = (env.GA4_PROPERTY_ID ?? "").trim().replace(/^properties\//, "");
  if (!/^\d+$/.test(propertyId)) return null;
  const email = (env.GA4_SERVICE_ACCOUNT_EMAIL ?? "").trim();
  const key = (env.GA4_SERVICE_ACCOUNT_PRIVATE_KEY ?? "").replace(/\\n/g, "\n").trim();
  if (email && key.includes("PRIVATE KEY")) return { propertyId, auth: { kind: "service-account", email, key } };
  const clientId = (env.GA4_OAUTH_CLIENT_ID ?? "").trim();
  const clientSecret = (env.GA4_OAUTH_CLIENT_SECRET ?? "").trim();
  const refreshToken = (env.GA4_OAUTH_REFRESH_TOKEN ?? "").trim();
  if (clientId && clientSecret && refreshToken) return { propertyId, auth: { kind: "oauth", clientId, clientSecret, refreshToken } };
  return null;
}
