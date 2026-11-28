import { describe, expect, it } from "vitest";
import { buildChecks, judge, validateTarget } from "../staging-smoke.mjs";

describe("staging smoke target", () => {
  it("refuses to run with no target", () => {
    expect(validateTarget({}).ok).toBe(false);
  });
  it("refuses plain http and garbage", () => {
    expect(validateTarget({ STAGING_URL: "http://staging.example.com" }).ok).toBe(false);
    expect(validateTarget({ STAGING_URL: "not a url" }).ok).toBe(false);
  });
  it("refuses the production origin", () => {
    const r = validateTarget({ STAGING_URL: "https://site.example.com/x", PRODUCTION_URL: "https://site.example.com" });
    expect(r.ok).toBe(false);
    expect(r.reason).toMatch(/production/);
  });
  it("accepts a distinct https staging origin", () => {
    expect(validateTarget({ STAGING_URL: "https://staging.example.com", PRODUCTION_URL: "https://example.com" })).toEqual({
      ok: true,
      origin: "https://staging.example.com",
    });
  });
});

describe("judge", () => {
  it("wants a 200 for a public page and anything but a 200 page for a guarded one", () => {
    expect(judge("ok", 200)).toBe(true);
    expect(judge("ok", 307)).toBe(false);
    expect(judge("guarded", 307)).toBe(true);
    expect(judge("guarded", 401)).toBe(true);
    expect(judge("guarded", 200)).toBe(false);
    expect(judge("guarded", 0)).toBe(false);
    expect(judge("guarded", 502)).toBe(false);
  });
});

describe("buildChecks with the staging password gate", () => {
  it("sends no header and adds no gate check when no bypass token is set", () => {
    const checks = buildChecks({});
    expect(checks.length).toBe(6);
    expect(checks.every((c) => Object.keys(c.headers).length === 0)).toBe(true);
    expect(checks.some((c) => c.expect === "gated")).toBe(false);
  });
  it("sends the token on every check and adds one anonymous request that must be turned away", () => {
    const checks = buildChecks({ STAGING_BYPASS_TOKEN: " tok " });
    expect(checks.length).toBe(7);
    expect(checks.slice(0, 6).every((c) => c.headers["x-staging-access"] === "tok")).toBe(true);
    const gated = checks[6];
    expect(gated).toMatchObject({ path: "/", expect: "gated", headers: {} });
  });
  it("judges the gate check by a 401 and nothing else", () => {
    expect(judge("gated", 401)).toBe(true);
    expect(judge("gated", 200)).toBe(false);
    expect(judge("gated", 403)).toBe(false);
    expect(judge("gated", 0)).toBe(false);
  });
});
