import { describe, expect, it } from "vitest";
import {
  PRODUCTION_ORIGIN,
  ROBOTS_DISALLOW,
  SITEMAP_PATHS,
  STAGING_ORIGIN,
  isIndexableDeployment,
  robotsRules,
  siteOrigin,
  sitemapPaths,
  titleTemplate,
  manifestShortName,
  printedLinkOrigin,
} from "./seo";

describe("isIndexableDeployment", () => {
  it("is true only on the production deployment", () => {
    expect(isIndexableDeployment({ VERCEL_ENV: "production" })).toBe(true);
    expect(isIndexableDeployment({ VERCEL_ENV: "preview" })).toBe(false);
    expect(isIndexableDeployment({ VERCEL_ENV: "development" })).toBe(false);
  });

  it("treats a missing VERCEL_ENV (local, CI) as hidden", () => {
    expect(isIndexableDeployment({})).toBe(false);
  });
});

describe("siteOrigin", () => {
  it("uses each deployment's own domain", () => {
    expect(siteOrigin({ VERCEL_ENV: "production" })).toBe(PRODUCTION_ORIGIN);
    expect(siteOrigin({ VERCEL_ENV: "preview" })).toBe(STAGING_ORIGIN);
    expect(siteOrigin({})).toBe("http://localhost:3000");
  });
});

describe("printedLinkOrigin", () => {
  it("is the live domain on the live site, whatever address it was opened at", () => {
    const env = { VERCEL_ENV: "production" };
    for (const host of ["moverestorephysio.com", "www.moverestorephysio.com", "claude-abc.vercel.app", "localhost:3000", null]) {
      expect(printedLinkOrigin(host, "https", env)).toBe(PRODUCTION_ORIGIN);
    }
  });

  it("is the address in use anywhere else", () => {
    expect(printedLinkOrigin("staging.moverestorephysio.com", "https", { VERCEL_ENV: "preview" })).toBe(STAGING_ORIGIN);
    expect(printedLinkOrigin("localhost:3000", null, {})).toBe("http://localhost:3000");
    expect(printedLinkOrigin(null, null, {})).toBeNull();
  });
});

describe("robotsRules", () => {
  it("refuses every crawler everything off production, with no sitemap", () => {
    for (const env of [{ VERCEL_ENV: "preview" }, {}]) {
      const r = robotsRules(env);
      expect(r.rules).toEqual({ userAgent: "*", disallow: "/" });
      expect(r.sitemap).toBeUndefined();
    }
  });

  it("lets crawlers into production, minus private paths, and names the sitemap", () => {
    const r = robotsRules({ VERCEL_ENV: "production" });
    expect(r.rules.allow).toBe("/");
    expect(r.rules.disallow).toEqual([...ROBOTS_DISALLOW]);
    expect(r.sitemap).toBe(`${PRODUCTION_ORIGIN}/sitemap.xml`);
  });

  it("keeps dashboards, the API and one-time links out", () => {
    for (const p of ["/api/", "/patient/dashboard", "/therapist/dashboard", "/hospital/dashboard", "/j/", "/r/", "/reset-password"]) {
      expect(ROBOTS_DISALLOW).toContain(p);
    }
  });

  it("never names the back office in the public file", () => {
    const text = JSON.stringify(robotsRules({ VERCEL_ENV: "production" }));
    expect(text).not.toMatch(/admin|stats/i);
  });

  it("never disallows a page the sitemap lists", () => {
    for (const page of SITEMAP_PATHS) {
      for (const blocked of ROBOTS_DISALLOW) {
        expect(page === blocked || (page !== "/" && page.startsWith(blocked))).toBe(false);
      }
    }
  });
});

describe("sitemapPaths", () => {
  it("lists everything when home visits are offered and the team is published", () => {
    expect(sitemapPaths({ homeVisitOffered: true, hasTeam: true })).toEqual([...SITEMAP_PATHS]);
  });

  it("drops the home-visit pages while they would 404", () => {
    const paths = sitemapPaths({ homeVisitOffered: false, hasTeam: true });
    expect(paths).not.toContain("/home-visit");
    expect(paths).not.toContain("/book-home-visit");
    expect(paths).toContain("/book");
  });

  it("drops /team on an empty roster", () => {
    expect(sitemapPaths({ homeVisitOffered: true, hasTeam: false })).not.toContain("/team");
  });

  it("lists no dashboard or sign-in-only page", () => {
    for (const p of SITEMAP_PATHS) expect(p).not.toMatch(/dashboard|^\/admin|^\/api/);
  });
});

describe("titleTemplate", () => {
  it("appends the clinic's name", () => {
    expect(titleTemplate("MoveRestore Physiotherapy").replace("%s", "Conditions Treated")).toBe(
      "Conditions Treated | MoveRestore Physiotherapy"
    );
  });
});

describe("manifestShortName", () => {
  it("keeps a short name whole and the first word of a long one", () => {
    expect(manifestShortName("Physio Co")).toBe("Physio Co");
    expect(manifestShortName("MoveRestore Physiotherapy")).toBe("MoveRestore");
    expect(manifestShortName("  Supercalifragilistic Clinic ")).toBe("Supercalifra");
  });
});
