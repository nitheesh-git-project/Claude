import { describe, expect, it } from "vitest";
import { gaBatchRequest, gaConfig, gaDateRanges, gaLabel, istDate, parseGa, type GaInput } from "./googleAnalyticsReport";
import { GA_NOTE, gaLocations as locations, gaSources as sources } from "./statsBentoLive";
import { BENTO_UNREADABLE } from "./statsBentoBlocks";
import type { BentoCtx } from "./statsBentoCommon";
import type { BentoInputs } from "./statsBentoInputs";
import type { BentoRange } from "./statsBento";

// 10 Dec 2026, 00:30 IST: still 9 Dec in UTC, so a UTC date would be a day off.
const NOW = Date.parse("2026-12-09T19:00:00Z");

describe("the GA request", () => {
  it("dates every window in IST, ending today", () => {
    expect(istDate(NOW)).toBe("2026-12-10");
    expect(gaDateRanges(NOW)).toEqual([
      { name: "today", startDate: "2026-12-10", endDate: "2026-12-10" },
      { name: "7d", startDate: "2026-12-04", endDate: "2026-12-10" },
      { name: "30d", startDate: "2026-11-11", endDate: "2026-12-10" },
      { name: "90d", startDate: "2026-09-12", endDate: "2026-12-10" },
    ]);
  });

  it("asks for aggregates only: no user, client or page identifier", () => {
    const body = JSON.stringify(gaBatchRequest(NOW));
    expect(body).not.toMatch(/userId|clientId|pageTitle|pagePath|eventName/i);
    expect(gaBatchRequest(NOW).requests).toHaveLength(5);
    // Google answers at most five reports in one batch.
    expect(gaBatchRequest(NOW).requests[4]).toMatchObject({ dateRanges: [{ startDate: "2026-06-14", endDate: "2026-12-10" }], dimensions: [{ name: "date" }, { name: "deviceCategory" }] });
  });
});

const report = (dims: string[], rows: [string[], number][]) => ({
  dimensionHeaders: dims.map((name) => ({ name })),
  metricHeaders: [{ name: "m" }],
  rows: rows.map(([d, v]) => ({ dimensionValues: d.map((value) => ({ value })), metricValues: [{ value: String(v) }] })),
});

const BATCH = {
  reports: [
    report(["city", "country", "dateRange"], [
      [["Bengaluru", "India", "today"], 4],
      [["Bengaluru", "India", "7d"], 20],
      [["(not set)", "India", "7d"], 3],
      [["Dubai", "United Arab Emirates", "7d"], 5],
    ]),
    report(["city", "country"], [[["Bengaluru", "India"], 900]]),
    report(["sessionDefaultChannelGroup", "dateRange"], [
      [["Organic Search", "7d"], 30],
      [["Direct", "7d"], 10],
      [["Organic Social", "today"], 2],
    ]),
    report(["sessionDefaultChannelGroup"], [[["Direct", "x"].slice(0, 1), 1200]]),
    report(["date", "deviceCategory"], [
      [["20261209", "mobile"], 8],
      [["20261209", "desktop"], 3],
      [["20261210", "Smart TV"], 1],
      [["(other)", "mobile"], 99],
    ]),
  ],
};
const REALTIME = report(["country"], [
  [["India"], 3],
  [["United Arab Emirates"], 1],
]);

describe("reading the GA answer", () => {
  it("splits rows by range, names GA's blanks, and sorts biggest first", () => {
    const d = parseGa(BATCH, REALTIME);
    expect(d.byRange["7d"].cities.map((c) => c.city)).toEqual(["Bengaluru", "Dubai", "Unknown city"]);
    expect(d.byRange.today.cities).toEqual([{ city: "Bengaluru", country: "India", users: 4 }]);
    expect(d.byRange.all.cities[0].users).toBe(900);
    expect(d.byRange["7d"].channels).toEqual([
      { channel: "Organic Search", sessions: 30 },
      { channel: "Direct", sessions: 10 },
    ]);
    expect(d.byRange["7d"].sessions).toBe(40);
    expect(d.byRange["30d"].cities).toEqual([]);
    expect(d.now).toEqual({ users: 4, countries: [{ country: "India", users: 3 }, { country: "United Arab Emirates", users: 1 }] });
  });

  it("reads visits per day and device, leaving out a row with no real date", () => {
    expect(parseGa(BATCH, null).daily).toEqual([
      { date: "2026-12-09", device: "mobile", sessions: 8 },
      { date: "2026-12-09", device: "desktop", sessions: 3 },
      { date: "2026-12-10", device: "smart tv", sessions: 1 },
    ]);
  });

  it("keeps the reports when only the realtime read failed", () => {
    expect(parseGa(BATCH, null).now).toBeNull();
  });

  it("refuses a batch that is not the five reports it asked for", () => {
    expect(() => parseGa({ reports: [] }, null)).toThrow();
    expect(() => parseGa({ reports: BATCH.reports.slice(0, 4) }, null)).toThrow();
    expect(() => parseGa(null, null)).toThrow();
  });

  it("labels GA's placeholders", () => {
    expect(gaLabel("(not set)", "Unknown")).toBe("Unknown");
    expect(gaLabel(" Pune ", "Unknown")).toBe("Pune");
  });
});

