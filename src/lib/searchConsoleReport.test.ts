import { describe, expect, it } from "vitest";
import { gscConfig, gscCountryCode, gscPagePath, gscRequest, gscRequests, parseGsc } from "./searchConsoleReport";
import { GSC_NOTE, GSC_CUSTOM_NOTE, GSC_TODAY_NOTE, searchOverview, searchPages, searchQueries, searchWhere } from "./statsBentoSearch";
import { BENTO_UNREADABLE } from "./statsBentoBlocks";
import type { BentoCtx } from "./statsBentoCommon";
import type { BentoInputs } from "./statsBentoInputs";
import type { BentoRange } from "./statsBento";
import type { GscInput } from "./searchConsoleReport";

// 10 Dec 2026, 00:30 IST: still 9 Dec in UTC, so a UTC date would be a day off.
const NOW = Date.parse("2026-12-09T19:00:00Z");

describe("the Search Console request", () => {
  it("dates every window in IST, ending today, for the web search type", () => {
    expect(gscRequest(NOW, 7, "totals")).toEqual({ startDate: "2026-12-04", endDate: "2026-12-10", searchType: "web" });
    expect(gscRequest(NOW, 30, "query")).toMatchObject({ startDate: "2026-11-11", endDate: "2026-12-10", dimensions: ["query"], rowLimit: 25 });
  });

  it("asks for totals and the four dimensions in each of the four windows, and never for today", () => {
    const plan = gscRequests(NOW);
    expect(plan).toHaveLength(20);
    expect(new Set(plan.map((p) => p.range))).toEqual(new Set(["7d", "30d", "90d", "all"]));
    expect(plan.slice(0, 5).map((p) => p.dimension)).toEqual(["totals", "query", "page", "country", "device"]);
  });
});

const total = (clicks: number, impressions: number, ctr: number, position: number) => ({ rows: [{ clicks, impressions, ctr, position }] });
const dim = (rows: [string, number, number, number, number][]) => ({
  rows: rows.map(([key, clicks, impressions, ctr, position]) => ({ keys: [key], clicks, impressions, ctr, position })),
});
const NONE = {}; // Google leaves `rows` out when there is no data

/** An answer for every request: real figures for 7D, nothing for the others. */
function answers(): unknown[] {
  return gscRequests(NOW).map(({ range, dimension }) => {
    if (range !== "7d") return NONE;
    switch (dimension) {
      case "totals":
        return total(3, 60, 0.05, 12.34);
      case "query":
        return dim([
          ["move more physiotherapy", 0, 4, 0, 1.2],
          ["knee pain physio", 2, 30, 0.0667, 9.1],
          ["back pain physio", 2, 12, 0.1667, 14.8],
        ]);
      case "page":
        return dim([
          ["https://moverestorephysio.com/", 2, 40, 0.05, 11],
          ["https://moverestorephysio.com/admin/dashboard", 1, 1, 1, 1],
          ["https://moverestorephysio.com/faq?x=1", 0, 6, 0, 20],
        ]);
      case "country":
        return dim([["ind", 3, 55, 0.054, 12], ["are", 0, 5, 0, 30], ["xyz", 0, 1, 0, 40]]);
      default:
        return dim([["MOBILE", 2, 40, 0.05, 12], ["DESKTOP", 1, 20, 0.05, 13]]);
    }
  });
}

describe("reading the Search Console answer", () => {
  it("keeps a window's totals as 0-100 percentages and sorts rows by clicks, then impressions", () => {
    const w = parseGsc(answers(), NOW).byRange["7d"]!;
    expect(w.totals).toEqual({ clicks: 3, impressions: 60, ctr: 5, position: 12.34 });
    expect(w.queries.map((q) => q.key)).toEqual(["knee pain physio", "back pain physio", "move more physiotherapy"]);
    expect(w.queries[0].ctr).toBeCloseTo(6.67, 1);
  });

  it("shows page paths and never lists a back-office page", () => {
    const w = parseGsc(answers(), NOW).byRange["7d"]!;
    expect(w.pages.map((p) => p.key)).toEqual(["/", "/faq?x=1"]);
    expect(JSON.stringify(w.pages)).not.toMatch(/admin|stats/);
  });

  it("a window Google has no rows for has no totals, not zeros", () => {
    const d = parseGsc(answers(), NOW);
    expect(d.byRange["30d"]!.totals).toBeNull();
    expect(d.byRange["30d"]!.queries).toEqual([]);
  });

  it("refuses an answer that is not the shape it asked for: unreadable, never summed", () => {
    expect(() => parseGsc([], NOW)).toThrow();
    const bad = answers();
    bad[0] = null;
    expect(() => parseGsc(bad, NOW)).toThrow();
    bad[0] = { rows: "nope" };
    expect(() => parseGsc(bad, NOW)).toThrow();
  });

  it("names three-letter country codes it knows and leaves the rest", () => {
    expect(gscCountryCode("IND")).toBe("IN");
    expect(gscCountryCode("xyz")).toBeNull();
    expect(gscPagePath("https://moverestorephysio.com/how-it-works")).toBe("/how-it-works");
    expect(gscPagePath("https://moverestorephysio.com")).toBe("/");
  });
});