function ctx(ga: GaInput | undefined, range: BentoRange = "7d"): BentoCtx {
  const inputs = { nowMs: NOW, ga, cookies: [] } as unknown as BentoInputs;
  return { inputs, f: { range, mode: "all", country: "all" }, nowMs: NOW };
}
const text = (w: ReturnType<typeof locations>) => JSON.stringify(w.panes);

describe("the two GA widgets", () => {
  it("say GA is not connected until it is, never a zero", () => {
    for (const w of [locations(ctx({ state: "not-set-up" })), sources(ctx(undefined))]) {
      expect(text(w)).toContain(GA_NOTE);
      expect(text(w)).not.toMatch(/"value":"0"/);
    }
  });

  it("say they could not read when GA failed", () => {
    expect(text(locations(ctx({ state: "unreadable" })))).toContain(BENTO_UNREADABLE);
    expect(text(sources(ctx({ state: "unreadable" })))).toContain(BENTO_UNREADABLE);
  });

  it("show who is on now and the top cities for the page's range", () => {
    const w = locations(ctx({ state: "ok", data: parseGa(BATCH, REALTIME) }));
    expect(text(w)).toContain("on the site in the last 30 minutes");
    expect(text(w)).toContain("Bengaluru, India");
    expect(text(w)).toContain("Dubai, United Arab Emirates");
  });

  it("show how visitors arrived, as shares of the range's visits", () => {
    const w = sources(ctx({ state: "ok", data: parseGa(BATCH, REALTIME) }));
    expect(text(w)).toContain("Organic Search 75%");
    expect(text(w)).toContain("Direct 25%");
  });

  it("say so when the range has no visits", () => {
    const w = sources(ctx({ state: "ok", data: parseGa(BATCH, REALTIME) }, "30d"));
    expect(text(w)).toContain("No visits recorded");
  });
});

describe("how the page signs in to Google Analytics", () => {
  const sa = {
    GA4_PROPERTY_ID: "properties/412345678",
    GA4_SERVICE_ACCOUNT_EMAIL: "r@p.iam.gserviceaccount.com",
    GA4_SERVICE_ACCOUNT_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----\\n",
  };
  const oauth = {
    GA4_PROPERTY_ID: "412345678",
    GA4_OAUTH_CLIENT_ID: "id.apps.googleusercontent.com",
    GA4_OAUTH_CLIENT_SECRET: "secret",
    GA4_OAUTH_REFRESH_TOKEN: "1//token",
  };

  it("is not set up with nothing, or without a numeric property id", () => {
    expect(gaConfig({})).toBeNull();
    expect(gaConfig({ ...sa, GA4_PROPERTY_ID: "G-ABC123" })).toBeNull();
    expect(gaConfig({ ...oauth, GA4_PROPERTY_ID: "" })).toBeNull();
  });

  it("takes a service account, unescaping the key's line breaks and the properties/ prefix", () => {
    const c = gaConfig(sa);
    expect(c?.propertyId).toBe("412345678");
    expect(c?.auth.kind).toBe("service-account");
    if (c?.auth.kind === "service-account") expect(c.auth.key).toContain("\nabc\n");
  });

  it("takes an OAuth refresh token when there is no service account", () => {
    expect(gaConfig(oauth)?.auth).toEqual({
      kind: "oauth",
      clientId: "id.apps.googleusercontent.com",
      clientSecret: "secret",
      refreshToken: "1//token",
    });
  });

  it("is not set up when the OAuth sign-in is only partly there", () => {
    expect(gaConfig({ ...oauth, GA4_OAUTH_REFRESH_TOKEN: "" })).toBeNull();
    expect(gaConfig({ ...oauth, GA4_OAUTH_CLIENT_SECRET: " " })).toBeNull();
  });

  it("prefers the service account when both are complete", () => {
    expect(gaConfig({ ...oauth, ...sa })?.auth.kind).toBe("service-account");
  });
});