describe("how Search Console is signed in to", () => {
  const KEY = "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----";
  it("is off without a property, or with a property that is not Search Console's shape", () => {
    expect(gscConfig({})).toBeNull();
    expect(gscConfig({ GSC_SITE_URL: "moverestorephysio.com", GSC_SERVICE_ACCOUNT_EMAIL: "a@b", GSC_SERVICE_ACCOUNT_PRIVATE_KEY: KEY })).toBeNull();
  });
  it("takes a domain or URL-prefix property and a service account", () => {
    for (const siteUrl of ["sc-domain:moverestorephysio.com", "https://moverestorephysio.com/"]) {
      const c = gscConfig({ GSC_SITE_URL: siteUrl, GSC_SERVICE_ACCOUNT_EMAIL: "a@b.iam", GSC_SERVICE_ACCOUNT_PRIVATE_KEY: KEY });
      expect(c?.siteUrl).toBe(siteUrl);
      expect(c?.auth).toMatchObject({ kind: "service-account", email: "a@b.iam" });
      expect((c?.auth as { key: string }).key).toContain("\n");
    }
  });
  it("falls back to the Analytics service account, then to OAuth, then to nothing", () => {
    const site = { GSC_SITE_URL: "sc-domain:x.com" };
    expect(gscConfig({ ...site, GA4_SERVICE_ACCOUNT_EMAIL: "ga@b", GA4_SERVICE_ACCOUNT_PRIVATE_KEY: KEY })?.auth).toMatchObject({ kind: "service-account", email: "ga@b" });
    expect(gscConfig({ ...site, GSC_OAUTH_CLIENT_ID: "i", GSC_OAUTH_CLIENT_SECRET: "s", GSC_OAUTH_REFRESH_TOKEN: "r" })?.auth).toMatchObject({ kind: "oauth" });
    expect(gscConfig({ ...site, GSC_OAUTH_CLIENT_ID: "i" })).toBeNull();
  });
  it("reuses the Analytics OAuth client with its own refresh token, never Analytics' token", () => {
    const site = { GSC_SITE_URL: "sc-domain:x.com" };
    const ga = { GA4_OAUTH_CLIENT_ID: "ga-id", GA4_OAUTH_CLIENT_SECRET: "ga-secret", GA4_OAUTH_REFRESH_TOKEN: "ga-token" };
    expect(gscConfig({ ...site, ...ga, GSC_OAUTH_REFRESH_TOKEN: "gsc-token" })?.auth).toEqual({
      kind: "oauth",
      clientId: "ga-id",
      clientSecret: "ga-secret",
      refreshToken: "gsc-token",
    });
    expect(gscConfig({ ...site, ...ga })).toBeNull();
    expect(gscConfig({ ...site, ...ga, GSC_OAUTH_CLIENT_ID: "own-id", GSC_OAUTH_REFRESH_TOKEN: "t" })?.auth).toMatchObject({ clientId: "own-id", clientSecret: "ga-secret" });
  });
});

function ctx(gsc: GscInput | undefined, range: BentoRange | "custom" = "7d"): BentoCtx {
  const inputs = { nowMs: NOW, gsc, cookies: [] } as unknown as BentoInputs;
  return { inputs, f: { range, mode: "all", country: "all" }, nowMs: NOW };
}
const text = (w: { panes: unknown }) => JSON.stringify(w.panes);
const ALL = [searchOverview, searchQueries, searchPages, searchWhere];

describe("the four Search Console widgets", () => {
  it("say Search Console is not connected until it is, never a zero", () => {
    for (const build of ALL) for (const g of [{ state: "not-set-up" } as const, undefined]) {
      expect(text(build(ctx(g)))).toContain(GSC_NOTE);
      expect(text(build(ctx(g)))).not.toMatch(/"value":"0"/);
    }
  });

  it("say they could not read when Google failed", () => {
    for (const build of ALL) expect(text(build(ctx({ state: "unreadable" })))).toContain(BENTO_UNREADABLE);
  });

  it("say why there is no figure for today or for picked dates", () => {
    const ok: GscInput = { state: "ok", data: parseGsc(answers(), NOW) };
    for (const build of ALL) {
      expect(text(build(ctx(ok, "today")))).toContain(GSC_TODAY_NOTE);
      expect(text(build(ctx(ok, "custom")))).toContain(GSC_CUSTOM_NOTE);
    }
  });

  it("show the totals, queries, pages, countries and devices for the page's range", () => {
    const ok: GscInput = { state: "ok", data: { ...parseGsc(answers(), NOW), asOfMs: NOW } };
    const overview = text(searchOverview(ctx(ok)));
    expect(overview).toContain('"label":"Clicks","value":"3"');
    expect(overview).toContain('"label":"Impressions","value":"60"');
    expect(overview).toContain('"value":"5.0%"');
    expect(overview).toContain('"value":"12.3"');
    expect(text(searchQueries(ctx(ok)))).toContain("knee pain physio");
    expect(text(searchPages(ctx(ok)))).toContain('"/faq?x=1"');
    const where = text(searchWhere(ctx(ok)));
    expect(where).toContain("India");
    expect(where).toContain("United Arab Emirates");
    expect(where).toContain("XYZ");
    expect(where).toContain("Phone");
    expect(where).toContain("Computer");
    expect(searchOverview(ctx(ok)).subtitle).toMatch(/as of .* IST$/);
  });

  it("a range with no impressions says so instead of showing zeros", () => {
    const ok: GscInput = { state: "ok", data: parseGsc(answers(), NOW) };
    for (const build of ALL) {
      const t = text(build(ctx(ok, "30d")));
      expect(t).toContain("no search results");
      expect(t).not.toMatch(/"value":"0"/);
    }
  });
});
